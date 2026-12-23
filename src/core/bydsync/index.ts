import { getData, saveData } from '@/plugins/storage'
import { formatPlayTime2 } from '@/utils/common'
import { log } from '@/utils/log'

const HOST_KEY = 'bydsync_host'
const USER_KEY = 'bydsync_user'
const PASS_KEY = 'bydsync_pass'

export interface BydSyncConfig {
  host: string
  user: string
  pass: string
}

/** 服务端原生 API 的一首歌（/manage/api/music/tracks/） */
export interface BydSyncTrack {
  id: number
  title: string
  artist?: string
  album?: string
  duration?: number
  size?: number
  bitrate?: number
  cover?: string
  stream?: string
}

export interface BydSyncAlbum {
  id: number
  name: string
  artist?: string
  year?: number
  songCount?: number
  cover?: string
}

export interface BydSyncArtist {
  id: number
  name: string
  songCount?: number
  albumCount?: number
  cover?: string
}

export interface BydSyncGenre {
  id: number
  name: string
  count?: number
  cover?: string
}

export interface BydSyncPage<T> {
  items: T[]
  total: number
}

export interface BydSyncDjMood {
  key: string
  name: string
}

export interface BydSyncDjInfo {
  total: number
  ai: boolean
  moods: BydSyncDjMood[]
  limit: number
}

export interface BydSyncDjResult {
  title: string
  reason: string
  source: string
  total: number
  items: BydSyncTrack[]
}

const trimHost = (host: string) => {
  let h = (host || '').trim()
  if (!h) return ''
  if (!/^https?:\/\//.test(h)) h = 'http://' + h
  return h.replace(/\/+$/, '')
}

const REQUEST_TIMEOUT = 15000

/**
 * 带超时的 fetch：车机走蜂窝/隧道时，服务端不可达会让 fetch 挂很久，
 * 页面就会一直转圈。超时后统一抛出 REQUEST_TIMEOUT，界面可以立刻提示重试。
 */
const fetchWithTimeout = (url: string, init?: Parameters<typeof fetch>[1], timeout = REQUEST_TIMEOUT): Promise<Response> => {
  return new Promise<Response>((resolve, reject) => {
    const controller = new AbortController()
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      controller.abort()
      reject(new Error('REQUEST_TIMEOUT'))
    }, timeout)
    fetch(url, { ...init, signal: controller.signal }).then(
      res => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(res)
      },
      err => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(err instanceof Error && err.name == 'AbortError' ? new Error('REQUEST_TIMEOUT') : err)
      },
    )
  })
}

// Subsonic 的密码需要 hex 编码（服务端用 enc:hex 校验），流媒体地址仍走 /rest/stream
const hexOf = (str: string) => {
  let out = ''
  for (let i = 0; i < str.length; i++) {
    const code = str.codePointAt(i)!
    out += code.toString(16).padStart(2, '0')
    if (code > 0xffff) i++
  }
  return out
}

let config: BydSyncConfig = { host: '', user: '', pass: '' }
let loggedIn = false
let loginTask: Promise<void> | null = null
let configLoaded = false
let csrfToken = ''

type ConfigListener = () => void
const configListeners = new Set<ConfigListener>()

/**
 * 监听服务端曲库配置变更（设置页保存后触发），让「服务端曲库」页自动重连。
 * 返回取消监听函数。
 */
export const onConfigChange = (listener: ConfigListener) => {
  configListeners.add(listener)
  return () => {
    configListeners.delete(listener)
  }
}

const emitConfigChange = () => {
  configListeners.forEach(listener => {
    try {
      listener()
    } catch (err) {
      log.error(err)
    }
  })
}

export const getConfig = () => config

export const loadConfig = async(): Promise<BydSyncConfig> => {
  const [host, user, pass] = await Promise.all([
    getData<string>(HOST_KEY),
    getData<string>(USER_KEY),
    getData<string>(PASS_KEY),
  ])
  config = { host: trimHost(host ?? ''), user: user ?? '', pass: pass ?? '' }
  loggedIn = false
  csrfToken = ''
  configLoaded = true
  return config
}

/** 语音点歌等冷启动路径用：没读过存储时先读一次，避免误判「没有服务器」 */
export const ensureConfigLoaded = async(): Promise<BydSyncConfig> => {
  if (!configLoaded) await loadConfig()
  return config
}

export const saveConfig = async(next: BydSyncConfig) => {
  config = { host: trimHost(next.host), user: next.user, pass: next.pass }
  await Promise.all([
    saveData(HOST_KEY, config.host),
    saveData(USER_KEY, config.user),
    saveData(PASS_KEY, config.pass),
  ])
  loggedIn = false
  csrfToken = ''
  emitConfigChange()
}

