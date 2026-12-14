import { NativeModules } from 'react-native'

import settingState from '@/store/setting/state'
import { copyFile, downloadFile, mkdir, stat, temporaryDirectoryPath, unlink } from '@/utils/fs'
import { log } from '@/utils/log'

interface TagModuleType {
  /** 把本地文件写入 SAF 目录，返回写入后的 document URI */
  saveToTree?: (treeUri: string, fileName: string, srcPath: string) => Promise<string>
}

const TagModule = NativeModules.TagModule as TagModuleType | undefined

/** 缓存文件名的安全字符过滤 */
const sanitizeName = (name: string) => name
  .replace(/[\\/:*?"<>|]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 100)

export const getLocalCacheFolder = () => {
  const folder = settingState.setting['localMusic.folder']
  return folder ?? ''
}

export const isCacheSupported = () => {
  const folder = getLocalCacheFolder()
  if (!folder) return false
  if (folder.startsWith('content://')) return typeof TagModule?.saveToTree == 'function'
  return true
}

/**
 * 根据音质猜后缀：服务器是无损（flac）时平均码率通常在 500kbps 以上
 */
const guessExt = (musicInfo: LX.Music.MusicInfoLocal) => {
  const meta = musicInfo.meta
  const bitrate = Number(meta.bitrate ?? 0)
  if (bitrate >= 500000) return 'flac'
  const ext = String(meta.ext ?? '').toLowerCase()
  if (ext == 'flac' || ext == 'mp3' || ext == 'm4a' || ext == 'wav' || ext == 'ogg') return ext
  return 'mp3'
}

const buildFileName = (musicInfo: LX.Music.MusicInfoLocal) => {
  const base = sanitizeName(`${musicInfo.singer} - ${musicInfo.name}`) || sanitizeName(musicInfo.name) || `cache_${Date.now()}`
  return `${base}.${guessExt(musicInfo)}`
}

/**
 * 把单首服务器歌曲缓存到本地曲库目录（SAF 目录）。
 * 流程：下载到缓存目录 → 用原生方法流式写入 SAF 目录 → 删除临时文件。
 */
export const cacheSongToLocal = async(musicInfo: LX.Music.MusicInfoLocal) => {
  const folder = getLocalCacheFolder()
  if (!folder) throw new Error('NO_FOLDER')
  if (folder.startsWith('content://') && typeof TagModule?.saveToTree != 'function') throw new Error('NO_NATIVE')

  const url = musicInfo.meta.filePath
  if (!/^https?:\/\//.test(url)) throw new Error('NOT_ONLINE')

  const fileName = buildFileName(musicInfo)
  const tmpPath = `${temporaryDirectoryPath}/lx_cache_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.bin`

  try {
    const job = downloadFile(url, tmpPath)
    const res = await job.promise
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(`HTTP_${res.statusCode}`)
    }
    const fileStat = await stat(tmpPath)
    if (!fileStat.size) throw new Error('EMPTY_FILE')
    if (folder.startsWith('content://')) {
      await TagModule.saveToTree(folder, fileName, tmpPath)
    } else {
      // 普通文件路径目录：直接拷贝（目录不存在时先创建）
      try { await mkdir(folder) } catch (err) { /* 已存在 */ }
      await copyFile(tmpPath, `${folder.replace(/\/+$/, '')}/${fileName}`)
    }
    return fileName
  } finally {
    try {
      await unlink(tmpPath)
    } catch (err) {
      log.warn(`remove cache temp file failed: ${tmpPath}`)
    }
  }
}

export interface CacheBatchResult {
  total: number
  success: number
  failed: number
}

/**
 * 批量缓存，串行执行避免同时下载过多把车机网络/CPU 占满。
 */
export const cacheSongsToLocal = async(
  musicInfos: LX.Music.MusicInfoLocal[],
  onProgress?: (done: number, total: number) => void,
): Promise<CacheBatchResult> => {
  const total = musicInfos.length
  let success = 0
  let failed = 0
  for (let i = 0; i < musicInfos.length; i++) {
    try {
      await cacheSongToLocal(musicInfos[i])
      success++
    } catch (err: any) {
      failed++
      log.warn(`cache song failed: ${musicInfos[i].name} - ${String(err?.message ?? err)}`)
    }
    onProgress?.(i + 1, total)
  }
  return { total, success, failed }
}
