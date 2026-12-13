import { NativeModules } from 'react-native'
import { temporaryDirectoryPath, readDir, unlink, extname, existsFile, type FileType } from '@/utils/fs'
import { getData, saveData } from '@/plugins/storage'
import { readPic as _readPic } from 'react-native-local-media-metadata'
export {
  type MusicMetadata,
  type MusicMetadataFull,
  readMetadata,
  writeMetadata,
  writePic,
  readLyric,
  writeLyric,
} from 'react-native-local-media-metadata'

const picCachePath = temporaryDirectoryPath + '/local-media-metadata'

// 部分车机/U 盘的文件提供方不会返回 mimeType，这里补一份扩展名兜底
const audioExtnames = new Set([
  'mp3', 'flac', 'ogg', 'oga', 'opus', 'wav', 'm4a', 'aac', 'ape', 'wv',
  'dsf', 'dff', 'mpc', 'aiff', 'aif', 'wma', 'mka', 'amr', 'caf', 'mid',
])

// 这些目录里不会有用户音乐，递归时直接跳过
const skipDirNames = new Set(['LOST.DIR', '$RECYCLE.BIN', 'System Volume Information'])

const isAudioFile = (file: FileType): boolean => {
  if (file.mimeType?.startsWith('audio/')) return true
  return audioExtnames.has(extname(file.name ?? '').toLowerCase())
}

const shouldSkipDir = (name: string, parentName: string, depth: number): boolean => {
  if (!name || name.startsWith('.')) return true
  if (skipDirNames.has(name)) return true
  // 存储根目录下的 Android/data、Android/obb 通常不可读且不含用户音乐
  if (depth === 0 && parentName.toLowerCase() === 'android' &&
    (name.toLowerCase() === 'data' || name.toLowerCase() === 'obb')) return true
  return false
}

export interface ScanAudioFilesOptions {
  /** 最大递归深度，默认 32 */
  maxDepth?: number
  /** 同时读取的目录数，默认 4 */
  concurrency?: number
  /** 进度回调：已找到的音频数、已扫描的目录数、当前目录路径 */
  onProgress?: (found: number, scannedDirs: number, dirPath: string) => void
}

/**
 * 递归扫描目录下的所有音频文件。
 *
 * 注意：上游实现只读取一层目录，选择包含子文件夹的音乐目录时会漏歌，
 * 这里改为广度优先的递归扫描，并跳过不可读的子目录，避免整次扫描失败。
 */
export const scanAudioFiles = async(dirPath: string, options: ScanAudioFilesOptions = {}): Promise<FileType[]> => {
  const maxDepth = options.maxDepth ?? 32
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, 8))
  const result: FileType[] = []
  const visitedDirs = new Set<string>()
  const seenFiles = new Set<string>()
  const queue: Array<{ path: string, name: string, depth: number }> = [{ path: dirPath, name: '', depth: 0 }]
  let scannedDirs = 0

  const worker = async() => {
    while (queue.length) {
      const dir = queue.shift()!
      if (dir.depth > maxDepth || visitedDirs.has(dir.path)) continue
      visitedDirs.add(dir.path)
      let nodes: FileType[]
      try {
        nodes = await readDir(dir.path)
      } catch (err) {
        // 根目录读不到说明选择的文件夹无效，直接抛出由调用方提示"扫描失败"
        if (dir.depth === 0) throw err
        // 子目录无权限、介质被移除等情况跳过，继续扫描其它目录
        continue
      }
      scannedDirs++
      const parentName = dir.name || dir.path.split('/').pop() || ''
      for (const node of nodes) {
        const nodeName = node.name ?? ''
        if (node.isDirectory) {
          if (shouldSkipDir(nodeName, parentName, dir.depth)) continue
          if (!visitedDirs.has(node.path)) queue.push({ path: node.path, name: nodeName, depth: dir.depth + 1 })
        } else if (isAudioFile(node)) {
          if (seenFiles.has(node.path)) continue
          seenFiles.add(node.path)
          result.push(node)
        }
      }
      options.onProgress?.(result.length, scannedDirs, dir.path)
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker))
  return result
}

