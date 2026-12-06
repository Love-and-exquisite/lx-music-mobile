import { LOCAL_LIST_ID } from '@/config/constant'
import { createList, overwriteListMusics, setActiveList, setFetchingListStatus } from '@/core/list'
import { updateSetting } from '@/core/common'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import { scanAudioFiles, readMetadata, type MusicMetadataFull } from '@/utils/localMediaMetadata'
import { getExtraTags, type LocalExtraTags } from '@/utils/localTags'
import { selectManagedFolder } from '@/utils/fs'
import { formatPlayTime2 } from '@/utils'
import { getData, saveData } from '@/plugins/storage'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'

const LOCAL_MUSIC_INITED_KEY = '@local_music_inited'

/**
 * 本地音乐库
 *
 * 设计：本地音乐用一个固定 id 的用户列表承载，列表内容 = 某个文件夹的镜像。
 * 这样可以直接复用已有的列表 UI / 排序 / 搜索 / 播放逻辑，无需新增页面。
 */

export const buildLocalMusicInfo = (
  filePath: string,
  metadata: MusicMetadataFull,
  tags?: LocalExtraTags,
): LX.Music.MusicInfoLocal => {
  return {
    id: filePath,
    name: metadata.name,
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
  const name = filePath.split(/[\\/]/).pop() ?? filePath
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

const createMusicInfos = async(filePaths: string[], errorPath: string[]): Promise<Map<string, LX.Music.MusicInfoLocal>> => {
  const list = new Map<string, LX.Music.MusicInfoLocal>()
  const paths = [...filePaths]
  while (paths.length) {
    const tasks = paths.splice(0, 5)
    await Promise.all(tasks.map(async path => {
      // 基础标签与扩展标签(作曲人/年份)一起读，扩展标签失败不影响歌曲入库
      const [info, tags] = await Promise.all([readMetadata(path), getExtraTags(path)])
      return [path, info, tags] as const
    })).then((res) => {
      for (const [path, info, tags] of res) {
        if (!info) {
          errorPath.push(path)
          continue
        }
        list.set(path, buildLocalMusicInfo(path, info, tags))
      }
    })
  }
  return list
}

/**
 * 扫描本地音乐文件夹，并覆盖"本地音乐"列表
 * @param folder 文件夹路径（支持 content:// 目录）
 * @param isSilent 静默扫描（启动自动扫描时为 true，不弹提示）
 */
export const scanLocalMusic = async(folder: string, isSilent: boolean = false) => {
  await ensureLocalList()
  setFetchingListStatus(LOCAL_LIST_ID, true)
  try {
    log.info(`scan local music folder: ${folder}`)
    let lastLogTime = 0
    const files = await scanAudioFiles(folder, {
      onProgress: (found, scannedDirs) => {
        // 递归扫描大目录时可能耗时较久，定期记录进度便于排查
        const now = Date.now()
        if (now - lastLogTime < 2000) return
        lastLogTime = now
        log.info(`scan local music: found ${found} audio files in ${scannedDirs} dirs`)
      },
    })
    log.info(`scan local music finished: ${files.length} audio files`)
    if (!files.length) {
      if (!isSilent) toast(global.i18n.t('list_local_music_empty_tip'), 'long')
      return
    }
    // 先以文件名建立列表，保证扫描过程中即可看到、可播放
    await overwriteListMusics(LOCAL_LIST_ID, files.map(file => buildLocalMusicInfoByFilePath(file.path)))
    if (!isSilent) toast(global.i18n.t('list_local_music_scan_tip', { total: files.length }), 'long')

    const errorPath: string[] = []
    const musicInfos = await createMusicInfos(files.map(file => file.path), errorPath)
    // 元数据解析失败的也保留（用文件名占位），否则子目录里格式特殊的歌会被丢掉
    const musics = files.map(file => musicInfos.get(file.path) ?? buildLocalMusicInfoByFilePath(file.path))
    await overwriteListMusics(LOCAL_LIST_ID, musics)
    if (errorPath.length) {
      log.warn('Parse local music metadata failed:\n' + errorPath.map(p => p.split('/').at(-1)).join('\n'))
    }
    if (!isSilent) {
      toast(global.i18n.t('list_local_music_scan_success', {
        total: files.length,
        failed: errorPath.length,
      }), 'long')
    }
  } catch (err: any) {
    log.error(err?.stack ?? String(err))
    if (!isSilent) toast(global.i18n.t('list_local_music_scan_failed'), 'long')
  } finally {
    setFetchingListStatus(LOCAL_LIST_ID, false)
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
 */
export const initLocalMusic = async() => {
  try {
    await ensureLocalList()
    // 首次启动时默认选中"本地音乐"列表（之后记住用户的选择）
    const inited = await getData<string>(LOCAL_MUSIC_INITED_KEY)
    if (!inited) {
      saveData(LOCAL_MUSIC_INITED_KEY, '1')
      setActiveList(LOCAL_LIST_ID)
    }

    if (settingState.setting['localMusic.isAutoScan'] && settingState.setting['localMusic.folder']) {
      void rescanLocalMusic(true)
    }
  } catch (err: any) {
    log.error(err?.stack ?? String(err))
  }
}
