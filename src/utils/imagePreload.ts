import { Image } from 'react-native'

const preloaded = new Set<string>()
const MAX_PRELOADED = 120

/**
 * 预取封面到图片缓存：切歌时就提前解码，打开播放页时直接命中，避免开页瞬间掉帧
 */
export const preloadImage = (url?: string | null) => {
  if (!url) return
  // 本地 file:// 图片由 readPic 缩略图 + Fresco 内存缓存处理，prefetch 在部分机型上会抛异常
  if (!/^https?:/.test(url)) return
  if (preloaded.has(url)) return
  if (preloaded.size >= MAX_PRELOADED) preloaded.clear()
  preloaded.add(url)
  void Image.prefetch(url).catch(() => {
    preloaded.delete(url)
  })
}
