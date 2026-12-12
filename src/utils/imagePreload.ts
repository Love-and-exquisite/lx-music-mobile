import { Image } from 'react-native'

const preloaded = new Set<string>()
const MAX_PRELOADED = 120

/**
 * 预取封面到图片缓存：切歌时就提前解码，打开播放页时直接命中，避免开页瞬间掉帧
 */
export const preloadImage = (url?: string | null) => {
  if (!url) return
  if (preloaded.has(url)) return
  if (preloaded.size >= MAX_PRELOADED) preloaded.clear()
  preloaded.add(url)
  void Image.prefetch(url).catch(() => {
    preloaded.delete(url)
  })
}
