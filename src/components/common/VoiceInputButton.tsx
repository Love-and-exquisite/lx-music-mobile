import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n, type Message } from '@/lang'
import { toast } from '@/utils/tools'
import { log } from '@/utils/log'
import { SpeechError, startVoiceInput, stopVoiceInput, type SpeechErrorCode } from '@/core/speech'

interface VoiceInputButtonProps {
  /** 识别成功后的文字 */
  onResult: (text: string, source: 'system' | 'dialog' | 'assistant') => void
  /** 优先拉起车机语音助手（默认 true，车机上更稳） */
  preferAssistant?: boolean
  style?: StyleProp<ViewStyle>
}

const errorTipKey: Record<SpeechErrorCode, keyof Message> = {
  unsupported: 'voice_input_unsupported',
  permission: 'voice_input_permission_denied',
  no_match: 'voice_input_no_match',
  timeout: 'voice_input_timeout',
  cancelled: 'voice_input_hint',
  busy: 'voice_input_failed',
  failed: 'voice_input_failed',
}

export default ({ onResult, preferAssistant = true, style }: VoiceInputButtonProps) => {
  const t = useI18n()
  const theme = useTheme()
  const [listening, setListening] = useState(false)
  const listeningRef = useRef(false)
  const anim = useRef(new Animated.Value(1)).current
  const loopRef = useRef<Animated.CompositeAnimation | null>(null)

  useEffect(() => {
    if (!listening) return
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(anim, { toValue: 0.35, duration: 500, useNativeDriver: true }),
      Animated.timing(anim, { toValue: 1, duration: 500, useNativeDriver: true }),
    ]))
    loopRef.current = loop
    loop.start()
    return () => {
      loop.stop()
      loopRef.current = null
      anim.setValue(1)
    }
  }, [listening, anim])

  useEffect(() => () => {
    if (listeningRef.current) stopVoiceInput()
  }, [])

  const handlePress = useCallback(async() => {
    if (listeningRef.current) {
      listeningRef.current = false
      setListening(false)
      stopVoiceInput()
      return
    }

    listeningRef.current = true
    setListening(true)
    try {
      const result = await startVoiceInput({ preferAssistant })
      if (!listeningRef.current) return
      listeningRef.current = false
      setListening(false)
      if (result.source === 'assistant') toast(t('voice_input_hint'), 'short')
      onResult(result.text, result.source)
    } catch (err: any) {
      listeningRef.current = false
      setListening(false)
      const code: SpeechErrorCode = err instanceof SpeechError ? err.code : 'failed'
      log.warn(`voice input failed: ${code} ${err?.message ?? String(err)}`)
      if (code === 'cancelled') return
      toast(t(errorTipKey[code] ?? 'voice_input_failed'), 'long')
    }
  }, [onResult, preferAssistant, t])

  const activeColor = listening ? theme['c-primary-font'] : theme['c-font-label']

  return (
    <TouchableOpacity
      style={style}
      activeOpacity={0.6}
      onPress={handlePress}
      accessibilityLabel={t('voice_input_btn')}
    >
      <Animated.View style={{ opacity: anim, paddingHorizontal: 8, paddingVertical: 6 }}>
        <Text size={13} color={activeColor} numberOfLines={1}>
          {listening ? t('voice_input_listening') : t('voice_input_btn')}
        </Text>
      </Animated.View>
    </TouchableOpacity>
  )
}
