import { getData, saveData } from '@/plugins/storage'
import { formatPlayTime2 } from '@/utils/common'

const HOST_KEY = 'bydsync_host'
const USER_KEY = 'bydsync_user'
const PASS_KEY = 'bydsync_pass'

export interface BydSyncConfig {
  host: string
  user: string
  pass: string
}

export interface BydSyncSong {
  id: number | string
  title: string
  artist?: string
  album?: string
  albumId?: number | string
  coverArt?: string
  duration?: number
  suffix?: string
  artistId?: number | string
  year?: number
  track?: number
}

export interface BydSyncAlbum {
  id: number | string
  name: string
  artist?: string
  coverArt?: string
  songCount?: number
  year?: number
}

export interface BydSyncArtist {
  id: number | string
  name: string
  albumCount?: number
  coverArt?: string
}

const trimHost = (host: string) => {
  let h = (host || '').trim()
  if (!h) return ''
  if (!/^https?:\/\//.test(h)) h = 'http://' + h
  return h.replace(/\/+$/, '')
}

const hexOf = (str: string) => {
  let out = ''
  for (let i = 0; i < str.length; i++) {
    const code = str.codePointAt(i)!
    // 只处理 BMP（密码通常为 ASCII/常用中文）
    out += code.toString(16).padStart(2, '0')
    if (code > 0xffff) i++
  }
  return out
}

let config: BydSyncConfig = { host: '', user: '', pass: '' }

export const getConfig = () => config

export const loadConfig = async(): Promise<BydSyncConfig> => {
  const [host, user, pass] = await Promise.all([
    getData<string>(HOST_KEY),
    getData<string>(USER_KEY),
    getData<string>(PASS_KEY),
  ])
  config = { host: trimHost(host ?? ''), user: user ?? '', pass: pass ?? '' }
  return config
}

export const saveConfig = async(next: BydSyncConfig) => {
  config = { host: trimHost(next.host), user: next.user, pass: next.pass }
  await Promise.all([
    saveData(HOST_KEY, config.host),
    saveData(USER_KEY, config.user),
    saveData(PASS_KEY, config.pass),
  ])
}

export const isConfigured = () => !!config.host

const authParams = () => `u=${encodeURIComponent(config.user)}&p=enc:${hexOf(config.pass)}&v=1.16.1&c=lxmusic&f=json`

const request = async(endpoint: string, params: Record<string, string | number> = {}) => {
  if (!config.host) throw new Error('NO_SERVER')
  const query = Object.keys(params).map(k => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`).join('&')
  const url = `${config.host}/rest/${endpoint}?${authParams()}${query ? '&' + query : ''}`
  const res = await fetch(url)
  const json = await res.json()
  const body = json['subsonic-response']
  if (!body) throw new Error('BAD_RESPONSE')
  if (body.status !== 'ok') throw new Error(`${body.error?.code ?? 'ERR'} ${body.error?.message ?? ''}`.trim())
  return body
}

export const ping = async() => {
  const body = await request('ping.view')
  return body.version as string
}

export const getAlbumList = async(type = 'alphabeticalByName', size = 30, offset = 0): Promise<BydSyncAlbum[]> => {
  const body = await request('getAlbumList2.view', { type, size, offset })
  const list = body.albumList2?.album ?? []
  return (Array.isArray(list) ? list : [list]).map((a: any) => ({
    id: a.id,
    name: a.name ?? '',
    artist: a.artist ?? '',
    coverArt: a.coverArt,
    songCount: a.songCount,
    year: a.year,
  }))
}

export const getAlbum = async(id: string | number): Promise<{ album: BydSyncAlbum, songs: BydSyncSong[] }> => {
  const body = await request('getAlbum.view', { id })
  const a = body.album ?? {}
  const songs = Array.isArray(a.song) ? a.song : (a.song ? [a.song] : [])
  return {
    album: { id: a.id, name: a.name ?? '', artist: a.artist ?? '', coverArt: a.coverArt, songCount: a.songCount },
    songs: songs.map((s: any) => ({ ...s, albumId: s.albumId ?? a.id, coverArt: s.coverArt ?? a.coverArt })),
  }
}

export const getArtists = async(): Promise<BydSyncArtist[]> => {
  const body = await request('getArtists.view')
  const indexes = body.artists?.index ?? []
  const out: BydSyncArtist[] = []
  for (const idx of (Array.isArray(indexes) ? indexes : [indexes])) {
    const artists = idx.artist ?? []
    for (const ar of (Array.isArray(artists) ? artists : [artists])) {
      out.push({ id: ar.id, name: ar.name ?? '', albumCount: ar.albumCount, coverArt: ar.coverArt })
    }
  }
  return out
}

export const getArtist = async(id: string | number): Promise<{ artist: BydSyncArtist, albums: BydSyncAlbum[] }> => {
  const body = await request('getArtist.view', { id })
  const a = body.artist ?? {}
  const albums = Array.isArray(a.album) ? a.album : (a.album ? [a.album] : [])
  return {
    artist: { id: a.id, name: a.name ?? '', albumCount: a.albumCount, coverArt: a.coverArt },
    albums: albums.map((al: any) => ({ id: al.id, name: al.name ?? '', artist: al.artist ?? a.name, coverArt: al.coverArt, songCount: al.songCount, year: al.year })),
  }
}

export const buildStreamUrl = (id: string | number) => `${config.host}/rest/stream/?id=${encodeURIComponent(String(id))}&${authParams()}`

export const buildCoverUrl = (coverArt: string | undefined, size = 300) => {
  if (!coverArt) return null
  return `${config.host}/rest/getCoverArt/?id=${encodeURIComponent(coverArt)}&size=${size}&${authParams()}`
}

export const toMusicInfo = (song: BydSyncSong, album?: BydSyncAlbum | null): LX.Music.MusicInfoLocal => {
  const albumId = song.albumId ?? album?.id
  const cover = song.coverArt ?? (albumId ? `al-${String(albumId).replace(/^al-/, '')}` : album?.coverArt)
  return {
    id: `byd_${String(song.id)}`,
    name: song.title || '未知歌曲',
    singer: song.artist || '未知艺术家',
    source: 'local',
    interval: typeof song.duration == 'number' ? formatPlayTime2(Math.round(song.duration)) : null,
    meta: {
      songId: String(song.id),
      albumName: song.album || album?.name || '',
      picUrl: buildCoverUrl(cover),
      filePath: buildStreamUrl(song.id),
      ext: (song.suffix || 'mp3').toLowerCase(),
      year: song.year ? String(song.year) : null,
    },
  }
}
