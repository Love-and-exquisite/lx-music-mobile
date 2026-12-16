import { NativeModules } from 'react-native'
import { getData, saveData } from '@/plugins/storage'
import { getConfig as getServerConfig, loadConfig as loadServerConfig } from '@/core/bydsync'

/**
 * WireGuard 节点加速（仅本应用分流）
 *
 * 原生 WgModule 基于 wireguard-android 的 GoBackend，连接时会把本应用包名
 * 写进 IncludedApplications，因此只有音乐播放器自己的流量走隧道，
 * 车机里其他 App（OTA、系统服务、其他音源）不受影响。
 *
 * 典型用途：服务端曲库（Music Tag Web / Subsonic）部署在家里或内网，
 * 车机用 4G 时通过 WireGuard 才能访问。
 */

/** prepare() 的结果：已授权 / 刚授权 / 被拒绝 / 无法弹框 / 已有弹框在等 */
export type WgPrepareResult = 'already' | 'granted' | 'denied' | 'cancelled' | 'pending'

interface WgNativeModule {
  getVersion: () => Promise<string>
  isPrepared: () => Promise<boolean>
  prepare: () => Promise<WgPrepareResult>
  connect: (conf: string, routeHost: string) => Promise<boolean>
  disconnect: () => Promise<boolean>
  isConnected: () => Promise<boolean>
  getStatus: () => Promise<WgStatus>
}

export interface WgStatus {
  up: boolean
  version: string
  authorized: boolean
  /** 隧道累计发送字节数 */
  tx?: number
  /** 隧道累计接收字节数 */
  rx?: number
  /** 最近一次握手的时间戳（毫秒），0 表示尚未握手 */
  handshake?: number
}

const CONF_KEY = 'wg_conf'
const AUTO_KEY = 'wg_auto_connect'

const nativeWg: WgNativeModule | undefined = NativeModules.WgModule

export const isWgSupported = nativeWg != null

let config = ''
let autoConnect = false

export const getWgConfig = () => config
export const isAutoConnect = () => autoConnect

export const loadWgConfig = async() => {
  const [conf, auto] = await Promise.all([
    getData<string>(CONF_KEY),
    getData<boolean>(AUTO_KEY),
  ])
  config = conf ?? ''
  autoConnect = auto ?? false
  return { config, autoConnect }
}

export const saveWgConfig = async(conf: string, auto = autoConnect) => {
  config = conf ?? ''
  autoConnect = auto
  await Promise.all([
    saveData(CONF_KEY, config),
    saveData(AUTO_KEY, autoConnect),
  ])
}

export const getWgStatus = async(): Promise<WgStatus> => {
  if (!nativeWg) return { up: false, version: '', authorized: false }
  return nativeWg.getStatus()
}

export const getWgVersion = async() => nativeWg ? nativeWg.getVersion() : ''

export const isWgPrepared = async() => nativeWg ? nativeWg.isPrepared() : false

/** 弹系统 VPN 授权框；已授权则直接返回 already */
export const prepareWg = async() => nativeWg ? nativeWg.prepare() : 'already'

export const connectWg = async(conf = config) => {
  if (!nativeWg) throw new Error('当前版本未内置 WireGuard')
  const text = (conf || '').trim()
  if (!text) throw new Error('WireGuard 配置为空')
  // 传入服务端曲库 host：原生侧会把它的 IP 追加进 AllowedIPs，
  // 否则内网地址（如 10.168.3.150）的流量不会进入隧道。
  // 启动自动连接时服务端配置可能还没加载，这里按需补一次。
  let routeHost = getServerConfig().host
  if (!routeHost) {
    try {
      routeHost = (await loadServerConfig()).host
    } catch (err) {
      // 读取失败则不追加路由，不影响连接本身
    }
  }
  const ok = await nativeWg.connect(text, routeHost)
  return ok
}

export const disconnectWg = async() => nativeWg ? nativeWg.disconnect() : true

export const isWgConnected = async() => nativeWg ? nativeWg.isConnected() : false

/** 配置里是否已包含可用的 Interface/Peer 段，用于简单校验 */
export const looksLikeWgConfig = (text: string) => {
  const s = (text || '').toLowerCase()
  return s.includes('[interface]') && s.includes('privatekey') && s.includes('[peer]')
}
