import { memo } from 'react'

import Button, { type BtnProps } from '@/components/common/Button'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { useHmiLayout } from '@/utils/hmi'

type ButtonProps = BtnProps

export default memo(({ disabled, onPress, children }: ButtonProps) => {
  const theme = useTheme()
  const hmi = useHmiLayout()

  return (
    <Button style={{ ...styles.button, minHeight: hmi.minTouch, justifyContent: 'center', paddingHorizontal: 14, backgroundColor: theme['c-button-background'] }} onPress={onPress} disabled={disabled}>
      <Text size={hmi.isWide ? 15 : 14} color={theme['c-button-font']}>{children}</Text>
    </Button>
  )
})

const styles = createStyle({
  button: {
    paddingLeft: 14,
    paddingRight: 14,
    paddingTop: 8,
    paddingBottom: 8,
    borderRadius: 10,
    marginRight: 10,
  },
})
