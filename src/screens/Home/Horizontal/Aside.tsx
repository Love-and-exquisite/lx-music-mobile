import { memo } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'
import { useNavActiveId, useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { confirmDialog, createStyle, exitApp as backHome } from '@/utils/tools'
import { NAV_MENUS } from '@/config/constant'
import type { InitState } from '@/store/common/state'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
// import commonState from '@/store/common/state'
import { exitApp, setNavActiveId } from '@/core/common'
import { BorderWidths } from '@/theme'
import { useSettingValue } from '@/store/setting/hook'

const NAV_WIDTH = 120

const styles = createStyle({
  container: {
    flexGrow: 0,
    // flex: 1,
    // alignItems: 'center',
    // justifyContent: 'center',
    // padding: 10,
    borderRightWidth: BorderWidths.normal,
    paddingBottom: 10,
    width: NAV_WIDTH,
  },
  header: {
    paddingTop: 12,
    paddingBottom: 12,
    paddingHorizontal: 4,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerText: {
    textAlign: 'center',
    marginLeft: 8,
    flexShrink: 0,
  },
  menus: {
    flex: 1,
  },
  list: {
    paddingTop: 6,
    paddingBottom: 15,
  },
  menuItem: {
    flexDirection: 'column',
    marginHorizontal: 8,
    marginVertical: 2,
    paddingTop: 8,
    paddingBottom: 8,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 58,
  },
  iconContent: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    marginTop: 3,
    textAlign: 'center',
  },
})

const Header = () => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  return (
    <View style={{ paddingTop: statusBarHeight }}>
      <View style={styles.header}>
        <Icon name="logo" color={theme['c-primary-dark-100-alpha-300']} size={24} rawSize={24} />
        <Text style={styles.headerText} size={15} color={theme['c-primary-dark-100-alpha-300']} numberOfLines={1}>LX Music</Text>
      </View>
    </View>
  )
}

type IdType = InitState['navActiveId'] | 'nav_exit' | 'back_home'

const MenuItem = ({ id, icon, onPress }: {
  id: IdType
  icon: string
  onPress: (id: IdType) => void
}) => {
  const t = useI18n()
  const activeId = useNavActiveId()
  const theme = useTheme()
  const active = activeId == id
  const bgColor = active ? theme['c-primary-background-hover'] : 'transparent'
  const color = active ? theme['c-primary-font'] : theme['c-font-label']

  return (
    <TouchableOpacity
      style={[styles.menuItem, { backgroundColor: bgColor }]}
      onPress={() => { if (!active) onPress(id) }}
      activeOpacity={0.6}
      accessibilityRole="button"
      accessibilityLabel={t(id)}
      accessibilityState={{ selected: active }}
    >
      <View style={styles.iconContent}>
        <Icon name={icon} size={24} rawSize={24} color={active ? theme['c-primary-font-active'] : color} />
      </View>
      <Text style={styles.text} size={12} color={color} numberOfLines={1}>{t(id)}</Text>
    </TouchableOpacity>
  )
}

export default memo(() => {
  const theme = useTheme()
  // console.log('render drawer nav')
  const showBackBtn = useSettingValue('common.showBackBtn')
  const showExitBtn = useSettingValue('common.showExitBtn')

  const handlePress = (id: IdType) => {
    switch (id) {
      case 'nav_exit':
        void confirmDialog({
          message: global.i18n.t('exit_app_tip'),
          confirmButtonText: global.i18n.t('list_remove_tip_button'),
        }).then(isExit => {
          if (!isExit) return
          exitApp('Exit Btn')
        })
        return
      case 'back_home':
        backHome()
        return
    }

    global.app_event.changeMenuVisible(false)
    setNavActiveId(id)
  }

  return (
    <View style={{ ...styles.container, borderRightColor: theme['c-border-background'] }}>
      <Header />
      <ScrollView style={styles.menus}>
        <View style={styles.list}>
          {NAV_MENUS.map(menu => <MenuItem key={menu.id} id={menu.id} icon={menu.icon} onPress={handlePress} />)}
          {
            showBackBtn ? <MenuItem id="back_home" icon="home" onPress={handlePress} /> : null
          }
          {
            showExitBtn ? <MenuItem id="nav_exit" icon="exit2" onPress={handlePress} /> : null
          }
        </View>
      </ScrollView>
    </View>
  )
})
