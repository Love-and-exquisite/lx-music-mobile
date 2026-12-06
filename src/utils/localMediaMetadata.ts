import { temporaryDirectoryPath, readDir, unlink, extname, type FileType } from '@/utils/fs'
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

let cleared = false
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

const clearPicCache = async() => {
  await unlink(picCachePath)
  cleared = true
}

export const readPic = async(dirPath: string): Promise<string> => {
  if (!cleared) await clearPicCache()
  return _readPic(dirPath, picCachePath)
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


