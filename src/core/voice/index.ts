import { DeviceEventEmitter, NativeModules, type EmitterSubscription } from 'react-native'
import { LIST_IDS } from '@/config/constant'
import { play, pause, playNext, playPrev, playList, togglePlay } from '@/core/player/player'
import { setTempList } from '@/core/list'
import { search } from '@/core/search/music'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import listState from '@/store/list/state'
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
}

const nativeVoice: VoiceNativeModule | undefined = NativeModules.VoiceModule

export const isVoiceSupported = nativeVoice != null

let inited = false
let lastCommandKey = ''
let lastCommandTime = 0
const subscriptions: EmitterSubscription[] = []

const t = (key: string, params?: Record<string, string | number>) =>
  (global.i18n.t as unknown as (k: string, p?: any) => string)(key, params)

const handleSearchPlay = async(keyword?: string | null, artist?: string | null) => {
  const text = [keyword, artist].filter(v => !!v && v.trim().length > 0).join(' ').trim()
  if (!text) return
  const source = settingState.setting['search.temp_source'] ?? 'kw'
  log.info(`voice search play: ${text} (${source})`)
  const result = await search(text, 1, source)
  if (!result.length) {
    toast(t('voice_search_empty_tip', { name: text }), 'long')
    return
  }
  await setTempList(`voice_${Date.now()}`, result)
  await playList(LIST_IDS.TEMP, 0)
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
        // 应用已经在前台，无需处理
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
  inited = false
}
