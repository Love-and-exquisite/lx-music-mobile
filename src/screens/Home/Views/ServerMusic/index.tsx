import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, Image, TouchableOpacity, View, type ListRenderItem } from 'react-native'

import { setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import {
  buildCoverUrl,
  getAlbum,
  getAlbums,
  getArtist,
  getArtists,
  getConfig,
  getGenre,
  getGenres,
  getTracks,
  isConfigured,
  loadConfig,
  logError,
  onConfigChange,
  ping,
  toMusicInfo,
  type BydSyncAlbum,
  type BydSyncArtist,
  type BydSyncGenre,
  type BydSyncTrack,
} from '@/core/bydsync'
import { cacheSongsToLocal, isCacheSupported } from '@/core/bydsync/cache'
import { rescanLocalMusic } from '@/core/local'
import { LIST_IDS } from '@/config/constant'
import { useTheme } from '@/store/theme/hook'
import { useI18n, type Message } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Loading from '@/components/common/Loading'
import Button from '@/components/common/Button'
import { useHmiLayout } from '@/utils/hmi'
import { getContrastTextColor } from '@/utils/color'
import DjPanel from './DjPanel'

const PAGE_SIZE = 60

type TabId = 'dj' | 'song' | 'album' | 'artist' | 'genre'
const TABS: TabId[] = ['dj', 'song', 'album', 'artist', 'genre']
const TAB_LABEL: Record<TabId, keyof Message> = {
  dj: 'server_music_tab_dj',
  song: 'server_music_tab_song',
  album: 'server_music_tab_album',
  artist: 'server_music_tab_artist',
  genre: 'server_music_tab_genre',
}

type DetailState =
  | { kind: 'none' }
  | { kind: 'album', album: BydSyncAlbum, tracks: BydSyncTrack[] }
  | { kind: 'artist', artist: BydSyncArtist, tracks: BydSyncTrack[] }
  | { kind: 'genre', genre: BydSyncGenre, tracks: BydSyncTrack[] }

const formatDuration = (duration?: number) => {
  if (typeof duration != 'number' || !isFinite(duration)) return ''
  const total = Math.round(duration)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const hmi = useHmiLayout()
  const primaryTextColor = getContrastTextColor(theme['c-primary'])
  const itemHeight = hmi.isWide ? 72 : 66
  const songItemHeight = hmi.isWide ? 64 : 58
  const coverSize = hmi.isWide ? 50 : 44

  const [ready, setReady] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [hostConfigured, setHostConfigured] = useState(false)
  const [errMsg, setErrMsg] = useState('')
  const [tab, setTab] = useState<TabId>('song')
  const [songs, setSongs] = useState<BydSyncTrack[]>([])
  const [albums, setAlbums] = useState<BydSyncAlbum[]>([])
  const [artists, setArtists] = useState<BydSyncArtist[]>([])
  const [genres, setGenres] = useState<BydSyncGenre[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [detail, setDetail] = useState<DetailState>({ kind: 'none' })
  const [selected, setSelected] = useState<Record<number, BydSyncTrack>>({})
  const [caching, setCaching] = useState(false)
  const [djKey, setDjKey] = useState(0)
  const pageRef = useRef(1)
  const tabRef = useRef<TabId>('song')
  const loadingMoreRef = useRef(false)

  const selectedCount = Object.keys(selected).length
  const selectionMode = selectedCount > 0
  const toggleSelect = useCallback((item: BydSyncTrack) => {
    setSelected(prev => {
      const next = { ...prev }
      if (next[item.id]) delete next[item.id]
      else next[item.id] = item
      return next
    })
  }, [])
  const clearSelection = useCallback(() => { setSelected({}) }, [])
  const handleCacheSelected = useCallback(async() => {
    const list = Object.values(selected)
    if (!list.length || caching) return
    if (!isCacheSupported()) {
      toast(t('server_music_cache_unsupported'), 'long')
      return
    }
    setCaching(true)
    try {
      const res = await cacheSongsToLocal(list.map(track => toMusicInfo(track)))
      clearSelection()
      toast(t('server_music_cached_tip', { success: res.success, failed: res.failed }), 'long')
      if (res.success > 0) void rescanLocalMusic(true)
    } catch (err: any) {
      logError(err)
      toast(t('server_music_cache_failed'), 'long')
    } finally {
      setCaching(false)
    }
  }, [caching, clearSelection, selected, t])

  const loadList = useCallback(async(nextTab: TabId, page = 1, replace = true) => {
    if (!isConfigured()) return
    if (nextTab == 'dj') {
      setHasMore(false)
      return
    }
    if (replace) setLoading(true)
    else {
      if (loadingMoreRef.current) return
      loadingMoreRef.current = true
      setLoadingMore(true)
    }
    try {
      if (nextTab == 'song') {
        const res = await getTracks(page, PAGE_SIZE)
        setSongs(prev => replace ? res.items : [...prev, ...res.items])
        setHasMore(page * PAGE_SIZE < res.total)
      } else if (nextTab == 'album') {
        const res = await getAlbums(page, PAGE_SIZE)
        setAlbums(prev => replace ? res.items : [...prev, ...res.items])
        setHasMore(page * PAGE_SIZE < res.total)
      } else if (nextTab == 'artist') {
        const res = await getArtists(page, PAGE_SIZE)
        setArtists(prev => replace ? res.items : [...prev, ...res.items])
        setHasMore(page * PAGE_SIZE < res.total)
      } else {
        const list = await getGenres()
        setGenres(list)
        setHasMore(false)
      }
      pageRef.current = page
    } catch (err) {
      logError(err)
      toast(t('server_music_connect_failed'), 'long')
      setHasMore(false)
    } finally {
      if (!replace) loadingMoreRef.current = false
      setLoading(false)
      setLoadingMore(false)
    }
  }, [t])

  const playSongs = useCallback(async(list: BydSyncTrack[], index: number, album?: BydSyncAlbum | null) => {
    if (!list.length) return
    try {
      const musicList = list.map(song => toMusicInfo(song, album ?? null))
      await setTempList(LIST_IDS.TEMP, musicList as unknown as LX.Music.MusicInfoOnline[])
      await playList(LIST_IDS.TEMP, index)
    } catch (err) {
      logError(err)
      toast(t('server_music_play_failed'), 'long')
    }
  }, [t])

  const openAlbum = useCallback(async(album: BydSyncAlbum) => {
    setLoading(true)
    try {
      const res = await getAlbum(album.id)
      setDetail({ kind: 'album', album: { ...album, ...res.album }, tracks: res.tracks })
    } catch (err) {
      logError(err)
      toast(t('server_music_load_failed'), 'long')
    } finally {
      setLoading(false)
    }
  }, [t])

  const openArtist = useCallback(async(artist: BydSyncArtist) => {
    setLoading(true)
    try {
      const res = await getArtist(artist.id)
      setDetail({ kind: 'artist', artist: { ...artist, ...res.artist }, tracks: res.tracks })
    } catch (err) {
      logError(err)
      toast(t('server_music_load_failed'), 'long')
    } finally {
      setLoading(false)
    }
  }, [t])

  const openGenre = useCallback(async(genre: BydSyncGenre) => {
    setLoading(true)
    try {
      const res = await getGenre(genre.id)
      setDetail({ kind: 'genre', genre: { ...genre, ...res.genre }, tracks: res.tracks })
    } catch (err) {
      logError(err)
      toast(t('server_music_load_failed'), 'long')
    } finally {
      setLoading(false)
    }
  }, [t])

  /** 只用「设置 → 网络 → 服务端曲库」里的配置连接；失败时把原因显示出来。 */
  const applyConnection = useCallback(async(silent = false) => {
    setConnecting(true)
    setErrMsg('')
    try {
      const stored = await loadConfig()
      setHostConfigured(!!stored.host)
      if (!stored.host) {
        setReady(false)
        return
      }
      const version = await ping()
      setReady(true)
      setDetail({ kind: 'none' })
      if (!silent) toast(t('server_music_connected', { version }))
      await loadList(tabRef.current, 1, true)
    } catch (err: any) {
      logError(err)
      setReady(false)
      const rawMessage = err?.message ? String(err.message) : String(err)
      const message = rawMessage == 'REQUEST_TIMEOUT' ? t('server_music_timeout') : rawMessage
      setErrMsg(message)
      if (!silent) toast(`${t('server_music_connect_failed')}\n${message}`, 'long')
    } finally {
      setConnecting(false)
    }
  }, [loadList, t])

  useEffect(() => {
    void applyConnection(true)
    // 设置页保存配置后自动重连（设置页自己会提示结果，这里只在页面上显示状态）
    return onConfigChange(() => { void applyConnection(true) })
  }, [applyConnection])

  const handleTabPress = useCallback((nextTab: TabId) => {
    setTab(nextTab)
    tabRef.current = nextTab
    setDetail({ kind: 'none' })
    pageRef.current = 1
    if (nextTab == 'dj') {
      setLoading(false)
      setLoadingMore(false)
      setHasMore(false)
      return
    }
    setHasMore(true)
    void loadList(nextTab, 1, true)
  }, [loadList])

  const handleLoadMore = useCallback(() => {
    if (!hasMore || loading || loadingMore || loadingMoreRef.current || detail.kind != 'none') return
    void loadList(tab, pageRef.current + 1, false)
  }, [detail.kind, hasMore, loadList, loading, loadingMore, tab])

  const renderCover = (cover: string | undefined | null, fallback: string, size = coverSize) => {
    const uri = buildCoverUrl(cover)
    if (uri) return <Image source={{ uri }} style={{ ...styles.cover, width: size, height: size }} />
    return (
      <View style={{ ...styles.cover, width: size, height: size, backgroundColor: theme['c-primary-alpha-200'], alignItems: 'center', justifyContent: 'center' }}>
        <Text size={Math.round(size * 0.36)} color={theme['c-350']}>{(fallback || '?').slice(0, 1)}</Text>
      </View>
    )
  }

  const renderAlbum: ListRenderItem<BydSyncAlbum> = useCallback(({ item }) => {
    const desc = [item.artist, item.songCount ? t('server_music_song_count', { count: item.songCount }) : ''].filter(Boolean).join(' · ')
    return (
      <TouchableOpacity style={{ ...styles.item, height: itemHeight }} onPress={() => { void openAlbum(item) }}>
        {renderCover(item.cover, item.name)}
        <View style={styles.itemContent}>
          <Text size={hmi.isWide ? 17 : 15} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
          <Text size={12} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{desc}</Text>
        </View>
        <Icon name="chevron-right" rawSize={hmi.isWide ? 20 : 18} color={theme['c-350']} />
      </TouchableOpacity>
    )
  }, [coverSize, hmi.isWide, itemHeight, openAlbum, t, theme])

  const renderArtist: ListRenderItem<BydSyncArtist> = useCallback(({ item }) => {
    const desc = [item.albumCount ? t('server_music_album_count', { count: item.albumCount }) : '', item.songCount ? t('server_music_song_count', { count: item.songCount }) : ''].filter(Boolean).join(' · ')
    return (
      <TouchableOpacity style={{ ...styles.item, height: itemHeight }} onPress={() => { void openArtist(item) }}>
        {renderCover(item.cover, item.name)}
        <View style={styles.itemContent}>
          <Text size={hmi.isWide ? 17 : 15} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
          <Text size={12} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{desc}</Text>
        </View>
        <Icon name="chevron-right" rawSize={hmi.isWide ? 20 : 18} color={theme['c-350']} />
      </TouchableOpacity>
    )
  }, [coverSize, hmi.isWide, itemHeight, openArtist, t, theme])

  const renderGenre: ListRenderItem<BydSyncGenre> = useCallback(({ item }) => {
    return (
      <TouchableOpacity style={{ ...styles.item, height: itemHeight }} onPress={() => { void openGenre(item) }}>
        {renderCover(item.cover, item.name)}
        <View style={styles.itemContent}>
          <Text size={hmi.isWide ? 17 : 15} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
          <Text size={12} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{item.count ? t('server_music_song_count', { count: item.count }) : ''}</Text>
        </View>
        <Icon name="chevron-right" rawSize={hmi.isWide ? 20 : 18} color={theme['c-350']} />
      </TouchableOpacity>
    )
  }, [coverSize, hmi.isWide, itemHeight, openGenre, t, theme])

  const renderSongList = (list: BydSyncTrack[], album?: BydSyncAlbum | null, paging?: { onEndReached: () => void }) => {
    return (
      <FlatList
        data={list}
        renderItem={({ item, index }) => (
          <SongRow
            item={item}
            index={index}
            selected={!!selected[item.id]}
            selectionMode={selectionMode}
            onLongPress={() => { toggleSelect(item) }}
            onPress={() => {
              if (selectionMode) toggleSelect(item)
              else void playSongs(list, index, album)
            }}
          />
        )}
        keyExtractor={item => String(item.id)}
        getItemLayout={(_, index) => ({ length: songItemHeight, offset: songItemHeight * index, index })}
        onEndReached={paging?.onEndReached}
        onEndReachedThreshold={0.4}
        ListFooterComponent={paging && loadingMore ? <Loading style={styles.footerLoading} /> : null}
        ListEmptyComponent={<Text size={14} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
      />
    )
  }

  const renderHeader = () => {
    return (
      <View style={{ ...styles.header, paddingHorizontal: hmi.isWide ? 16 : 12 }}>
        <View style={styles.headerTop}>
          {detail.kind != 'none'
            ? <TouchableOpacity style={styles.backBtn} onPress={() => { setDetail({ kind: 'none' }) }}>
              <Icon name="chevron-left" rawSize={22} color={theme['c-font']} />
              <Text size={15} color={theme['c-font']}>{t('server_music_back')}</Text>
            </TouchableOpacity>
            : <View style={styles.tabs}>
              {TABS.map(id => (
                <TouchableOpacity
                  key={id}
                  style={{
                    ...styles.tab,
                    minHeight: hmi.isWide ? 42 : 38,
                    backgroundColor: tab == id ? theme['c-primary'] : 'transparent',
                  }}
                  onPress={() => { handleTabPress(id) }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: tab == id }}
                >
                  <Text size={hmi.isWide ? 15 : 14} color={tab == id ? primaryTextColor : theme['c-font']}>{t(TAB_LABEL[id])}</Text>
                </TouchableOpacity>
              ))}
            </View>}
          <View style={styles.headerActions}>
            {selectionMode
              ? <>
                <Text size={13} color={theme['c-350']} style={styles.selectedText}>{t('server_music_selected_count', { count: selectedCount })}</Text>
                <TouchableOpacity style={styles.iconBtn} onPress={() => { void handleCacheSelected() }}>
                  <Icon name="download-2" rawSize={22} color={theme['c-primary']} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.iconBtn} onPress={clearSelection}>
                  <Icon name="close" rawSize={22} color={theme['c-font-label']} />
                </TouchableOpacity>
              </>
              : <>
                <TouchableOpacity style={styles.iconBtn} onPress={() => {
                  setDetail({ kind: 'none' })
                  if (tab == 'dj') setDjKey(key => key + 1)
                  else void loadList(tab, 1, true)
                }}>
                  <Icon name="available_updates" rawSize={22} color={theme['c-font-label']} />
                </TouchableOpacity>
              </>}
          </View>
        </View>
        {detail.kind == 'album'
          ? <View style={styles.detailHeader}>
            <View style={styles.itemContent}>
              <Text size={hmi.isWide ? 18 : 16} color={theme['c-font']} numberOfLines={1}>{detail.album.name}</Text>
              <Text size={12} color={theme['c-350']} numberOfLines={1}>{[detail.album.artist, detail.album.year].filter(Boolean).join(' · ')}</Text>
            </View>
            <TouchableOpacity style={{ ...styles.playAllBtn, backgroundColor: theme['c-primary'] }} onPress={() => { void playSongs(detail.tracks, 0, detail.album) }}>
              <Icon name="play" rawSize={hmi.isWide ? 18 : 16} color={primaryTextColor} />
              <Text size={14} color={primaryTextColor} style={styles.playAllText}>{t('server_music_play_all')}</Text>
            </TouchableOpacity>
          </View>
          : detail.kind == 'artist'
            ? <View style={styles.detailHeader}>
              <View style={styles.itemContent}>
                <Text size={hmi.isWide ? 18 : 16} color={theme['c-font']} numberOfLines={1}>{detail.artist.name}</Text>
                <Text size={12} color={theme['c-350']} numberOfLines={1}>{t('server_music_song_count', { count: detail.tracks.length })}</Text>
              </View>
              <TouchableOpacity style={{ ...styles.playAllBtn, backgroundColor: theme['c-primary'] }} onPress={() => { void playSongs(detail.tracks, 0) }}>
                <Icon name="play" rawSize={hmi.isWide ? 18 : 16} color={primaryTextColor} />
                <Text size={14} color={primaryTextColor} style={styles.playAllText}>{t('server_music_play_all')}</Text>
              </TouchableOpacity>
            </View>
            : detail.kind == 'genre'
              ? <View style={styles.detailHeader}>
                <View style={styles.itemContent}>
                  <Text size={hmi.isWide ? 18 : 16} color={theme['c-font']} numberOfLines={1}>{detail.genre.name}</Text>
                  <Text size={12} color={theme['c-350']} numberOfLines={1}>{t('server_music_song_count', { count: detail.tracks.length })}</Text>
                </View>
                <TouchableOpacity style={{ ...styles.playAllBtn, backgroundColor: theme['c-primary'] }} onPress={() => { void playSongs(detail.tracks, 0) }}>
                  <Icon name="play" rawSize={hmi.isWide ? 18 : 16} color={primaryTextColor} />
                  <Text size={14} color={primaryTextColor} style={styles.playAllText}>{t('server_music_play_all')}</Text>
                </TouchableOpacity>
              </View>
              : null}
      </View>
    )
  }

  /** 服务器地址不在本页填写，只读设置里的配置；连不上时把原因摆出来并给个重试。 */
  const renderState = () => {
    return (
      <View style={styles.stateBox}>
        <Text size={14} color={theme['c-font-label']} style={styles.stateText}>{hostConfigured ? t('server_music_connect_failed') : t('server_music_need_config')}</Text>
        {hostConfigured && errMsg ? <Text size={12} color={theme['c-350']} style={styles.stateText}>{errMsg}</Text> : null}
        {hostConfigured
          ? <Button style={{ ...styles.retryBtn, backgroundColor: theme['c-primary'] }} onPress={() => { void applyConnection(false) }} disabled={connecting}>
            <Text size={15} color={primaryTextColor}>{connecting ? t('server_music_connecting') : t('server_music_retry')}</Text>
          </Button>
          : null}
      </View>
    )
  }

  const renderBody = () => {
    if (!ready) return connecting && !errMsg ? <Loading style={styles.loading} /> : renderState()
    if (tab == 'dj' && detail.kind == 'none') return <DjPanel key={djKey} onPlay={(list, index) => { void playSongs(list, index) }} />
    if (loading) return <Loading style={styles.loading} />
    if (detail.kind == 'album') return renderSongList(detail.tracks, detail.album)
    if (detail.kind == 'genre' || detail.kind == 'artist') return renderSongList(detail.tracks)
    if (tab == 'song') return renderSongList(songs, null, { onEndReached: handleLoadMore })
    if (tab == 'artist') {
      return (
        <FlatList
          data={artists}
          renderItem={renderArtist}
          keyExtractor={item => String(item.id)}
          getItemLayout={(_, index) => ({ length: itemHeight, offset: itemHeight * index, index })}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={loadingMore ? <Loading style={styles.footerLoading} /> : null}
          ListEmptyComponent={<Text size={14} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
        />
      )
    }
    if (tab == 'genre') {
      return (
        <FlatList
          data={genres}
          renderItem={renderGenre}
          keyExtractor={item => String(item.id)}
          getItemLayout={(_, index) => ({ length: itemHeight, offset: itemHeight * index, index })}
          ListEmptyComponent={<Text size={14} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
        />
      )
    }
    return (
      <FlatList
        data={albums}
        renderItem={renderAlbum}
        keyExtractor={item => String(item.id)}
        getItemLayout={(_, index) => ({ length: itemHeight, offset: itemHeight * index, index })}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <Loading style={styles.footerLoading} /> : null}
        ListEmptyComponent={<Text size={14} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
      />
    )
  }

  return (
    <View style={styles.container}>
      {renderHeader()}
      {ready
        ? <Text size={12} color={theme['c-350']} numberOfLines={1} style={styles.hostLine}>{getConfig().host}</Text>
        : null}
      <View style={styles.body}>{renderBody()}</View>
    </View>
  )
})

const SongRow = memo(({ item, index, selected, selectionMode, onPress, onLongPress }: {
  item: BydSyncTrack
  index: number
  selected: boolean
  selectionMode: boolean
  onPress: () => void
  onLongPress: () => void
}) => {
  const theme = useTheme()
  const hmi = useHmiLayout()
  const coverSize = hmi.isWide ? 44 : 36
  const cover = buildCoverUrl(item.cover)
  return (
    <TouchableOpacity style={{ ...styles.songItem, height: hmi.isWide ? 64 : 58 }} onPress={onPress} onLongPress={onLongPress} delayLongPress={350}>
      {selectionMode
        ? <Icon name={selected ? 'checkbox-marked' : 'checkbox-blank-outline'} rawSize={22} color={selected ? theme['c-primary'] : theme['c-350']} style={styles.songCheck} />
        : <Text size={13} color={theme['c-350']} style={styles.songIndex}>{index + 1}</Text>}
      {cover
        ? <Image source={{ uri: cover }} style={{ ...styles.songCover, width: coverSize, height: coverSize }} />
        : <View style={{ ...styles.songCover, width: coverSize, height: coverSize, backgroundColor: theme['c-primary-alpha-200'] }} />}
      <View style={styles.songContent}>
        <Text size={hmi.isWide ? 16 : 15} color={theme['c-font']} numberOfLines={1}>{item.title}</Text>
        <Text size={12} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{item.artist ?? ''}</Text>
      </View>
      <Text size={12} color={theme['c-350']}>{formatDuration(item.duration)}</Text>
    </TouchableOpacity>
  )
})

const styles = createStyle({
  container: { flex: 1 },
  header: { paddingHorizontal: 12, paddingTop: 8 },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  selectedText: { marginRight: 4 },
  iconBtn: { padding: 12, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  tab: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, marginRight: 8, marginBottom: 4, justifyContent: 'center' },
  backBtn: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingVertical: 10, paddingRight: 12 },
  detailHeader: { flexDirection: 'row', alignItems: 'center', paddingTop: 8, paddingBottom: 4 },
  playAllBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, minHeight: 40, borderRadius: 20 },
  playAllText: { marginLeft: 4 },
  hostLine: { paddingHorizontal: 14, paddingTop: 2 },
  body: { flex: 1, marginTop: 4 },
  item: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  itemContent: { flex: 1, justifyContent: 'center', marginLeft: 12 },
  itemDesc: { marginTop: 2 },
  cover: { width: 44, height: 44, borderRadius: 8 },
  songItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  songIndex: { width: 28 },
  songCheck: { width: 28 },
  songCover: { borderRadius: 6 },
  songContent: { flex: 1, justifyContent: 'center', marginLeft: 12 },
  empty: { textAlign: 'center', marginTop: 48 },
  loading: { marginTop: 40 },
  footerLoading: { marginVertical: 12 },
  stateBox: { paddingHorizontal: 24, paddingTop: 48, alignItems: 'center' },
  stateText: { textAlign: 'center', lineHeight: 20, marginBottom: 12 },
  retryBtn: { paddingHorizontal: 26, paddingVertical: 12, borderRadius: 24 },
})
