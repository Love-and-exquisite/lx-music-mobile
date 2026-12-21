import { NativeModules, PermissionsAndroid, Platform } from 'react-native'
import { log } from '@/utils/log'

/**
 * 应用内语音输入：把说的话变成文字，填进搜索框 / 当作歌名搜索。
 *
 * 原生实现见 android/.../voice/SpeechModule.java，三条通道：
 * 1. system    —— 系统 SpeechRecognizer，应用自己录音（需要录音权限），能拿到实时结果；
 * 2. dialog    —— 系统「语音输入」对话框，由系统界面录音，应用不需要录音权限；
 * 3. assistant —— 拉起车机语音助手（小迪），截获它发给本应用的搜索广播里的歌名，
 *                 需要本应用是车机「默认音乐」，但兼容性最好。
 */

export type SpeechSource = 'system' | 'dialog' | 'assistant'

export interface SpeechResult {
  text: string
  artist?: string
  source: SpeechSource
}

export type SpeechErrorCode =
  | 'unsupported'
  | 'permission'
  | 'no_match'
  | 'timeout'
  | 'cancelled'
  | 'busy'
  | 'failed'

export class SpeechError extends Error {
  code: SpeechErrorCode
  constructor(code: SpeechErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'SpeechError'
    this.code = code
  }
}

interface SpeechNativeModule {
  isRecognitionAvailable: () => Promise<boolean>
  isDialogAvailable: () => Promise<boolean>
  isAssistantAvailable: () => Promise<boolean>
  startListening: (lang: string, timeoutMs: number) => Promise<{ text: string, source?: SpeechSource }>
  stopListening: () => void
  cancelListening: () => void
  startDialogRecognizer: (lang: string, timeoutMs: number) => Promise<{ text: string, source?: SpeechSource }>
  listenViaAssistant: (timeoutMs: number) => Promise<{ text: string, artist?: string, source?: SpeechSource }>
  stopCapture: () => void
  openAssistant: () => Promise<boolean>
}

const nativeSpeech: SpeechNativeModule | undefined = NativeModules.SpeechModule

export const isSpeechSupported = nativeSpeech != null

export interface VoiceInputOptions {
  /** 识别语言，默认 zh-CN */
  lang?: string
  /** 单通道超时（毫秒） */
  timeoutMs?: number
  /** 优先走「拉起车机助手」通道（车机默认音乐场景更稳） */
  preferAssistant?: boolean
}

const DEFAULT_TIMEOUT = 15000

/** 把原生 reject 的错误码映射成前端可读的错误码。 */
const mapNativeError = (err: any): SpeechError => {
  const code: string = err?.code ?? ''
  const message: string = String(err?.message ?? '')
  switch (code) {
    case 'E_UNAVAILABLE':
    case 'E_NO_ACTIVITY':
      return new SpeechError('unsupported', message)
    case 'E_CANCELLED':
      return new SpeechError('cancelled', message)
    case 'E_TIMEOUT':
      return new SpeechError('timeout', message)
    case 'E_NO_MATCH':
      return new SpeechError('no_match', message)
    case 'E_BUSY':
      return new SpeechError('busy', message)
    case 'E_RECOGNIZER':
      if (message === 'no_match') return new SpeechError('no_match', message)
      if (message === 'speech_timeout') return new SpeechError('no_match', message)
      if (message === 'insufficient_permissions') return new SpeechError('permission', message)
      if (message === 'busy') return new SpeechError('busy', message)
      return new SpeechError('failed', message)
    default:
      return new SpeechError('failed', message || code)
  }
}

/** 申请录音权限（仅 system 通道需要）。 */
export const requestSpeechPermission = async(): Promise<boolean> => {
  if (Platform.OS !== 'android') return false
  try {
    const granted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)
    if (granted) return true
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
      title: '需要麦克风权限',
      message: '语音输入需要录音权限，只用于把您说的话转成文字。',
      buttonPositive: '允许',
      buttonNegative: '取消',
    })
    return result === PermissionsAndroid.RESULTS.GRANTED
  } catch (err: any) {
    log.warn('requestSpeechPermission failed: ' + (err?.message ?? String(err)))
    return false
  }
}

/**
 * 开始一次语音输入，成功后返回识别到的文字。
 * 通道按可靠性逐个尝试，只有「用户级」错误（没听清/取消）才直接失败。
 */
export const startVoiceInput = async(options: VoiceInputOptions = {}): Promise<SpeechResult> => {
  if (!nativeSpeech) throw new SpeechError('unsupported', 'SpeechModule missing')
  const lang = options.lang ?? 'zh-CN'
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT
  const order: SpeechSource[] = options.preferAssistant
    ? ['assistant', 'dialog', 'system']
    : ['system', 'dialog', 'assistant']

  let lastError: SpeechError | null = null

  for (const channel of order) {
    try {
      if (channel === 'system') {
        if (!await nativeSpeech.isRecognitionAvailable()) continue
        if (!await requestSpeechPermission()) {
          lastError = new SpeechError('permission')
          continue
        }
        const result = await nativeSpeech.startListening(lang, timeoutMs)
        const text = (result?.text ?? '').trim()
        if (!text) throw new SpeechError('no_match')
        log.info('voice input(system): ' + text)
        return { text, source: 'system' }
      }
      if (channel === 'dialog') {
        if (!await nativeSpeech.isDialogAvailable()) continue
        const result = await nativeSpeech.startDialogRecognizer(lang, timeoutMs)
        const text = (result?.text ?? '').trim()
        if (!text) throw new SpeechError('no_match')
        log.info('voice input(dialog): ' + text)
        return { text, source: 'dialog' }
      }
      if (!await nativeSpeech.isAssistantAvailable()) continue
      const result = await nativeSpeech.listenViaAssistant(timeoutMs)
      const text = (result?.text ?? '').trim()
      if (!text) throw new SpeechError('no_match')
      log.info('voice input(assistant): ' + text)
      return { text, artist: result?.artist, source: 'assistant' }
    } catch (err: any) {
      const mapped = err instanceof SpeechError ? err : mapNativeError(err)
      lastError = mapped
      // 用户没说话 / 主动取消 / 没听清，就别再换通道折腾了
      if (mapped.code === 'no_match' || mapped.code === 'cancelled' || mapped.code === 'permission') throw mapped
      log.warn(`voice input(${channel}) failed: ${mapped.code} ${mapped.message}`)
    }
  }

  throw lastError ?? new SpeechError('unsupported')
}

/** 中止当前识别（按钮再次点击时调用）。 */
export const stopVoiceInput = () => {
  if (!nativeSpeech) return
  try {
    nativeSpeech.cancelListening()
  } catch {}
  try {
    nativeSpeech.stopCapture()
  } catch {}
}

/** 只拉起车机语音助手，不等待结果。 */
export const openVoiceAssistant = async(): Promise<boolean> => {
  if (!nativeSpeech) return false
  try {
    return await nativeSpeech.openAssistant()
  } catch (err: any) {
    log.warn('openVoiceAssistant failed: ' + (err?.message ?? String(err)))
    return false
  }
}
