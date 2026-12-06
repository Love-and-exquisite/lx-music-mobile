import { useEffect, useState } from 'react'

/**
 * 本地音乐扫描进度
 *
 * 扫描分两个阶段：
 * 1. scanning：递归遍历目录，统计「已发现多少首音频、扫了多少个目录」
 * 2. reading：逐首读取标签，统计「已完成 / 总数 / 失败数」
 *
 * 用模块级状态 + 订阅实现，避免为了一个进度条把状态塞进全局 store。
 */
export type LocalScanPhase = 'idle' | 'scanning' | 'reading'

export interface LocalScanProgress {
  phase: LocalScanPhase
  /** 扫描阶段：已发现的音频文件数 */
  found: number
  /** 扫描阶段：已读取的目录数 */
  dirs: number
  /** 扫描阶段：最近读到的目录名 */
  currentDir: string
  /** 读取阶段：待读取的总数 */
  total: number
  /** 读取阶段：已完成（成功 + 失败） */
  done: number
  /** 读取阶段：读取失败数 */
  failed: number
}

const idleProgress: LocalScanProgress = {
  phase: 'idle',
  found: 0,
  dirs: 0,
  currentDir: '',
  total: 0,
  done: 0,
  failed: 0,
}

let progress: LocalScanProgress = { ...idleProgress }
const listeners = new Set<(progress: LocalScanProgress) => void>()

const notify = () => {
  for (const listener of listeners) listener(progress)
}

export const getLocalScanProgress = (): LocalScanProgress => progress

export const setLocalScanProgress = (patch: Partial<LocalScanProgress>) => {
  progress = { ...progress, ...patch }
  notify()
}

export const resetLocalScanProgress = () => {
  progress = { ...idleProgress }
  notify()
}

/** 扫描是否进行中，用于展示进度条 */
export const isScanning = (progress: LocalScanProgress) => progress.phase != 'idle'

export const subscribeLocalScanProgress = (listener: (progress: LocalScanProgress) => void) => {
  listeners.add(listener)
  listener(progress)
  return () => {
    listeners.delete(listener)
  }
}

export const useLocalScanProgress = (): LocalScanProgress => {
  const [state, setState] = useState(progress)
  useEffect(() => subscribeLocalScanProgress(setState), [])
  return state
}
