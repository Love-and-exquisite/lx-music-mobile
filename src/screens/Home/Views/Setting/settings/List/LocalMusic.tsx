import { memo, useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'

import Section from '../../components/Section'
import Button from '../../components/Button'
import CheckBoxItem from '../../components/CheckBoxItem'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { rescanLocalMusic, selectLocalMusicFolder } from '@/core/local'
import { useLocalScanMetrics } from '@/core/local/metrics'
import {
  getVoiceDiagnostics,
  isAccessibilityEnabled,
  isVoiceSupported,
  openAccessibilitySettings,
  reregisterVoice,
  setVoiceTipEnabled,
  testVoiceCommand,
  type VoiceDiagnostics,
} from '@/core/voice'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const folder = useSettingValue('localMusic.folder')
  const isAutoScan = useSettingValue('localMusic.isAutoScan')
  const isShowVoiceTip = useSettingValue('voice.isShowTip')
  const [diag, setDiag] = useState<VoiceDiagnostics | null>(null)
  const [a11yOn, setA11yOn] = useState(false)
  const scanMetrics = useLocalScanMetrics()

  const refreshDiag = useCallback(async() => {
    if (!isVoiceSupported) return
    setDiag(await getVoiceDiagnostics())
  }, [])

  useEffect(() => {
    void refreshDiag()
  }, [refreshDiag])

  useEffect(() => {
    if (!isVoiceSupported) return
    void isAccessibilityEnabled().then(setA11yOn)
  }, [])

  const handleSelectFolder = () => {
    requestAnimationFrame(() => {
      void selectLocalMusicFolder()
    })
  }
  const handleRescan = () => {
    requestAnimationFrame(() => {
      void rescanLocalMusic()
    })
  }
  const setAutoScan = (value: boolean) => {
    updateSetting({ 'localMusic.isAutoScan': value })
  }
  const setShowVoiceTip = (value: boolean) => {
    updateSetting({ 'voice.isShowTip': value })
    setVoiceTipEnabled(value)
  }
  const handleReregister = () => {
    reregisterVoice()
    setTimeout(() => { void refreshDiag() }, 300)
  }
  const handleTestCommand = () => {
    testVoiceCommand()
    setTimeout(() => { void refreshDiag() }, 500)
  }
  const handleRefreshDiag = () => {
    void refreshDiag()
  }

  const handleA11y = () => {
    openAccessibilitySettings()
    setTimeout(() => { void isAccessibilityEnabled().then(setA11yOn) }, 800)
  }

  const registerText = diag?.lastRegister ? diag.lastRegister : t('setting_voice_diag_none')
  const actionText = diag?.lastAction
    ? `${diag.lastAction}${diag.lastActionAt ? `  ${diag.lastActionAt}` : ''}`
    : t('setting_voice_diag_none')

  return (
    <>
      <Section title={t('setting_local_music')}>
        <View style={styles.folderRow}>
          <Text size={13} color={theme['c-500']} numberOfLines={2} style={styles.folderText}>
            {folder || t('setting_local_music_no_folder')}
          </Text>
        </View>
        <View style={styles.buttonRow}>
          <Button onPress={handleSelectFolder}>{t('setting_local_music_select_folder')}</Button>
          <Button onPress={handleRescan} disabled={!folder}>{t('setting_local_music_rescan')}</Button>
        </View>
        <CheckBoxItem check={isAutoScan} onChange={setAutoScan} label={t('setting_local_music_auto_scan')} />
        <View style={styles.tipRow}>
          <Text size={11} color={theme['c-350']}>{t('setting_local_music_group_tip')}</Text>
        </View>
      </Section>
      <Section title={t('setting_local_music_perf')}>
        <Text size={11} color={theme['c-350']}>
          {scanMetrics.total
            ? `${t('setting_local_music_perf_last')}: ${scanMetrics.total} ${t('setting_local_music_perf_unit')} · ${t('setting_local_music_perf_cached')} ${scanMetrics.cachedCount} · ${t('setting_local_music_perf_read')} ${scanMetrics.readCount} · ${t('setting_local_music_perf_failed')} ${scanMetrics.failed}`
            : t('setting_local_music_perf_none')}
        </Text>
        {scanMetrics.total
          ? (
              <Text size={11} color={theme['c-350']} style={styles.diagLine}>
                {`${t('setting_local_music_perf_time')}: ${t('setting_local_music_perf_scan')} ${(scanMetrics.scanMs / 1000).toFixed(1)}s · ${t('setting_local_music_perf_readtime')} ${(scanMetrics.readMs / 1000).toFixed(1)}s`}
              </Text>
            )
          : null}
      </Section>
      {
        isVoiceSupported
          ? (
              <Section title={t('setting_voice')}>
                <CheckBoxItem check={isShowVoiceTip} onChange={setShowVoiceTip} label={t('setting_voice_show_tip')} />
                <View style={styles.buttonRow}>
                  <Button onPress={handleA11y}>{t('setting_voice_a11y_open')}</Button>
                  <Button onPress={handleReregister}>{t('setting_voice_diag_register_btn')}</Button>
                  <Button onPress={handleRefreshDiag}>{t('setting_voice_diag_refresh')}</Button>
                  <Button onPress={handleTestCommand}>{t('setting_voice_diag_test')}</Button>
                </View>
                <View style={styles.diagRow}>
                  <Text size={12} color={theme['c-font-label']}>
                    {t('setting_voice_diag_register')}: {registerText}
                  </Text>
                  <Text size={12} color={theme['c-font-label']} style={styles.diagLine}>
                    {t('setting_voice_diag_action')}: {actionText}
                  </Text>
                  {
                    diag?.lastError
                      ? (
                          <Text size={11} color={theme['c-450']} numberOfLines={6} style={styles.diagLine}>
                            {t('setting_voice_diag_last_error')}: {diag.lastError.slice(0, 400)}
                          </Text>
                        )
                      : null
                  }
                  {
                    diag?.lastExtras
                      ? (
                          <Text size={11} color={theme['c-350']} numberOfLines={3} style={styles.diagLine}>
                            {diag.lastExtras}
                          </Text>
                        )
                      : null
                  }
                  {
                    diag?.targets
                      ? (
                          <Text size={10} color={theme['c-350']} numberOfLines={8} style={styles.diagLine}>
                            {t('setting_voice_diag_targets')}: {diag.targets}
                          </Text>
                        )
                      : null
                  }
                  {
                    diag?.aidl
                      ? (
                          <Text size={10} color={theme['c-350']} numberOfLines={2} style={styles.diagLine}>
                            {t('setting_voice_diag_aidl')}: {diag.aidl}
                          </Text>
                        )
                      : null
                  }
                  {
                    diag?.probes
                      ? (
                          <Text size={10} color={theme['c-350']} numberOfLines={40} style={styles.diagLine}>
                            {t('setting_voice_diag_probes')}: {diag.probes}
                          </Text>
                        )
                      : null
                  }
                  <Text size={11} color={theme['c-350']} style={styles.diagLine}>
                    {t('setting_voice_a11y_state')}: {a11yOn ? t('setting_voice_a11y_on') : t('setting_voice_a11y_off')}
                  </Text>
                  <Text size={10} color={theme['c-350']} style={styles.diagLine}>
                    {t('setting_voice_a11y_tip')}
                  </Text>
                  <Text size={11} color={theme['c-350']} style={styles.diagLine}>
                    {t('setting_voice_diag_hint')}
                  </Text>
                  {
                    diag?.log
                      ? (
                          <Text size={10} color={theme['c-350']} numberOfLines={18} style={styles.diagLine}>
                            {`${t('setting_voice_diag_log')}\n${diag.log.split('\n').slice(-12).reverse().join('\n')}`}
                          </Text>
                        )
                      : null
                  }
                </View>
              </Section>
            )
          : null
      }
    </>
  )
})

const styles = createStyle({
  folderRow: {
    paddingLeft: 25,
    paddingRight: 25,
    paddingTop: 5,
    paddingBottom: 5,
  },
  folderText: {
    lineHeight: 18,
  },
  buttonRow: {
    flexDirection: 'row',
    paddingLeft: 25,
    paddingTop: 5,
    paddingBottom: 5,
  },
  tipRow: {
    paddingLeft: 25,
    paddingRight: 25,
    paddingBottom: 10,
  },
  diagRow: {
    paddingLeft: 25,
    paddingRight: 25,
    paddingBottom: 10,
  },
  diagLine: {
    marginTop: 4,
  },
})
