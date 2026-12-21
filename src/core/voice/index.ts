import { DeviceEventEmitter, NativeModules, type EmitterSubscription } from 'react-native'
import { LOCAL_LIST_ID, LIST_IDS } from '@/config/constant'
import { play, pause, playNext, playPrev, playList, togglePlay } from '@/core/player/player'
import { getListMusics, setTempList } from '@/core/list'
import { search } from '@/core/search/music'
import { ensureConfigLoaded, searchTracks, toMusicInfo } from '@/core/bydsync'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import listState from '@/store/list/state'
import musicSdk from '@/utils/musicSdk'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'

/**
 * 比亚迪车机语音助手适配
 *
 * 车机语音（com.byd.autovoice）会向本应用发送广播，原生层 VoiceReceiver 把这些广播
 * 转成 'voice-command' 事件发给 JS；JS 执行完播放动作后，再把当前播放状态回报给车机，
 * 这样语音助手就能回答"正在播放 xxx"。
 *
 * 另外兼容酷我车机协议（cn.kuwo.kwmusicauto.action.*），见原生 VoiceReceiver。
 */

export interface VoiceCommand {
  type: 'openApp' | 'searchPlay' | 'playFavorite' | 'continuePlay' | 'player'
  keyword?: string | null
  artist?: string | null
  playerAction?: string | null
}

interface VoiceNativeModule {
  // 原生侧存的是 JSON 字符串（SharedPreferences），这里做兼容解析
  consumePendingCommand: () => Promise<VoiceCommand | string | null>
  clearPendingCommand: () => void
  getTipEnabled: () => Promise<boolean>
  setTipEnabled: (enabled: boolean) => void
  reregisterVoice: () => void
  reportState: (playing: boolean, title: string, artist: string) => void
  getDiagnostics?: () => Promise<VoiceDiagnostics>
  openAccessibilitySettings?: () => void
  isAccessibilityEnabled?: () => Promise<boolean>
  testCommand?: () => void
}

export interface VoiceDiagnostics {
  lastRegister?: string
  lastAction?: string
  lastActionAt?: string
  lastExtras?: string
  lastError?: string
  log?: string
  targets?: string
  probes?: string
  aidl?: string
}

const nativeVoice: VoiceNativeModule | undefined = NativeModules.VoiceModule

export const isVoiceSupported = nativeVoice != null

let inited = false
let lastCommandKey = ''
let lastCommandTime = 0
const subscriptions: EmitterSubscription[] = []

const t = (key: string, params?: Record<string, string | number>) =>
  (global.i18n.t as unknown as (k: string, p?: any) => string)(key, params)

const sleep = async(ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

const normalizeText = (value?: string | null) => (value ?? '').trim().toLowerCase()

// 本地曲库缓存：车机语音有响应超时，本地检索必须是毫秒级，不能每次都去存储里读几千首
const LOCAL_CACHE_TTL = 30 * 1000
let localMusicsCache: LX.Music.MusicInfoLocal[] = []
let localMusicsCacheTime = 0

const getLocalMusics = async() => {
  const now = Date.now()
  if (localMusicsCacheTime && now - localMusicsCacheTime < LOCAL_CACHE_TTL) return localMusicsCache
  localMusicsCache = (await getListMusics(LOCAL_LIST_ID)) as LX.Music.MusicInfoLocal[]
  localMusicsCacheTime = now
  return localMusicsCache
}

export const clearLocalMusicCache = () => {
  localMusicsCacheTime = 0
}

/** 在本地曲库里按歌名 / 歌手模糊匹配 */
const searchLocalMusics = async(keyword?: string | null, artist?: string | null) => {
  const kw = normalizeText(keyword)
  const ar = normalizeText(artist)
  if (!kw && !ar) return []
  let musics: LX.Music.MusicInfoLocal[] = []
  try {
    musics = await getLocalMusics()
  } catch (err: any) {
    log.warn('voice local search failed: ' + (err?.message ?? String(err)))
    return []
  }
  return musics.filter((music) => {
    const name = normalizeText(music.name)
    const singer = normalizeText(music.singer)
    if (ar && !singer.includes(ar)) return false
    if (!kw) return true
    return name.includes(kw) || singer.includes(kw)
  })
}

/** 在线音源可能还没初始化完（启动时延后初始化），这里等它就绪再查 */
const waitSourceReady = async(source: string, timeout = 6000) => {
  if (source === 'all') return true
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (musicSdk[source as keyof typeof musicSdk]) return true
    await sleep(150)
  }
  return false
}

const searchOnline = async(text: string, source: string) => {
  await waitSourceReady(source)
  for (let i = 0; i < 2; i++) {
    try {
      const result = await search(text, 1, source as any)
      if (result.length) return result
    } catch (err: any) {
      log.warn(`voice online search failed(${i}): ` + (err?.message ?? String(err)))
    }
    if (i === 0) await sleep(800)
  }
  return []
}

