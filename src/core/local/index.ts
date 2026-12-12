import { LOCAL_LIST_ID } from '@/config/constant'
import { createList, getListMusics, overwriteListMusics, setActiveList, setFetchingListStatus } from '@/core/list'
import { updateSetting } from '@/core/common'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import { scanAudioFiles, type MusicMetadataFull } from '@/utils/localMediaMetadata'
import { fileNameFromPath, isInvalidMusicName, readFullMetadata, type LocalExtraTags } from '@/utils/localTags'
import { selectManagedFolder, type FileType } from '@/utils/fs'
import { formatPlayTime2 } from '@/utils'
import { getData, saveData } from '@/plugins/storage'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import { resetLocalScanProgress, setLocalScanProgress } from './progress'
import { setLocalScanMetrics } from './metrics'

const LOCAL_MUSIC_INITED_KEY = '@local_music_inited'
/** 上次完成扫描的时间戳，用于避免每次冷启动都重扫 */
const LOCAL_MUSIC_LAST_SCAN_KEY = '@local_music_last_scan'
/** 冷启动后延迟多久再跑本地音乐的重活（让首屏先渲染出来） */
const LOCAL_INIT_DELAY = 1200
/** 自动扫描再额外等待的时间，避免一进应用就长时间占用磁盘 */
const AUTO_SCAN_DELAY = 2500
/** 自动扫描冷却时间：10 分钟内不重复扫 */
const AUTO_SCAN_COOLDOWN = 10 * 60 * 1000
/**
 * 缓存版本号：
 * v1 存过一批「歌名是 SAF 文档 ID」的错误结果，升级时必须换 key 让旧缓存失效。
 */
const LOCAL_MUSIC_CACHE_KEY = '@local_music_meta_cache_v2'

/** 读取标签的并发数：车机 CPU 性能有限，太高反而更慢 */
const READ_CONCURRENCY = 6
/** 扫描阶段的进度上报间隔 */
const SCAN_PROGRESS_INTERVAL = 200
/** 列表渐进刷新间隔（毫秒）与条数 */
const LIST_FLUSH_INTERVAL = 800
const LIST_FLUSH_COUNT = 80

/**
 * 本地音乐库
 *
 * 设计：本地音乐用一个固定 id 的用户列表承载，列表内容 = 某个文件夹的镜像。
 * 这样可以直接复用已有的列表 UI / 排序 / 搜索 / 播放逻辑，无需新增页面。
 */

interface MetaCacheItem {
  /** 文件修改时间 */
  m: number
  /** 文件大小 */
  s: number
  music: LX.Music.MusicInfoLocal
}
type MetaCache = Record<string, MetaCacheItem>

export const buildLocalMusicInfo = (
  filePath: string,
  metadata: MusicMetadataFull,
  tags?: LocalExtraTags,
): LX.Music.MusicInfoLocal => {
  const fileName = fileNameFromPath(filePath)
  const dotIndex = fileName.lastIndexOf('.')
  const fallbackName = dotIndex > 0 ? fileName.substring(0, dotIndex) : fileName
  return {
    id: filePath,
    // 极端情况下标签里的歌名可能是 SAF 文档 ID，这时用文件名兜底
    name: isInvalidMusicName(metadata.name) ? fallbackName : metadata.name,
    singer: metadata.singer,
    source: 'local',
    interval: formatPlayTime2(metadata.interval),
    meta: {
      albumName: metadata.albumName,
      filePath,
      songId: filePath,
      picUrl: '',
      ext: metadata.ext,
      // 作曲人 / 发布年份用于本地音乐分组，旧版本没有原生标签模块时为空
      composer: tags?.composer ?? null,
      year: tags?.year ?? null,
      genre: tags?.genre ?? null,
      track: tags?.track ?? null,
      disc: tags?.disc ?? null,
    },
  }
}

const buildLocalMusicInfoByFilePath = (filePath: string): LX.Music.MusicInfoLocal => {
  const name = fileNameFromPath(filePath)
  const index = name.lastIndexOf('.')
  return {
    id: filePath,
    name: index > 0 ? name.substring(0, index) : name,
    singer: '',
    source: 'local',
    interval: null,
    meta: {
      albumName: '',
      filePath,
      songId: filePath,
      picUrl: '',
      ext: index > 0 ? name.substring(index + 1) : '',
    },
  }
}

const getMetaCache = async(): Promise<MetaCache> => {
  try {
    const cache = await getData<MetaCache>(LOCAL_MUSIC_CACHE_KEY)
    return cache && typeof cache == 'object' ? cache : {}
  } catch {
    return {}
  }
}

const saveMetaCache = async(cache: MetaCache) => {
  try {
    await saveData(LOCAL_MUSIC_CACHE_KEY, cache)
  } catch (err: any) {
    log.warn('save local music cache failed: ' + (err?.message ?? String(err)))
  }
}

export const getLocalListInfo = () => listState.userList.find(l => l.id === LOCAL_LIST_ID)

