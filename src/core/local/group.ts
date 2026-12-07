/**
 * 本地音乐分组（艺人 / 作曲人 / 专辑 / 发布时间）
 *
 * 纯函数，不依赖 react / 全局状态，方便单测。
 */

export type GroupDimension = 'artist' | 'composer' | 'album' | 'year'

export const GROUP_DIMENSIONS: GroupDimension[] = ['artist', 'composer', 'album', 'year']

export interface MusicGroup {
  /** 分组标识（同一维度内唯一，用于 key） */
  key: string
  /** 展示名（可能是「未知作曲人」这类占位文案） */
  title: string
  /** 该组内歌曲 */
  musics: LX.Music.MusicInfoLocal[]
  /** 年份分组时的排序权重，其它维度为 0 */
  sortValue: number
}

export interface PageResult<T> {
  items: T[]
  page: number
  totalPages: number
  total: number
}

/** 分组列表每页数量（车机屏幕大，一页放得下 30 个分组） */
export const GROUP_PAGE_SIZE = 30
/** 组内歌曲每页数量 */
export const GROUP_SONG_PAGE_SIZE = 100

const trim = (value: string | null | undefined): string => (value ?? '').trim()

/**
 * 从「发布时间」字段里提取四位年份
 * 支持 2024、2024-05-01、2024/05、2024.05 等常见写法
 */
export const parseYear = (value: string | null | undefined): string => {
  const match = trim(value).match(/(?:19|20)\d{2}/)
  return match ? match[0] : ''
}

/**
 * 多值字段的分隔符：/ 、 , ; & 以及 feat. / ft. / with / x 这类合作写法
 */
const NAME_SPLIT_RE = /[\/／、,，;；&＆]|\s+(?:feat\.?|ft\.?|with|x)\s+/gi

/**
 * 把「A/B」「A、B」「A feat. B」这类多艺人字符串拆成单个艺人
 *
 * 去重、去空、保持原顺序。单个艺人原样返回。
 */
export const splitNames = (value: string | null | undefined): string[] => {
  const raw = trim(value)
  if (!raw) return []
  const names = new Set<string>()
  for (const part of raw.split(NAME_SPLIT_RE)) {
    const name = part.trim()
    if (name) names.add(name)
  }
  return [...names]
}

/**
 * 取某首歌在指定维度下的分组值，可能返回多个（多艺人/多作曲人）
 *
 * 专辑与年份是单值；艺人、作曲人会按分隔符拆开，保证同一首歌能出现在每个艺人自己的分组里。
 */
export const getGroupValues = (music: LX.Music.MusicInfoLocal, dimension: GroupDimension): string[] => {
  switch (dimension) {
    case 'artist':
      return splitNames(music.singer)
    case 'composer':
      return splitNames(music.meta.composer)
    case 'album': {
      const album = trim(music.meta.albumName)
      return album ? [album] : []
    }
    case 'year': {
      const year = parseYear(music.meta.year)
      return year ? [year] : []
    }
    default:
      return []
  }
}

/**
 * 取某首歌在指定维度下的首个分组值（空值返回 ''）
 */
export const getGroupValue = (music: LX.Music.MusicInfoLocal, dimension: GroupDimension): string => {
  return getGroupValues(music, dimension)[0] ?? ''
}

/** 空值歌曲归入的「未分组」，固定排在第一页第一个，避免被大量分组挤到后面翻不到 */
export const UNKNOWN_GROUP_KEY = '\u0000unknown'

/**
 * 按维度分组，空值的歌归入「未分组」并固定排在最前
 */
export const buildGroups = (
  musics: LX.Music.MusicInfoLocal[],
  dimension: GroupDimension,
  unknownLabel: string,
): MusicGroup[] => {
  const map = new Map<string, MusicGroup>()

  for (const music of musics) {
    const values = getGroupValues(music, dimension)
    // 多艺人/多作曲人的歌会分别进入每个艺人的分组；没有任何值则归入「未分组」
    const keys = values.length ? values : ['']
    for (const value of keys) {
      const key = value || UNKNOWN_GROUP_KEY
      let group = map.get(key)
      if (!group) {
        group = {
          key,
          title: value || unknownLabel,
          musics: [],
          sortValue: value ? Number(value) || 0 : 0,
        }
        map.set(key, group)
      }
      group.musics.push(music)
    }
  }

  const groups = [...map.values()]
  if (dimension === 'year') {
    // 发布时间：新的在前，未分组固定最前
    groups.sort((a, b) => {
      const aUnknown = a.key === UNKNOWN_GROUP_KEY
      const bUnknown = b.key === UNKNOWN_GROUP_KEY
      if (aUnknown != bUnknown) return aUnknown ? -1 : 1
      return b.sortValue - a.sortValue
    })
  } else {
    // 其它维度：歌多的在前，数量相同按名称排序，未分组固定最前
    groups.sort((a, b) => {
      const aUnknown = a.key === UNKNOWN_GROUP_KEY
      const bUnknown = b.key === UNKNOWN_GROUP_KEY
      if (aUnknown != bUnknown) return aUnknown ? -1 : 1
      if (a.musics.length != b.musics.length) return b.musics.length - a.musics.length
      return a.title.localeCompare(b.title)
    })
  }
  return groups
}

/**
 * 数组分页，page 从 1 开始，越界会被夹到合法范围
 */
export const paginate = <T>(items: T[], page: number, pageSize: number): PageResult<T> => {
  const total = items.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(Math.max(1, Math.floor(page) || 1), totalPages)
  const start = (safePage - 1) * pageSize
  return {
    items: items.slice(start, start + pageSize),
    page: safePage,
    totalPages,
    total,
  }
}
