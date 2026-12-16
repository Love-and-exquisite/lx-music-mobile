import { log } from '@/utils/log'
import { loadWgConfig, looksLikeWgConfig, isWgSupported, isWgPrepared, connectWg } from './index'

let inited = false

/**
 * 启动时加载 WireGuard 配置；如果用户勾选了「启动时自动连接」，
 * 就在后台尝试连上隧道（未授权时会静默跳过，等用户手动连接时再弹授权框）。
 */
export const initWg = async() => {
  if (inited) return
  inited = true
  try {
    const { config, autoConnect } = await loadWgConfig()
    if (!isWgSupported || !autoConnect || !looksLikeWgConfig(config)) return
    if (!await isWgPrepared()) {
      log.info('[wg] auto connect skipped: vpn not authorized')
      return
    }
    await connectWg(config)
    log.info('[wg] auto connected')
  } catch (err: any) {
    log.error('[wg] auto connect failed', err?.message ?? String(err))
  }
}
