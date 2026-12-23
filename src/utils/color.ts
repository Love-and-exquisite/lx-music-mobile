interface Rgb {
  r: number
  g: number
  b: number
}

const parseColor = (color: string): Rgb | null => {
  const value = color.trim()
  const rgbMatch = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i)
  if (rgbMatch) {
    return {
      r: Number(rgbMatch[1]),
      g: Number(rgbMatch[2]),
      b: Number(rgbMatch[3]),
    }
  }

  let hex = value.replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    hex = hex.split('').map(char => char + char).join('')
  } else if (/^[0-9a-f]{4}$/i.test(hex)) {
    hex = hex.slice(0, 3).split('').map(char => char + char).join('')
  } else if (/^[0-9a-f]{8}$/i.test(hex)) {
    hex = hex.slice(0, 6)
  }
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null

  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  }
}

const toLinear = (value: number) => {
  const channel = value / 255
  return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
}

/** Choose black or white text for the higher contrast against a background color. */
export const getContrastTextColor = (backgroundColor: string): string => {
  const rgb = parseColor(backgroundColor)
  if (!rgb) return '#ffffff'
  const luminance = 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b)
  return luminance > 0.179 ? '#111111' : '#ffffff'
}
