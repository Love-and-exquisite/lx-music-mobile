import { useEffect, useState } from 'react'
import { getData, saveData } from '@/plugins/storage'

/**
 * 本地曲库扫描的性能打点
 *
 * 目的：把「扫了多少文件、多少命中缓存、遍历耗时、读标签耗时」记下来，
 * 在设置页展示，方便判断慢在哪一段（扫描遍历 vs 逐个读标签）。
 */
export interface LocalScanMetrics {
  /** 本次扫描开始时间戳 */
  startedAt: number
  /** 遍历目录耗时（ms） */
  scanMs: number
  /** 读取标签耗时（ms） */
  readMs: number
  /** 发现音频文件总数 */
  total: number
  /** 实际读了标签的文件数（缓存未命中） */
  readCount: number
  /** 命中缓存的文件数 */
  cachedCount: number
  /** 读取失败数 */
  failed: number
}

const STORAGE_KEY = '@local_scan_metrics_v1'

const emptyMetrics: LocalScanMetrics = {
  startedAt: 0,
  scanMs: 0,
  readMs: 0,
  total: 0,
  readCount: 0,
  cachedCount: 0,
  failed: 0,
}

let metrics: LocalScanMetrics = { ...emptyMetrics }
const listeners = new Set<(m: LocalScanMetrics) => void>()

const notify = () => {
  for (const listener of listeners) listener(metrics)
}

export const getLocalScanMetrics = (): LocalScanMetrics => metrics

export const setLocalScanMetrics = (patchData: Partial<LocalScanMetrics>) => {
  metrics = { ...metrics, ...patchData }
  notify()
  void saveData(STORAGE_KEY, metrics)
}

export const subscribeLocalScanMetrics = (listener: (m: LocalScanMetrics) => void) => {
  listeners.add(listener)
  listener(metrics)
  return () => {
    listeners.delete(listener)
  }
}

export const useLocalScanMetrics = (): LocalScanMetrics => {
  const [state, setState] = useState(metrics)
  useEffect(() => subscribeLocalScanMetrics(setState), [])
  return state
}

// 冷启动时把上次的数据读出来，面板一进来就有内容
void getData<LocalScanMetrics>(STORAGE_KEY).then((saved) => {
  if (saved && typeof saved === 'object') {
    metrics = { ...emptyMetrics, ...saved }
    notify()
  }
}).catch(() => {})