/**
 * 确保"本地音乐"列表存在
 */
export const ensureLocalList = async() => {
  let info = getLocalListInfo()
  if (info) return info
  await createList({
    id: LOCAL_LIST_ID,
    name: global.i18n.t('list_local_music'),
    position: 0,
  })
  return getLocalListInfo()
}

/**
 * 修正列表里已存在的无效歌名
 *
 * 旧版本把 SAF 文档 ID（`primary:Music/xxx.mp3`）当成歌名写进了列表并持久化，
 * 打开播放器时列表直接从存储里读，会先显示这些长串，等自动扫描跑完才被覆盖。
 * 这里在启动时先就地修正一遍，避免"打开先看到 primary…，过一会儿才正常"。
 */
export const sanitizeLocalMusicNames = async() => {
  if (!getLocalListInfo()) return
  const musics = await getListMusics(LOCAL_LIST_ID) as LX.Music.MusicInfoLocal[]
  if (!musics.length) return
  let changed = false
  const next = musics.map((music) => {
    if (!isInvalidMusicName(music.name)) return music
    changed = true
    const fileName = fileNameFromPath(music.meta?.filePath ?? music.id)
    const dotIndex = fileName.lastIndexOf('.')
    return {
      ...music,
      name: dotIndex > 0 ? fileName.substring(0, dotIndex) : fileName,
    }
  })
  if (changed) await overwriteListMusics(LOCAL_LIST_ID, next)
}

let lastScanProgressAt = 0

const reportScanProgress = (found: number, dirs: number, currentDir: string, force = false) => {
  const now = Date.now()
  if (!force && now - lastScanProgressAt < SCAN_PROGRESS_INTERVAL) return
  lastScanProgressAt = now
  setLocalScanProgress({ phase: 'scanning', found, dirs, currentDir })
}

/**
 * 逐首读取标签并填充到列表
 *
 * - 命中缓存的歌曲（路径 + 修改时间 + 大小都没变）不再读取标签；
 * - 每处理一段时间把已有结果写回列表，用户能实时看到"已录入多少首"；
 */
const readMusicInfos = async(files: FileType[], cache: MetaCache) => {
  const musics = new Map<string, LX.Music.MusicInfoLocal>()
  const errorPaths: string[] = []
  const total = files.length
  let done = 0
  let readCount = 0
  let cachedCount = 0
  let lastFlushAt = 0
  let flushChain: Promise<unknown> = Promise.resolve()

  const flush = (force = false) => {
    const now = Date.now()
    if (!force && now - lastFlushAt < LIST_FLUSH_INTERVAL) return
    lastFlushAt = now
    const snapshot = files.map(file => musics.get(file.path) ?? buildLocalMusicInfoByFilePath(file.path))
    // 串行写回，避免多次 overwrite 乱序覆盖
    flushChain = flushChain
      .then(() => overwriteListMusics(LOCAL_LIST_ID, snapshot))
      .catch((err: any) => { log.warn('flush local music list failed: ' + (err?.message ?? String(err))) })
  }

  let cursor = 0
  const worker = async() => {
    while (cursor < files.length) {
      const file = files[cursor++]
      const mtime = file.lastModified ?? 0
      const size = file.size ?? 0
      const cached = cache[file.path]
      // 缓存里若是「primary:Music/xxx」这类无效歌名则视为未命中，重新读取
      if (cached && cached.m === mtime && cached.s === size && !isInvalidMusicName(cached.music.name)) {
        musics.set(file.path, cached.music)
        cachedCount++
      } else {
        readCount++
        const { info, tags } = await readFullMetadata(file.path)
        if (info) {
          const music = buildLocalMusicInfo(file.path, info, tags)
          musics.set(file.path, music)
          cache[file.path] = { m: mtime, s: size, music }
        } else {
          errorPaths.push(file.path)
        }
      }
      done++
      if (done % 20 === 0 || done === total) {
        setLocalScanProgress({ phase: 'reading', total, done, failed: errorPaths.length })
      }
      flush()
    }
  }

  await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, files.length) }, worker))
  flush(true)
  await flushChain
  return { musics, errorPaths, readCount, cachedCount }
}

/**
 * 扫描本地音乐文件夹，并覆盖"本地音乐"列表
 * @param folder 文件夹路径（支持 content:// 目录）
 * @param isSilent 静默扫描（启动自动扫描时为 true，不弹提示）
 */