export const isConfigured = () => !!config.host

const authParams = () => `u=${encodeURIComponent(config.user)}&p=enc:${hexOf(config.pass)}&v=1.16.1&c=lxmusic&f=json`

/**
 * 登录 Music Tag Web 管理端，拿到 sessionid cookie。
 * RN 的 fetch 会把 Set-Cookie 写进 Android WebView 的 CookieManager，后续请求自动带上。
 */
const doLogin = async() => {
  if (!config.host) throw new Error('NO_SERVER')
  const pageRes = await fetchWithTimeout(`${config.host}/manage/login/`, undefined, 8000)
  const html = await pageRes.text()
  const matched = /name="csrfmiddlewaretoken" value="([^"]+)"/.exec(html)
  if (!matched) throw new Error('LOGIN_PAGE_INVALID')
  const body = `csrfmiddlewaretoken=${encodeURIComponent(matched[1])}&username=${encodeURIComponent(config.user)}&password=${encodeURIComponent(config.pass)}`
  await fetchWithTimeout(`${config.host}/manage/login/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Referer: `${config.host}/manage/login/`,
      Origin: config.host,
      Accept: 'text/html,application/xhtml+xml',
    },
    body,
  }, 8000)
  // fetch 默认跟随 302（成功会跳到 /manage/users/ 并返回 HTML），所以用探测接口确认 session 是否可用
  const probe = await fetchWithTimeout(`${config.host}/manage/api/music/albums/?page_size=1&page=1`, {
    headers: { Accept: 'application/json' },
  }, 8000)
  const contentType = probe.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) throw new Error('LOGIN_FAILED')
  loggedIn = true
  csrfToken = ''
}

export const login = async() => {
  if (loggedIn) return
  if (!loginTask) {
    loginTask = doLogin().finally(() => { loginTask = null })
  }
  await loginTask
}

/**
 * 管理端接口的 POST 需要 Django CSRF。
 * 登录后的管理页（/）会输出 window.MUSIC_CSRF，拿它作为 X-CSRFToken 即可；
 * RN fetch 的 CookieManager 会自动带上对应的 csrftoken cookie。
 */
const refreshCsrfToken = async() => {
  if (!config.host) throw new Error('NO_SERVER')
  const res = await fetchWithTimeout(`${config.host}/`, {
    headers: { Accept: 'text/html,application/xhtml+xml' },
  }, 8000)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const html = await res.text()
  const matched = /window\.MUSIC_CSRF\s*=\s*"([^"]*)"/.exec(html) ??
    /name="csrfmiddlewaretoken"\s+value="([^"]+)"/.exec(html)
  if (!matched?.[1]) throw new Error('CSRF_TOKEN_INVALID')
  csrfToken = matched[1]
}

interface ApiOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  retry?: boolean
  timeout?: number
}

const api = async<T>(path: string, options: ApiOptions = {}): Promise<T> => {
  const { method = 'GET', body, retry = true, timeout = REQUEST_TIMEOUT } = options
  if (!config.host) throw new Error('NO_SERVER')
  await login()
  const headers: Record<string, string> = { Accept: 'application/json' }
  let requestBody: string | undefined
  if (method == 'POST') {
    try {
      if (!csrfToken) await refreshCsrfToken()
    } catch (err) {
      // 拿不到 CSRF 时仍然尝试一次，让服务端返回更明确的结果
      logError(err)
    }
    headers['Content-Type'] = 'application/json'
    headers.Referer = `${config.host}/`
    headers.Origin = config.host
    if (csrfToken) headers['X-CSRFToken'] = csrfToken
    requestBody = JSON.stringify(body ?? {})
  }
  const res = await fetchWithTimeout(`${config.host}${path}`, {
    method,
    headers,
    body: requestBody,
  }, timeout)
  const contentType = res.headers.get('content-type') ?? ''
  if (res.status === 302 || res.status === 401 || res.status === 403 || contentType.includes('text/html')) {
    // session 失效：清掉标记重新登录一次
    loggedIn = false
    csrfToken = ''
    if (retry) {
      await login()
      return api<T>(path, { ...options, retry: false })
    }
    throw new Error('NEED_LOGIN')
  }
  if (!res.ok) {
    let message = `HTTP ${res.status}`
    try {
      const data = await res.json() as { error?: string, detail?: string }
      if (data.error || data.detail) message = String(data.error ?? data.detail)
    } catch {}
    throw new Error(message)
  }
  return await res.json() as T
}

const pageQuery = (page: number, size: number, q?: string) => {
  let query = `?page_size=${size}&page=${page}`
  if (q?.trim()) query += `&q=${encodeURIComponent(q.trim())}`
  return query
}

export const ping = async() => {
  const data = await api<{ total: number }>('/manage/api/music/albums/?page_size=1&page=1')
  return `Music Tag Web (${data.total ?? 0} 张专辑)`
}

const mapTrack = (t: any): BydSyncTrack => ({
  id: Number(t.id),
  title: t.title ?? '',
  artist: t.artist ?? '',
  album: t.album ?? '',
  duration: typeof t.duration == 'number' ? t.duration : undefined,
  size: t.size,
  bitrate: t.bitrate,
  cover: t.cover,
  stream: t.stream,
})

const mapAlbum = (a: any): BydSyncAlbum => ({
  id: Number(a.id),
  name: a.name ?? '',
  artist: a.artist ?? '',
  year: a.year,
  songCount: a.song_count ?? a.songCount,
  cover: a.cover,
})

const mapArtist = (a: any): BydSyncArtist => ({
  id: Number(a.id),
  name: a.name ?? '',
  songCount: a.song_count ?? a.songCount,
  albumCount: a.album_count ?? a.albumCount,
  cover: a.cover,
})

export const getTracks = async(page = 1, size = 60, q?: string): Promise<BydSyncPage<BydSyncTrack>> => {
  const data = await api<{ items?: any[], total?: number }>(`/manage/api/music/tracks/${pageQuery(page, size, q)}`)
  return { items: (data.items ?? []).map(mapTrack), total: data.total ?? 0 }
}

export const searchTracks = async(keyword: string, page = 1, size = 60) => getTracks(page, size, keyword)

export const getAlbums = async(page = 1, size = 60, q?: string): Promise<BydSyncPage<BydSyncAlbum>> => {
  const data = await api<{ items?: any[], total?: number }>(`/manage/api/music/albums/${pageQuery(page, size, q)}`)
  return { items: (data.items ?? []).map(mapAlbum), total: data.total ?? 0 }
}

export const getArtists = async(page = 1, size = 60, q?: string): Promise<BydSyncPage<BydSyncArtist>> => {
  const data = await api<{ items?: any[], total?: number }>(`/manage/api/music/artists/${pageQuery(page, size, q)}`)
  return { items: (data.items ?? []).map(mapArtist), total: data.total ?? 0 }
}

export const getGenres = async(): Promise<BydSyncGenre[]> => {
  const data = await api<{ items?: any[] }>('/manage/api/music/genres/')
  return (data.items ?? []).map((g: any) => ({ id: Number(g.id), name: g.name ?? '', count: g.count, cover: g.cover }))
}

export const getAlbum = async(id: string | number): Promise<{ album: BydSyncAlbum, tracks: BydSyncTrack[] }> => {
  const data = await api<{ album?: any, tracks?: any[] }>(`/manage/api/music/albums/${id}/`)
  return { album: mapAlbum(data.album ?? {}), tracks: (data.tracks ?? []).map(mapTrack) }
}

const normalizeArtistName = (name?: string) => (name ?? '').trim().toLowerCase()

/** 按歌手名搜索曲库歌曲，并只保留 artist 字段包含该歌手名的歌曲 */
const searchArtistTracks = async(name: string): Promise<BydSyncTrack[]> => {
  const key = normalizeArtistName(name)
  if (!key) return []
  const PAGE = 200
  const MAX_PAGES = 3
  const seen = new Set<number>()
  const matched: BydSyncTrack[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await getTracks(page, PAGE, name)
    for (const track of res.items) {
      if (seen.has(track.id)) continue
      const trackArtist = normalizeArtistName(track.artist)
      if (trackArtist && trackArtist.includes(key)) {
        seen.add(track.id)
        matched.push(track)
      }
    }
    if (res.items.length < PAGE || page * PAGE >= res.total) break
  }
  return matched
}

/**
 * 艺术家详情：优先取详情接口里自带的歌曲（tracks / songs / top_tracks），
 * 没有则按艺术家名搜索歌曲并过滤，保证点开艺术家看到的是他的歌而不是专辑。
 */
export const getArtist = async(id: string | number): Promise<{ artist: BydSyncArtist, tracks: BydSyncTrack[] }> => {
  const data = await api<{
    artist?: any
    albums?: any[]
    tracks?: any[]
    songs?: any[]
    top_tracks?: any[]
    topTracks?: any[]
  }>(`/manage/api/music/artists/${id}/`)
  const artist = mapArtist(data.artist ?? {})
  const rawTracks = [
    ...(data.tracks ?? []),
    ...(data.songs ?? []),
    ...(data.top_tracks ?? data.topTracks ?? []),
  ]
  const embedded = new Map<number, BydSyncTrack>()
  for (const raw of rawTracks) {
    const track = mapTrack(raw)
    if (track.id && !embedded.has(track.id)) embedded.set(track.id, track)
  }
  if (embedded.size) return { artist, tracks: [...embedded.values()] }
  return { artist, tracks: await searchArtistTracks(artist.name) }
}

/**
 * 风格详情：服务端接口是分页的（genre + items + total），老版本才会直接给 tracks，
 * 这里逐页拉全，两种结构都兼容。
 */
export const getGenre = async(id: string | number): Promise<{ genre: BydSyncGenre, tracks: BydSyncTrack[] }> => {
  const PAGE = 200
  const MAX_PAGES = 50
  const tracks: BydSyncTrack[] = []
  const seen = new Set<number>()
  let g: any = {}
  let total = 0
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = await api<{ genre?: any, items?: any[], tracks?: any[], total?: number }>(`/manage/api/music/genres/${id}/?page=${page}&page_size=${PAGE}`)
    if (page === 1) {
      g = data.genre ?? {}
      total = typeof data.total == 'number' ? data.total : 0
    }
    const raw = Array.isArray(data.items) ? data.items : (Array.isArray(data.tracks) ? data.tracks : [])
    for (const item of raw) {
      const track = mapTrack(item)
      if (track.id && !seen.has(track.id)) {
        seen.add(track.id)
        tracks.push(track)
      }
    }
    if (raw.length < PAGE || !Array.isArray(data.items) || page * PAGE >= total) break
  }
  return { genre: { id: Number(g.id), name: g.name ?? '', count: g.count, cover: g.cover }, tracks }
}

/** AI 点歌服务概要（曲库数量、AI 是否启用、可选情绪） */
export const getDjInfo = async(): Promise<BydSyncDjInfo> => {
  const data = await api<{ total?: number, ai?: boolean, moods?: any[], limit?: number }>('/manage/api/music/dj/')
  return {
    total: data.total ?? 0,
    ai: !!data.ai,
    moods: (data.moods ?? []).map((m: any) => ({ key: String(m.key ?? ''), name: String(m.name ?? '') })).filter((m: { key: string }) => !!m.key),
    limit: data.limit ?? 30,
  }
}

/** 让服务端按情绪 / 自然语言从曲库里挑一份播放列表 */
export const createDjQueue = async(text: string, mode: 'emotion' | 'chat'): Promise<BydSyncDjResult> => {
  const data = await api<{ title?: string, reason?: string, source?: string, total?: number, items?: any[] }>('/manage/api/music/dj/', {
    method: 'POST',
    body: { text, mode },
    timeout: 60000,
  })
  const items = (data.items ?? []).map(mapTrack)
  return {
    title: data.title ?? '',
    reason: data.reason ?? '',
    source: data.source ?? 'rules',
    total: typeof data.total == 'number' ? data.total : items.length,
    items,
  }
}

/** 播放地址仍走 Subsonic 的 stream 接口（带鉴权参数，支持 Range，无需 session） */
export const buildStreamUrl = (id: string | number) => `${config.host}/rest/stream/?id=${encodeURIComponent(String(id))}&${authParams()}`

/** 封面直接取服务端静态封面（无需鉴权） */
export const buildCoverUrl = (cover: string | undefined | null) => {
  if (!cover) return null
  if (/^https?:\/\//.test(cover)) return cover
  return `${config.host}${cover.startsWith('/') ? cover : '/' + cover}`
}

export const toMusicInfo = (track: BydSyncTrack, album?: BydSyncAlbum | null): LX.Music.MusicInfoLocal => {
  return {
    id: `byd_${String(track.id)}`,
    name: track.title || '未知歌曲',
    singer: track.artist || '未知艺术家',
    source: 'local',
    interval: typeof track.duration == 'number' ? formatPlayTime2(Math.round(track.duration)) : null,
    meta: {
      songId: String(track.id),
      albumName: track.album || album?.name || '',
      picUrl: buildCoverUrl(track.cover ?? album?.cover),
      filePath: buildStreamUrl(track.id),
      ext: 'mp3',
      bitrate: typeof track.bitrate == 'number' ? track.bitrate : undefined,
      year: album?.year ? String(album.year) : null,
    },
  }
}

export const logError = (err: unknown) => {
  log.error(err instanceof Error ? (err.stack ?? err.message) : String(err))
}
