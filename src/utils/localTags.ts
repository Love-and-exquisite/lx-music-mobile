import { NativeModules } from 'react-native'

import { readMetadata, type MusicMetadataFull } from '@/utils/localMediaMetadata'

/**
 * 读取音频文件的扩展标签（作曲人、发布年份、流派等）
 *
 * 现有的 localMediaMetadata 只能拿到 歌名/歌手/专辑/时长/码率，
 * 没有作曲人(TCOM)与年份(TDRC/TYER)，而按作曲人、发布时间分组需要这两个字段，
 * 所以这里调用原生 TagModule（MediaMetadataRetriever 实现）补齐。
 */
export interface LocalExtraTags {
  composer: string | null
  year: string | null
  genre: string | null
  track: string | null
  disc: string | null
  albumArtist: string | null
}

/** getAllTags 的返回：基础信息 + 扩展标签，一次原生调用拿全 */
interface AllTagsResult extends Partial<LocalExtraTags> {
  name?: string | null
  singer?: string | null
  albumName?: string | null
  bitrate?: string | null
  interval?: number | null
}

interface TagModuleType {
  getExtraTags: (path: string) => Promise<Partial<LocalExtraTags> | null>
  /** 一次性读取全部字段，老版本 APK 里可能不存在 */
  getAllTags?: (path: string) => Promise<AllTagsResult | null>
}

const tagModule = NativeModules.TagModule as TagModuleType | undefined

/** 原生标签模块是否可用（旧版本 APK 或其它平台可能没有） */
export const isExtraTagSupported = !!tagModule?.getExtraTags

const emptyTags: LocalExtraTags = {
  composer: null,
  year: null,
  genre: null,
  track: null,
  disc: null,
  albumArtist: null,
}

const normalize = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text ? text : null
}

/**
 * 读取扩展标签，任何异常都会退化为全 null，调用方无需 catch
 */
export const getExtraTags = async(path: string): Promise<LocalExtraTags> => {
  if (!tagModule?.getExtraTags) return emptyTags
  try {
    const tags = await tagModule.getExtraTags(path)
    if (!tags) return emptyTags
    return {
      composer: normalize(tags.composer),
      year: normalize(tags.year),
      genre: normalize(tags.genre),
      track: normalize(tags.track),
      disc: normalize(tags.disc),
      albumArtist: normalize(tags.albumArtist),
    }
  } catch {
    return emptyTags
  }
}

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * 从路径里取文件名
 *
 * SAF 的 content:// 路径形如
 * `content://com.android.externalstorage.documents/tree/primary%3AMusic/document/primary%3AMusic%2Fsong.mp3`，
 * 直接按 `/` 切会得到 `primary%3AMusic%2Fsong.mp3` 这种文档 ID，
 * 所以先解码再按 `/` 切，最后去掉 `primary:` 这类卷前缀。
 */
export const fileNameFromPath = (path: string): string => {
  const decoded = safeDecode(path.split('?')[0])
  const base = decoded.split(/[\\/]/).pop() ?? decoded
  const index = base.lastIndexOf(':')
  return index >= 0 ? base.substring(index + 1) : base
}

const extOf = (path: string): string => {
  const name = fileNameFromPath(path)
  const index = name.lastIndexOf('.')
  return index > 0 ? name.substring(index + 1).toLowerCase() : ''
}

const nameOf = (path: string): string => {
  const name = fileNameFromPath(path)
  const index = name.lastIndexOf('.')
  return index > 0 ? name.substring(0, index) : name
}

/** 判断从路径/原生拿到的名字是否是 SAF 文档 ID 这类无效名字 */
export const isInvalidMusicName = (name: string | null | undefined): boolean => {
  const value = (name ?? '').trim()
  if (!value) return true
  if (value == 'document' || value == 'tree') return true
  if (/%[0-9a-f]{2}/i.test(value)) return true
  // primary:Music/song、home:xxx 这类 SAF 文档 ID（卷名:相对路径）
  return /^(primary|home|sdcard\d?|usb\d?|external_storage|internal_storage|emulated):/i.test(value)
}

export interface LocalFullMetadata {
  /** 基础信息，读取失败时为 null */
  info: MusicMetadataFull | null
  /** 扩展标签，读取失败时为全 null */
  tags: LocalExtraTags
  /** 是否走了一次性原生调用（用于统计性能收益） */
  singleCall: boolean
}

const buildInfoFromAllTags = (path: string, tags: AllTagsResult): MusicMetadataFull => {
  const ext = extOf(path)
  return {
    name: normalize(tags.name) ?? nameOf(path),
    singer: normalize(tags.singer) ?? '',
    albumName: normalize(tags.albumName) ?? '',
    // MediaMetadataRetriever 没有文件大小，这里填 0（本地列表不依赖它）
    size: 0,
    bitrate: normalize(tags.bitrate) ?? '',
    interval: typeof tags.interval === 'number' && isFinite(tags.interval) ? tags.interval : 0,
    type: ext,
    ext,
  } as unknown as MusicMetadataFull
}

const mergeTags = (native: LocalExtraTags, fallback: LocalExtraTags): LocalExtraTags => ({
  composer: native.composer ?? fallback.composer,
  year: native.year ?? fallback.year,
  genre: native.genre ?? fallback.genre,
  track: native.track ?? fallback.track,
  disc: native.disc ?? fallback.disc,
  albumArtist: native.albumArtist ?? fallback.albumArtist,
})

/**
 * 原生一次性读取的结果是否可信。
 *
 * MediaMetadataRetriever 对部分容器/损坏文件会返回全空：这时 name 只能由文件名兜底、
 * interval 为 0，用它入库会把歌名显示成 SAF 文档 ID（`primary:Music/xxx`）。
 * 这种情况必须回退到 jaudiotagger 的 readMetadata 再读一次。
 */
const isTrustedInfo = (info: MusicMetadataFull | null): boolean => {
  if (!info) return false
  if (isInvalidMusicName(info.name)) return false
  return (info.interval ?? 0) > 0
}

/**
 * 读取一首本地歌的「基础信息 + 扩展标签」。
 *
 * 优先用原生 getAllTags 一次读完（打开文件一次）；结果不可信或没有该接口时，
 * 退回 readMetadata + getExtraTags 两次调用。
 * 永远不会抛异常：基础信息读不到时 info 为 null，由调用方用文件名占位。
 */
export const readFullMetadata = async(path: string): Promise<LocalFullMetadata> => {
  let nativeInfo: MusicMetadataFull | null = null
  let nativeTags: LocalExtraTags | null = null

  if (tagModule?.getAllTags) {
    try {
      const result = await tagModule.getAllTags(path)
      if (result) {
        nativeInfo = buildInfoFromAllTags(path, result)
        nativeTags = {
          composer: normalize(result.composer),
          year: normalize(result.year),
          genre: normalize(result.genre),
          track: normalize(result.track),
          disc: normalize(result.disc),
          albumArtist: normalize(result.albumArtist),
        }
        if (isTrustedInfo(nativeInfo)) {
          return { info: nativeInfo, tags: nativeTags, singleCall: true }
        }
      }
    } catch {
      // 单次读取失败时继续走下面的稳妥路径
    }
  }

  const [fallbackInfo, fallbackTags] = await Promise.all([
    readMetadata(path).catch(() => null),
    getExtraTags(path),
  ])
  return {
    info: fallbackInfo ?? nativeInfo,
    tags: nativeTags ? mergeTags(nativeTags, fallbackTags) : fallbackTags,
    singleCall: false,
  }
}