export const scanLocalMusic = async(folder: string, isSilent: boolean = false) => {
  await ensureLocalList()
  setFetchingListStatus(LOCAL_LIST_ID, true)
  setLocalScanProgress({ phase: 'scanning', found: 0, dirs: 0, currentDir: folder })
  let success = false
  const scanStartedAt = Date.now()
  try {
    log.info(`scan local music folder: ${folder}`)
    const files = await scanAudioFiles(folder, {
      onProgress: (found, scannedDirs, currentDir) => {
        reportScanProgress(found, scannedDirs, currentDir)
      },
    })
    const scanMs = Date.now() - scanStartedAt
    log.info(`scan local music finished: ${files.length} audio files in ${scanMs}ms`)
    if (!files.length) {
      resetLocalScanProgress()
      if (!isSilent) toast(global.i18n.t('list_local_music_empty_tip'), 'long')
      return
    }
    // 先以文件名建立列表，保证读取标签期间列表里已经有歌、可以播放
    await overwriteListMusics(LOCAL_LIST_ID, files.map(file => buildLocalMusicInfoByFilePath(file.path)))
    if (!isSilent) toast(global.i18n.t('list_local_music_scan_tip', { total: files.length }), 'long')

    setLocalScanProgress({ phase: 'reading', total: files.length, done: 0, failed: 0 })
    const cache = await getMetaCache()
    const readStartedAt = Date.now()
    const { musics, errorPaths, readCount, cachedCount } = await readMusicInfos(files, cache)
    const readMs = Date.now() - readStartedAt
    const result = files.map(file => musics.get(file.path) ?? buildLocalMusicInfoByFilePath(file.path))
    await overwriteListMusics(LOCAL_LIST_ID, result)

    // 只保留本次扫描到的文件，避免切换文件夹后缓存无限膨胀
    const nextCache: MetaCache = {}
    for (const file of files) {
      const item = cache[file.path]
      if (item) nextCache[file.path] = item
    }
    await saveMetaCache(nextCache)
    setLocalScanMetrics({
      startedAt: scanStartedAt,
      scanMs,
      readMs,
      total: files.length,
      readCount,
      cachedCount,
      failed: errorPaths.length,
    })
    success = true

    if (errorPaths.length) {
      log.warn('Parse local music metadata failed:\n' + errorPaths.map(p => p.split('/').at(-1)).join('\n'))
    }
    if (!isSilent) {
      toast(global.i18n.t('list_local_music_scan_success', {
        total: files.length,
        failed: errorPaths.length,
      }), 'long')
    }
  } catch (err: any) {
    log.error(err?.stack ?? String(err))
    if (!isSilent) toast(global.i18n.t('list_local_music_scan_failed'), 'long')
  } finally {
    resetLocalScanProgress()
    setFetchingListStatus(LOCAL_LIST_ID, false)
    // 记录扫描成功的时间，冷启动时据此跳过不必要的重复扫描
    if (success) void saveData(LOCAL_MUSIC_LAST_SCAN_KEY, Date.now())
  }
}

/**
 * 选择本地音乐文件夹并立即扫描
 */
export const selectLocalMusicFolder = async() => {
  let dir: Awaited<ReturnType<typeof selectManagedFolder>>
  try {
    dir = await selectManagedFolder(true)
  } catch (err: any) {
    log.error(err?.message ?? String(err))
    return
  }
  if (!dir?.path) return
  updateSetting({ 'localMusic.folder': dir.path })
  await scanLocalMusic(dir.path)
}

/**
 * 重新扫描当前已保存的文件夹
 */
export const rescanLocalMusic = async(isSilent: boolean = false) => {
  const folder = settingState.setting['localMusic.folder']
  if (!folder) {
    if (!isSilent) toast(global.i18n.t('list_local_music_no_folder_tip'), 'long')
    return
  }
  await scanLocalMusic(folder, isSilent)
}

/**
 * 启动时初始化本地音乐
 *
 * 只做最轻的「确保列表存在」，其余（修歌名、自动扫描）都推迟到首屏渲染之后，
 * 避免冷启动瞬间的 IO / CPU 抢占导致首页卡顿。
 */
export const initLocalMusic = async() => {
  try {
    await ensureLocalList()
    // 修歌名很轻（只是遍历内存里的列表），立刻做，避免首屏闪一下 primary 长串
    void sanitizeLocalMusicNames()
  } catch (err: any) {
    log.error(err?.stack ?? String(err))
  }
  setTimeout(() => {
    void deferredLocalInit()
  }, LOCAL_INIT_DELAY)
}

const deferredLocalInit = async() => {
  try {
    // 首次启动时默认选中"本地音乐"列表（之后记住用户的选择）
    const inited = await getData<string>(LOCAL_MUSIC_INITED_KEY)
    if (!inited) {
      saveData(LOCAL_MUSIC_INITED_KEY, '1')
      setActiveList(LOCAL_LIST_ID)
    }

    if (!settingState.setting['localMusic.isAutoScan'] || !settingState.setting['localMusic.folder']) return

    // 刚扫过就不再扫，避免每次打开应用都长时间占用磁盘
    const lastScanAt = await getData<number>(LOCAL_MUSIC_LAST_SCAN_KEY)
    if (typeof lastScanAt == 'number' && Date.now() - lastScanAt < AUTO_SCAN_COOLDOWN) return

    setTimeout(() => {
      void rescanLocalMusic(true)
    }, AUTO_SCAN_DELAY)
  } catch (err: any) {
    log.error(err?.stack ?? String(err))
  }
}
