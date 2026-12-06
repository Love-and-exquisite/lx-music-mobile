import { NativeModules } from 'react-native'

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

interface TagModuleType {
  getExtraTags: (path: string) => Promise<Partial<LocalExtraTags> | null>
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
