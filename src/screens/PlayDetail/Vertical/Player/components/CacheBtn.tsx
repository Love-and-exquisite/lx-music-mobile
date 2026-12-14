import { useState } from 'react'
import { TouchableOpacity, View } from 'react-native'

import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { cacheSongToLocal, isCacheSupported } from '@/core/bydsync/cache'
import { rescanLocalMusic } from '@/core/local'

/**
 * 播放器封面下方的「缓存到本地」按钮。
 * 只在播放服务器曲库的歌曲（id 以 byd_ 开头）且已设置本地曲库目录时显示。
 */
export default () => {
  const musicInfo = usePlayerMusicInfo()
  const theme = useTheme()
  const t = useI18n()
  const [caching, setCaching] = useState(false)

  if (!musicInfo.id.startsWith('byd_') || !isCacheSupported()) return null

  const handleCache = async() => {
    if (caching) return
    setCaching(true)
    toast(t('player_cache_loading'), 'short')
    try {
      const fileName = await cacheSongToLocal(musicInfo)
      toast(t('player_cache_success', { name: fileName }), 'long')
      // 缓存完静默重扫，让新文件出现在本地曲库
      void rescanLocalMusic(true)
    } catch (err: any) {
      const code = String(err?.message ?? err)
      const tip = code == 'NO_FOLDER'
        ? t('player_cache_no_folder')
        : code == 'NO_NATIVE'
          ? t('player_cache_unsupported')
          : t('player_cache_failed', { code })
      toast(tip, 'long')
    } finally {
      setCaching(false)
    }
  }

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={{ ...styles.btn, backgroundColor: theme['c-primary-alpha-200'] }}
        activeOpacity={0.6}
        onPress={() => { void handleCache() }}
      >
        <Icon name="download-2" size={14} color={theme['c-primary']} />
        <Text size={13} color={theme['c-primary']} style={styles.text}>
          {caching ? t('player_cache_doing') : t('player_cache_to_local')}
        </Text>
      </TouchableOpacity>
    </View>
  )
}

const styles = createStyle({
  container: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 15,
    marginTop: 2,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  text: {
    marginLeft: 4,
  },
})
