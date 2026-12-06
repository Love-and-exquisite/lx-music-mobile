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

const extOf = (path: string): string => {
  const name = path.split(/[\\/]/).pop() ?? path
  const index = name.lastIndexOf('.')
  return index > 0 ? name.substring(index + 1).toLowerCase() : ''
}

const nameOf = (path: string): string => {
  const name = path.split(/[\\/]/).pop() ?? path
  const index = name.lastIndexOf('.')
  return index > 0 ? name.substring(0, index) : name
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

/**
 * 读取一首本地歌的「基础信息 + 扩展标签」。
 *
 * 优先用原生 getAllTags 一次读完（打开文件一次），没有该接口时退回两次调用。
 * 永远不会抛异常：基础信息读不到时 info 为 null，由调用方用文件名占位。
 */
export const readFullMetadata = async(path: string): Promise<LocalFullMetadata> => {
  if (tagModule?.getAllTags) {
    try {
      const result = await tagModule.getAllTags(path)
      if (result) {
        return {
          info: buildInfoFromAllTags(path, result),
          tags: {
            composer: normalize(result.composer),
            year: normalize(result.year),
            genre: normalize(result.genre),
            track: normalize(result.track),
            disc: normalize(result.disc),
            albumArtist: normalize(result.albumArtist),
          },
          singleCall: true,
        }
      }
    } catch {
      // 单次读取失败时继续走下面的稳妥路径
    }
  }

  const [info, tags] = await Promise.all([
    readMetadata(path).catch(() => null),
    getExtraTags(path),
  ])
  return { info, tags, singleCall: false }
}
