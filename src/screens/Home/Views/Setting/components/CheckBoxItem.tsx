import { memo } from 'react'

import { View } from 'react-native'

import CheckBox, { type CheckBoxProps } from '@/components/common/CheckBox'
import { createStyle } from '@/utils/tools'
import { useHmiLayout } from '@/utils/hmi'


export default memo((props: CheckBoxProps) => {
  const hmi = useHmiLayout()
  return (
    <View style={{ ...styles.container, paddingLeft: hmi.isWide ? 20 : 16 }}>
      <CheckBox {...props} />
    </View>
  )
})

const styles = createStyle({
  container: {
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 2,
    // marginTop: -10,
    // marginBottom: 0,
  },
})
