import { memo } from 'react'
import { View } from 'react-native'

import Section from '../../components/Section'
import Button from '../../components/Button'
import CheckBoxItem from '../../components/CheckBoxItem'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { rescanLocalMusic, selectLocalMusicFolder } from '@/core/local'
import { isVoiceSupported, setVoiceTipEnabled } from '@/core/voice'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const folder = useSettingValue('localMusic.folder')
  const isAutoScan = useSettingValue('localMusic.isAutoScan')
  const isShowVoiceTip = useSettingValue('voice.isShowTip')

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
      {
        isVoiceSupported
          ? (
              <Section title={t('setting_voice')}>
                <CheckBoxItem check={isShowVoiceTip} onChange={setShowVoiceTip} label={t('setting_voice_show_tip')} />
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
})
