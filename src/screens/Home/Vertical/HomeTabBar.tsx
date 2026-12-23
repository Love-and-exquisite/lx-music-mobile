import { memo } from 'react'
import { TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useNavActiveId } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { NAV_MENUS } from '@/config/constant'
import { setNavActiveId } from '@/core/common'
import { createStyle } from '@/utils/tools'
import { BorderWidths } from '@/theme'

type TabId = 'nav_local' | 'nav_love' | 'nav_server' | 'nav_search' | 'nav_setting'

// 只把高频入口放到拇指可达的底部，其余入口仍保留在抽屉中
const TAB_IDS: TabId[] = ['nav_local', 'nav_love', 'nav_server', 'nav_search', 'nav_setting']
const TAB_MENUS = TAB_IDS.map(id => NAV_MENUS.find(menu => menu.id === id)!)

export default memo(() => {
  const t = useI18n()
  const activeId = useNavActiveId()
  const theme = useTheme()

  return (
    <View style={{ ...styles.container, borderTopColor: theme['c-border-background'], backgroundColor: theme['c-content-background'] }}>
      {TAB_MENUS.map(menu => {
        const active = activeId === menu.id
        const color = active ? theme['c-primary-font'] : theme['c-font-label']
        return (
          <TouchableOpacity
            key={menu.id}
            style={styles.tab}
            activeOpacity={0.6}
            onPress={() => { setNavActiveId(menu.id) }}
            accessibilityRole="button"
            accessibilityLabel={t(menu.id)}
            accessibilityState={{ selected: active }}
          >
            <Icon name={menu.icon} size={24} rawSize={24} color={color} />
            <Text style={styles.label} size={11} color={color} numberOfLines={1}>{t(menu.id)}</Text>
          </TouchableOpacity>
        )
      })}
    </View>
  )
})

const styles = createStyle({
  container: {
    flexDirection: 'row',
    borderTopWidth: BorderWidths.normal,
  },
  tab: {
    flex: 1,
    height: 56,
    justifyContent: 'center',
    alignItems: 'center',
  },
  label: {
    marginTop: 3,
    textAlign: 'center',
  },
})