// 封面缓存索引：重启后仍可直接命中，避免重新从音频文件解码封面导致列表卡顿/封面空白
const picIndexKey = '@local_pic_index_v1'
const picIndex = new Map<string, string>()
let picIndexLoaded: Promise<void> | null = null
let picIndexSaveTimer: ReturnType<typeof setTimeout> | null = null
let picActiveCount = 0
const picWaitQueue: Array<() => void> = []
const PIC_MAX_CONCURRENCY = 2
const PIC_INDEX_MAX = 5000

const loadPicIndex = async() => {
  if (!picIndexLoaded) {
    picIndexLoaded = (async() => {
      try {
        const data = await getData<Record<string, string>>(picIndexKey)
        if (data) {
          for (const key of Object.keys(data)) {
            if (picIndex.size >= PIC_INDEX_MAX) break
            const value = data[key]
            if (typeof value === 'string') picIndex.set(key, value)
          }
        }
      } catch {}
    })()
  }
  await picIndexLoaded
}

const savePicIndex = () => {
  if (picIndexSaveTimer) clearTimeout(picIndexSaveTimer)
  picIndexSaveTimer = setTimeout(() => {
    picIndexSaveTimer = null
    const data: Record<string, string> = {}
    let count = 0
    for (const [key, value] of picIndex) {
      if (count++ >= PIC_INDEX_MAX) break
      data[key] = value
    }
    void saveData(picIndexKey, data).catch(() => {})
  }, 2000)
}

const acquirePicSlot = () => {
  if (picActiveCount < PIC_MAX_CONCURRENCY) {
    picActiveCount++
    return Promise.resolve()
  }
  return new Promise<void>(resolve => {
    picWaitQueue.push(resolve)
  })
}

const releasePicSlot = () => {
  const next = picWaitQueue.shift()
  if (next) next()
  else picActiveCount--
}

/**
 * 清空封面缓存（仅在用户主动清理缓存时调用；启动时不再自动清空）
 */
export const clearPicCache = async() => {
  picIndex.clear()
  await unlink(picCachePath)
  await saveData(picIndexKey, {}).catch(() => {})
}

export const readPic = async(dirPath: string): Promise<string> => {
  await loadPicIndex()
  const cached = picIndex.get(dirPath)
  if (cached) {
    const exists = await existsFile(cached).catch(() => false)
    if (exists) return cached
    picIndex.delete(dirPath)
  }
  await acquirePicSlot()
  try {
    const rawPic = await _readPic(dirPath, picCachePath)
    const pic = rawPic ? await ensureThumb(rawPic) : rawPic
    if (pic && picIndex.size < PIC_INDEX_MAX) {
      picIndex.set(dirPath, pic)
      savePicIndex()
    }
    return pic
  } finally {
    releasePicSlot()
  }
}

// export interface MusicMetadata {
//   type: 'mp3' | 'flac' | 'ogg' | 'wav'
//   bitrate: string
//   interval: number
//   size: number
//   ext: 'mp3' | 'flac' | 'ogg' | 'wav'
//   albumName: string
//   singer: string
//   name: string
// }
// export const readMetadata = async(filePath: string): Promise<MusicMetadata | null> => {
//   return LocalMediaModule.readMetadata(filePath)
// }

// export const readPic = async(filePath: string): Promise<string> => {
//   return LocalMediaModule.readPic(filePath)
// }

// export const readLyric = async(filePath: string): Promise<string> => {
//   return LocalMediaModule.readLyric(filePath)
// }



const THUMB_MAX_SIZE = 640
const thumbCache = new Map<string, string>()

/**
 * 把原生提取出来的封面转成 640px 缩略图并缓存；失败则退回原图。
 * 缩略图让列表/播放页只需解码很小的 JPEG，避免打开页面时卡一下。
 */
const ensureThumb = async(picPath: string): Promise<string> => {
  const cached = thumbCache.get(picPath)
  if (cached) return cached
  const makeThumb = (NativeModules as any).TagModule?.makeThumb as
    | ((src: string, maxSize: number, out: string) => Promise<string>)
    | undefined
  if (typeof makeThumb !== 'function') return picPath
  const thumbPath = picPath.replace(/\.[^./\\]+$/, '') + '.thumb.jpg'
  if (await existsFile(thumbPath).catch(() => false)) {
    thumbCache.set(picPath, thumbPath)
    return thumbPath
  }
  try {
    const out = await makeThumb(picPath, THUMB_MAX_SIZE, thumbPath)
    if (out) {
      thumbCache.set(picPath, out)
      return out
    }
  } catch {}
  return picPath
}