const playMusics = async(listId: string, list: LX.Music.MusicInfoLocal[]) => {
  await setTempList(listId, list as unknown as LX.Music.MusicInfoOnline[])
  await playList(LIST_IDS.TEMP, 0)
}

/** 服务器曲库（Music Tag Web / Subsonic）模糊搜索，没配服务器就跳过 */
const withTimeout = async<T>(task: Promise<T>, ms: number, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      task,
      new Promise<T>(resolve => {
        timer = setTimeout(() => { resolve(fallback) }, ms)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

const searchServerMusics = async(keyword?: string | null, artist?: string | null) => {
  const text = [keyword, artist].filter(v => !!v && v.trim().length > 0).join(' ').trim()
  if (!text) return []
  try {
    const cfg = await ensureConfigLoaded()
    if (!cfg.host) return []
    // 服务器在公网/内网都可能失联，别让语音命令一直等：5 秒没结果就当没查到
    const res = await withTimeout(searchTracks(text, 1, 30), 5000, null)
    if (!res) {
      log.warn('voice server search timeout')
      return []
    }
    return res.items.map(track => toMusicInfo(track)).slice(0, 30)
  } catch (err: any) {
    log.warn('voice server search failed: ' + (err?.message ?? String(err)))
    return []
  }
}

const handleSearchPlay = async(keyword?: string | null, artist?: string | null) => {
  const text = [keyword, artist].filter(v => !!v && v.trim().length > 0).join(' ').trim()
  if (!text) return

  // 1) 本地优先：命中即播，车机语音不会因为等待网络而超时
  const localList = await searchLocalMusics(keyword, artist)
  if (localList.length) {
    log.info(`voice play local: ${text} (${localList.length})`)
    await playMusics(`voice_local_${Date.now()}`, localList)
    return
  }

  // 2) 本地没有，再查服务器曲库（设置里配过才查）
  const serverList = await searchServerMusics(keyword, artist)
  if (serverList.length) {
    log.info(`voice play server: ${text} (${serverList.length})`)
    await playMusics(`voice_server_${Date.now()}`, serverList)
    return
  }

  // 3) 在线音源兜底
  const source = (settingState.setting as any)['search.temp_source'] ?? 'kw'
  log.info(`voice search play: ${text} (${source})`)
  const result = await searchOnline(text, source)
  if (!result.length) {
    toast(t('voice_search_empty_tip', { name: text }), 'long')
    return
  }
  await setTempList(`voice_${Date.now()}`, result)
  await playList(LIST_IDS.TEMP, 0)
}

const handleOpenApp = async() => {
  // 车机语音在「打开音乐」后期待马上有声音，否则会播报网络异常并切到系统本地音乐。
  // 这里直接续播上次的歌曲；从没播过就播当前列表（默认本地曲库）第一首。
  if (playerState.isPlay) return
  if (playerState.musicInfo.id) {
    void play()
    return
  }
  const activeId = listState.activeListId ?? LOCAL_LIST_ID
  try {
    await playList(activeId, 0)
  } catch (err: any) {
    log.warn('voice open app play failed: ' + (err?.message ?? String(err)))
  }
}

const handleContinuePlay = async() => {
  const activeId = listState.activeListId
  if (!playerState.musicInfo.id) {
    // 还没有播放过任何歌曲，直接播放当前列表第一首
    if (activeId) await playList(activeId, 0)
    return
  }
  if (playerState.isPlay) return
  void play()
}

const handlePlayerAction = (action?: string | null) => {
  switch (action) {
    case 'play':
    case 'resume':
      void play()
      break
    case 'pause':
      void pause()
      break
    case 'toggle':
      void togglePlay()
      break
    case 'next':
      void playNext()
      break
    case 'prev':
      void playPrev()
      break
    default:
      void togglePlay()
      break
  }
}

export const handleVoiceCommand = async(command: VoiceCommand) => {
  if (!command?.type) return
  // 同一指令在极短时间内可能被多个广播通道重复投递
  const key = JSON.stringify(command)
  const now = Date.now()
  if (key === lastCommandKey && now - lastCommandTime < 1500) {
    log.info('voice-command duplicate skipped: ' + key)
    return
  }
  lastCommandKey = key
  lastCommandTime = now

  log.info('voice-command: ' + key)
  if (nativeVoice) nativeVoice.clearPendingCommand()

  try {
    switch (command.type) {
      case 'openApp':
        await handleOpenApp()
        break
      case 'searchPlay':
        await handleSearchPlay(command.keyword, command.artist)
        break
      case 'playFavorite':
        await playList(LIST_IDS.LOVE, 0)
        break
      case 'continuePlay':
        await handleContinuePlay()
        break
      case 'player':
        handlePlayerAction(command.playerAction)
        break
      default:
        log.warn(`unknown voice command type: ${command.type as string}`)
        break
    }
  } catch (err: any) {
    log.error(err?.stack ?? String(err))
    toast(t('voice_command_failed_tip'), 'long')
  } finally {
    // 车机语音会等应用回报播放状态，这里在动作完成后主动补报两次
    reportStateSoon()
  }
}

const reportState = () => {
  if (!nativeVoice) return
  const info = playerState.musicInfo
  try {
    nativeVoice.reportState(!!playerState.isPlay, info?.name ?? '', info?.singer ?? '')
  } catch (err: any) {
    log.error('reportVoiceState error: ' + (err?.message ?? String(err)))
  }
}

// 命令执行后补报：播放器状态变更事件有时比语音超时还晚
// 本地曲库被扫描覆盖后，语音检索的缓存需要失效
const handleListUpdate = (ids: string[]) => {
  if (ids.includes(LOCAL_LIST_ID)) clearLocalMusicCache()
}

const reportStateSoon = () => {
  setTimeout(reportState, 300)
  setTimeout(reportState, 1500)
}

/**
 * 初始化语音指令处理，应在播放器初始化之后调用
 */
export const initVoice = () => {
  if (inited || !nativeVoice) return
  inited = true

  subscriptions.push(
    DeviceEventEmitter.addListener('voice-command', (command: VoiceCommand) => {
      void handleVoiceCommand(command)
    }),
  )

  global.state_event.on('playStateChanged', reportState)
  global.state_event.on('playMusicInfoChanged', reportState)
  global.app_event.on('myListMusicUpdate', handleListUpdate)

  // 冷启动时被语音拉起的指令
  nativeVoice.consumePendingCommand().then((command) => {
    if (!command) return
    const cmd: VoiceCommand | null = typeof command === 'string'
      ? (() => {
          try {
            return JSON.parse(command) as VoiceCommand
          } catch (err: any) {
            log.error('parse pending command error: ' + (err?.message ?? String(err)))
            return null
          }
        })()
      : command
    if (cmd) void handleVoiceCommand(cmd)
  }).catch((err: any) => {
    log.error('consumePendingCommand error: ' + (err?.message ?? String(err)))
  })

  // 向车机语音助手重新注册本应用
  try {
    nativeVoice.reregisterVoice()
  } catch (err: any) {
    log.error('reregisterVoice error: ' + (err?.message ?? String(err)))
  }

  // 语音提示开关（默认开启在原生层，这里同步一次用户设置）
  if (settingState.setting['voice.isShowTip'] === false) {
    nativeVoice.setTipEnabled(false)
  }

  reportState()
}

/** 手动向车机语音助手重新注册（诊断用）。 */
export const reregisterVoice = () => {
  if (!nativeVoice) return
  try {
    nativeVoice.reregisterVoice()
  } catch (err: any) {
    log.error('reregisterVoice error: ' + (err?.message ?? String(err)))
  }
}

/** 读取原生侧的语音链路诊断信息（注册时间 / 最近收到的广播 / 滚动日志）。 */
export const openAccessibilitySettings = () => {
  nativeVoice?.openAccessibilitySettings?.()
}

export const isAccessibilityEnabled = async(): Promise<boolean> => {
  if (!nativeVoice?.isAccessibilityEnabled) return false
  try {
    return await nativeVoice.isAccessibilityEnabled()
  } catch (err: any) {
    log.error('isAccessibilityEnabled error: ' + (err?.message ?? String(err)))
    return false
  }
}

export const getVoiceDiagnostics = async(): Promise<VoiceDiagnostics | null> => {  if (!nativeVoice?.getDiagnostics) return null
  try {
    return await nativeVoice.getDiagnostics()
  } catch (err: any) {
    log.error('getDiagnostics error: ' + (err?.message ?? String(err)))
    return null
  }
}

/** 往自己发一条 MEDIA_BUTTON，验证「车机广播 -> 接收器 -> JS」链路是否通。 */
export const testVoiceCommand = () => {
  if (!nativeVoice?.testCommand) return
  try {
    nativeVoice.testCommand()
  } catch (err: any) {
    log.error('testCommand error: ' + (err?.message ?? String(err)))
  }
}

export const setVoiceTipEnabled = (enabled: boolean) => {
  if (!nativeVoice) return
  try {
    nativeVoice.setTipEnabled(enabled)
  } catch (err: any) {
    log.error('reportVoiceTipEnabled error: ' + (err?.message ?? String(err)))
  }
}

export const disposeVoice = () => {
  subscriptions.forEach(s => { s.remove() })
  subscriptions.length = 0
  global.state_event.off('playStateChanged', reportState)
  global.state_event.off('playMusicInfoChanged', reportState)
  global.app_event.off('myListMusicUpdate', handleListUpdate)
  inited = false
}
