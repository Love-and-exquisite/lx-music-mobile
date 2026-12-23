import { useMemo } from 'react'
import { useWindowSize } from '@/utils/hooks'
import { isHorizontalMode } from '@/utils/tools'

/**
 * HMI layout descriptor.
 * - isWide: 横屏（车机、平板、手机横屏），沿用横向布局
 * - isCar: 车机/宽屏，使用更大的触控目标与字号
 * - isPhone: 竖屏手机，使用底部标签栏与紧凑布局
 */
export interface HmiLayout {
  isWide: boolean
  isCar: boolean
  isPhone: boolean
  width: number
  height: number
  /** 最小触控边长（dp） */
  minTouch: number
}

export const getHmiLayout = (width: number, height: number): HmiLayout => {
  const isWide = isHorizontalMode(width, height)
  return {
    isWide,
    isCar: isWide,
    isPhone: !isWide,
    width,
    height,
    minTouch: isWide ? 56 : 48,
  }
}

export const useHmiLayout = (): HmiLayout => {
  const { width, height } = useWindowSize()
  return useMemo(() => getHmiLayout(width, height), [width, height])
}
