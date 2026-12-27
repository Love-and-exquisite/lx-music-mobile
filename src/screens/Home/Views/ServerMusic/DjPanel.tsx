import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { FlatList, Image, Keyboard, TouchableOpacity, View } from 'react-native'

import {
  buildCoverUrl,
  createDjQueue,
  getDjInfo,
  logError,
  type BydSyncDjInfo,
  type BydSyncDjResult,
  type BydSyncDjMood,
  type BydSyncTrack,
} from '@/core/bydsync'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Input from '@/components/common/Input'
import Loading from '@/components/common/Loading'
import Button from '@/components/common/Button'
import { useHmiLayout } from '@/utils/hmi'
import { getContrastTextColor } from '@/utils/color'

const MAX_TEXT = 120

const formatDuration = (duration?: number) => {
  if (typeof duration != 'number' || !isFinite(duration)) return ''
  const total = Math.round(duration)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export interface DjPanelProps {
  onPlay: (list: BydSyncTrack[], index: number) => void
}

/** 服务端 AI 点歌：按情绪或一句话生成播放列表并直接播放 */
export default memo(({ onPlay }: DjPanelProps) => {
  const theme = useTheme()
  const t = useI18n()
  const hmi = useHmiLayout()
  const primaryTextColor = getContrastTextColor(theme['c-primary'])
  const touchMin = hmi.minTouch
  const [info, setInfo] = useState<BydSyncDjInfo | null>(null)
  const [loadingInfo, setLoadingInfo] = useState(true)
  const [infoError, setInfoError] = useState('')
  const [mode, setMode] = useState<'emotion' | 'chat'>('emotion')
  const [moodKey, setMoodKey] = useState('')
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [resultError, setResultError] = useState('')
  const [result, setResult] = useState<BydSyncDjResult | null>(null)
  const [infoReload, setInfoReload] = useState(0)

  const loadInfo = useCallback(async() => {
    setLoadingInfo(true)
    setInfoError('')
    try {
      const data = await getDjInfo()
      setInfo(data)
      setMoodKey(prev => data.moods.some(mood => mood.key == prev) ? prev : '')
    } catch (err: any) {
      logError(err)
      setInfoError(err?.message ? String(err.message) : '')
    } finally {
      setLoadingInfo(false)
    }
  }, [])

  useEffect(() => {
    void loadInfo()
  }, [loadInfo, infoReload])

  const selectedMood = useMemo<BydSyncDjMood | undefined>(
    () => info?.moods.find(mood => mood.key == moodKey),
    [info, moodKey],
  )

  const handleSubmit = useCallback(async() => {
    if (submitting) return
    const value = mode == 'emotion' ? (selectedMood?.name ?? '') : text.trim()
    if (!value) {
      toast(t('server_music_dj_empty_text'), 'long')
      return
    }
    if (mode == 'chat') Keyboard.dismiss()
    setSubmitting(true)
    setResultError('')
    try {
      const res = await createDjQueue(value, mode)
      setResult(res)
      if (res.items.length) onPlay(res.items, 0)
      else toast(t('server_music_empty'), 'long')
    } catch (err: any) {
      logError(err)
      const message = err?.message ? String(err.message) : String(err)
      setResultError(message)
      toast(`${t('server_music_dj_failed')}\n${message}`, 'long')
    } finally {
      setSubmitting(false)
    }
  }, [mode, onPlay, selectedMood, submitting, t, text])

  const renderSong = useCallback(({ item, index }: { item: BydSyncTrack, index: number }) => {
    const list = result?.items ?? []
    const cover = buildCoverUrl(item.cover)
    const coverSize = hmi.isWide ? 44 : 36
    return (
      <TouchableOpacity
        style={{ ...styles.songItem, minHeight: touchMin }}
        onPress={() => { onPlay(list, index) }}
      >
        <Text size={13} color={theme['c-350']} style={styles.songIndex}>{index + 1}</Text>
        {cover
          ? <Image source={{ uri: cover }} style={{ ...styles.songCover, width: coverSize, height: coverSize }} />
          : <View style={{ ...styles.songCover, width: coverSize, height: coverSize, backgroundColor: theme['c-primary-alpha-200'] }} />}
        <View style={styles.songContent}>
          <Text size={hmi.isWide ? 16 : 15} color={theme['c-font']} numberOfLines={1}>{item.title}</Text>
          <Text size={12} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{item.artist ?? ''}</Text>
        </View>
        <Text size={12} color={theme['c-350']}>{formatDuration(item.duration)}</Text>
      </TouchableOpacity>
    )
  }, [hmi.isWide, onPlay, result, t, theme, touchMin])

  if (loadingInfo && !info) return <Loading style={styles.loading} />

  if (infoError && !info) {
    return (
      <View style={styles.stateBox}>
        <Text size={14} color={theme['c-font-label']} style={styles.stateText}>{t('server_music_dj_load_failed')}</Text>
        {infoError ? <Text size={12} color={theme['c-350']} style={styles.stateText}>{infoError}</Text> : null}
        <Button style={{ ...styles.retryBtn, backgroundColor: theme['c-primary'] }} onPress={() => { setInfoReload(v => v + 1) }}>
          <Text size={15} color={primaryTextColor}>{t('server_music_retry')}</Text>
        </Button>
      </View>
    )
  }

  const header = (
    <View style={styles.form}>
      {info
        ? (
          <View style={{ ...styles.infoCard, backgroundColor: theme['c-primary-input-background'], borderColor: theme['c-border-background'] }}>
            <View style={styles.infoText}>
              <Text size={hmi.isWide ? 15 : 14} color={theme['c-font']} numberOfLines={1}>
                {t('server_music_song_count', { count: info.total })}
              </Text>
              <Text size={12} color={theme['c-font-label']} numberOfLines={1} style={styles.infoTip}>
                {info.ai ? t('server_music_dj_ai_on') : t('server_music_dj_ai_off')}
              </Text>
            </View>
            <View style={{ ...styles.badge, backgroundColor: info.ai ? theme['c-primary'] : theme['c-primary-input-background'], borderColor: info.ai ? theme['c-primary'] : theme['c-border-background'] }}>
              <Text size={12} color={info.ai ? primaryTextColor : theme['c-font-label']} numberOfLines={1}>
                AI
              </Text>
            </View>
          </View>
        )
        : null}

      <View style={{ ...styles.modeRow, backgroundColor: theme['c-primary-input-background'], borderColor: theme['c-border-background'] }}>
        {(['emotion', 'chat'] as const).map((item, index) => {
          const active = mode == item
          return (
            <TouchableOpacity
              key={item}
              style={{
                ...styles.modeBtn,
                minHeight: hmi.isWide ? 48 : 44,
                marginRight: index == 0 ? 6 : 0,
                backgroundColor: active ? theme['c-primary'] : 'transparent',
              }}
              onPress={() => { setMode(item) }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text size={hmi.isWide ? 15 : 14} color={active ? primaryTextColor : theme['c-font']}>
                {t(item == 'emotion' ? 'server_music_dj_mode_emotion' : 'server_music_dj_mode_chat')}
              </Text>
            </TouchableOpacity>
          )
        })}
      </View>

      {mode == 'emotion'
        ? (
          <View style={styles.moods}>
            {(info?.moods ?? []).map(mood => {
              const active = mood.key == moodKey
              return (
                <TouchableOpacity
                  key={mood.key}
                  style={{
                    ...styles.moodChip,
                    flexBasis: hmi.isWide ? '22%' : '30%',
                    minHeight: hmi.isWide ? 52 : 46,
                    backgroundColor: active ? theme['c-primary'] : theme['c-primary-input-background'],
                    borderColor: active ? theme['c-primary'] : theme['c-border-background'],
                  }}
                  onPress={() => { setMoodKey(active ? '' : mood.key) }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text size={hmi.isWide ? 15 : 14} color={active ? primaryTextColor : theme['c-font']} numberOfLines={1}>
                    {mood.name}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>
        )
        : (
          <View style={{ ...styles.inputBox, backgroundColor: theme['c-primary-input-background'], borderColor: theme['c-border-background'] }}>
            <Input
              value={text}
              onChangeText={setText}
              size={hmi.isWide ? 16 : 15}
              placeholder={t('server_music_dj_placeholder_chat')}
              placeholderTextColor={theme['c-font-label']}
              maxLength={MAX_TEXT}
              clearBtn={!!text}
              clearBtnColor={theme['c-font-label']}
              selectionColor={theme['c-primary']}
              returnKeyType="send"
              onSubmitEditing={() => { void handleSubmit() }}
              style={{ height: hmi.isWide ? 50 : 46, paddingHorizontal: 10, color: theme['c-font'], textAlignVertical: 'center' }}
            />
          </View>
        )}

      <Button
        style={{
          ...styles.submitBtn,
          minHeight: touchMin,
          backgroundColor: submitting ? theme['c-primary-input-background'] : theme['c-primary'],
        }}
        onPress={() => { void handleSubmit() }}
        accessibilityRole="button"
        accessibilityState={{ busy: submitting }}
      >
        <Text size={hmi.isWide ? 17 : 16} color={submitting ? theme['c-font-label'] : primaryTextColor}>
          {submitting ? t('server_music_dj_submitting') : t('server_music_dj_submit')}
        </Text>
      </Button>

      {resultError
        ? <Text size={12} color={theme['c-350']} style={styles.errorText}>{resultError}</Text>
        : null}

      {result && result.items.length
        ? (
          <View style={{ ...styles.resultHead, borderTopColor: theme['c-border-background'] }}>
            <View style={styles.resultTitleRow}>
              <View style={styles.resultTitleBox}>
                <Text size={hmi.isWide ? 18 : 16} color={theme['c-font']} numberOfLines={1}>{result.title || t('server_music_dj_result_title')}</Text>
                <Text size={12} color={theme['c-350']} numberOfLines={2} style={styles.reason}>{result.reason}</Text>
              </View>
              <View style={{ ...styles.badge, backgroundColor: result.source == 'ai' ? theme['c-primary'] : theme['c-primary-input-background'], borderColor: result.source == 'ai' ? theme['c-primary'] : theme['c-border-background'] }}>
                <Text size={12} color={result.source == 'ai' ? primaryTextColor : theme['c-font']} numberOfLines={1}>
                  {result.source == 'ai' ? t('server_music_dj_source_ai') : t('server_music_dj_source_rules')}
                </Text>
              </View>
            </View>
            <View style={styles.resultActions}>
              <Text size={12} color={theme['c-350']} style={styles.resultCount}>{t('server_music_song_count', { count: result.items.length })}</Text>
              <TouchableOpacity
                style={{ ...styles.playAllBtn, minHeight: hmi.isWide ? 48 : 42, backgroundColor: theme['c-primary'] }}
                onPress={() => { onPlay(result.items, 0) }}
              >
                <Icon name="play" rawSize={hmi.isWide ? 18 : 16} color={primaryTextColor} />
                <Text size={14} color={primaryTextColor} style={styles.playAllText}>{t('server_music_play_all')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )
        : null}
    </View>
  )

  return (
    <FlatList
      style={styles.list}
      data={result?.items ?? []}
      renderItem={renderSong}
      keyExtractor={(item, index) => `${item.id}_${index}`}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header}
      ListFooterComponent={result && !result.items.length
        ? <Text size={14} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>
        : null}
    />
  )
})

const styles = createStyle({
  list: { flex: 1 },
  loading: { marginTop: 40 },
  form: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 10 },
  infoCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, marginBottom: 12 },
  infoText: { flex: 1, marginRight: 8 },
  infoTip: { marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, borderWidth: 1, marginLeft: 8 },
  modeRow: { flexDirection: 'row', alignItems: 'center', padding: 4, borderRadius: 14, borderWidth: 1, marginBottom: 12 },
  modeBtn: { flex: 1, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  moods: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 4 },
  moodChip: { flexGrow: 1, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 12, borderWidth: 1, marginHorizontal: 4, marginBottom: 8, justifyContent: 'center', alignItems: 'center' },
  inputBox: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 6, marginBottom: 10 },
  submitBtn: { paddingHorizontal: 24, paddingVertical: 10, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  errorText: { marginTop: 8 },
  resultHead: { marginTop: 14, paddingTop: 12, borderTopWidth: 1 },
  resultTitleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  resultTitleBox: { flex: 1 },
  reason: { marginTop: 4, lineHeight: 18 },
  resultActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  resultCount: { flex: 1 },
  playAllBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, borderRadius: 20 },
  playAllText: { marginLeft: 4 },
  songItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  songIndex: { width: 28 },
  songCover: { borderRadius: 6 },
  songContent: { flex: 1, justifyContent: 'center', marginLeft: 12 },
  itemDesc: { marginTop: 2 },
  empty: { textAlign: 'center', marginTop: 32 },
  stateBox: { paddingHorizontal: 24, paddingTop: 48, alignItems: 'center' },
  stateText: { textAlign: 'center', lineHeight: 20, marginBottom: 12 },
  retryBtn: { paddingHorizontal: 26, paddingVertical: 12, borderRadius: 24 },
})
