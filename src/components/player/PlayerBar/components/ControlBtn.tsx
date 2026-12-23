import { TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { useIsPlay } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { playNext, playPrev, togglePlay } from '@/core/player/player'
import { createStyle } from '@/utils/tools'
import { useHmiLayout } from '@/utils/hmi'

const handlePlayPrev = () => {
  void playPrev()
}
const handlePlayNext = () => {
  void playNext()
}

const PlayPrevBtn = () => {
  const theme = useTheme()
  const hmi = useHmiLayout()
  const size = hmi.isWide ? 60 : 48

  return (
    <TouchableOpacity
      style={[styles.cotrolBtn, { width: size, height: size }]}
      activeOpacity={0.5}
      onPress={handlePlayPrev}
      accessibilityRole="button"
      accessibilityLabel={global.i18n.t('play_prev')}
    >
      <Icon name='prevMusic' color={theme['c-button-font']} rawSize={hmi.isWide ? 28 : 24} />
    </TouchableOpacity>
  )
}

const PlayNextBtn = () => {
  const theme = useTheme()
  const hmi = useHmiLayout()
  const size = hmi.isWide ? 60 : 48

  return (
    <TouchableOpacity
      style={[styles.cotrolBtn, { width: size, height: size }]}
      activeOpacity={0.5}
      onPress={handlePlayNext}
      accessibilityRole="button"
      accessibilityLabel={global.i18n.t('play_next')}
    >
      <Icon name='nextMusic' color={theme['c-button-font']} rawSize={hmi.isWide ? 28 : 24} />
    </TouchableOpacity>
  )
}

const TogglePlayBtn = () => {
  const isPlay = useIsPlay()
  const theme = useTheme()
  const hmi = useHmiLayout()
  const size = hmi.isWide ? 60 : 48

  return (
    <TouchableOpacity
      style={[styles.cotrolBtn, { width: size, height: size }]}
      activeOpacity={0.5}
      onPress={togglePlay}
      accessibilityRole="button"
      accessibilityLabel={global.i18n.t(isPlay ? 'pause' : 'play')}
    >
      <Icon name={isPlay ? 'pause' : 'play'} color={theme['c-button-font']} rawSize={hmi.isWide ? 28 : 24} />
    </TouchableOpacity>
  )
}

export default () => {
  const hmi = useHmiLayout()
  return (
    <>
      {/* <TouchableOpacity activeOpacity={0.5} onPress={toggleNextPlayMode}>
        <Text style={{ ...styles.cotrolBtn }}>
          <Icon name={playModeIcon} style={{ color: theme.secondary10 }} size={18} />
        </Text>
      </TouchableOpacity>
    */}
      {/* {btnPrev} */}
      { hmi.isWide ? <PlayPrevBtn /> : null }
      <TogglePlayBtn />
      <PlayNextBtn />
    </>
  )
}


const styles = createStyle({
  cotrolBtn: {
    width: 48,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',

    // backgroundColor: '#ccc',
    shadowOpacity: 1,
    textShadowRadius: 1,
  },
})
