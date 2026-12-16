import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, Image, TextInput, TouchableOpacity, View, type ListRenderItem } from 'react-native'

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
  ping,
  saveConfig,
  toMusicInfo,
  type BydSyncAlbum,
  type BydSyncArtist,
  type BydSyncConfig,
  type BydSyncGenre,
  type BydSyncTrack,
} from '@/core/bydsync'
import { cacheSongsToLocal, isCacheSupported } from '@/core/bydsync/cache'
import { rescanLocalMusic } from '@/core/local'
import { LIST_IDS } from '@/config/constant'
import { useTheme } from '@/store/theme/hook'
import { useI18n, type Message } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Loading from '@/components/common/Loading'

const ITEM_HEIGHT = scaleSizeH(66)
const SONG_ITEM_HEIGHT = scaleSizeH(56)
const PAGE_SIZE = 60

type TabId = 'song' | 'album' | 'artist' | 'genre'
const TABS: TabId[] = ['song', 'album', 'artist', 'genre']
const TAB_LABEL: Record<TabId, keyof Message> = {
  song: 'server_music_tab_song',
  album: 'server_music_tab_album',
  artist: 'server_music_tab_artist',
  genre: 'server_music_tab_genre',
}

type DetailState =
  | { kind: 'none' }
  | { kind: 'album', album: BydSyncAlbum, tracks: BydSyncTrack[] }
  | { kind: 'artist', artist: BydSyncArtist, albums: BydSyncAlbum[] }
  | { kind: 'genre', genre: BydSyncGenre, tracks: BydSyncTrack[] }

const formatDuration = (duration?: number) => {
  if (typeof duration != 'number' || !isFinite(duration)) return ''
  const total = Math.round(duration)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()

  const [cfg, setCfg] = useState<BydSyncConfig>({ host: '', user: '', pass: '' })
  const [ready, setReady] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [tab, setTab] = useState<TabId>('song')
  const [songs, setSongs] = useState<BydSyncTrack[]>([])
  const [albums, setAlbums] = useState<BydSyncAlbum[]>([])
  const [artists, setArtists] = useState<BydSyncArtist[]>([])
  const [genres, setGenres] = useState<BydSyncGenre[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [detail, setDetail] = useState<DetailState>({ kind: 'none' })
  const [showForm, setShowForm] = useState(false)
  const [selected, setSelected] = useState<Record<number, BydSyncTrack>>({})
  const [caching, setCaching] = useState(false)
  const pageRef = useRef(1)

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
    if (replace) setLoading(true)
    else setLoadingMore(true)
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
      setLoading(false)
      setLoadingMore(false)
    }
  }, [t])

  const connect = useCallback(async(config: BydSyncConfig, silent = false) => {
    setConnecting(true)
    try {
      await saveConfig(config)
      const version = await ping()
      setReady(true)
      setShowForm(false)
      setDetail({ kind: 'none' })
      if (!silent) toast(t('server_music_connected', { version }))
      await loadList(tab, 1, true)
    } catch (err) {
      logError(err)
      setReady(false)
      if (!silent) toast(t('server_music_connect_failed'), 'long')
    } finally {
      setConnecting(false)
    }
  }, [loadList, t, tab])

  useEffect(() => {
    void (async() => {
      const stored = await loadConfig()
      setCfg(stored)
      if (stored.host) {
        await connect(stored, true)
      } else {
        setShowForm(true)
      }
    })()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
      setDetail({ kind: 'artist', artist: { ...artist, ...res.artist }, albums: res.albums })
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

  const handleTabPress = useCallback((nextTab: TabId) => {
    setTab(nextTab)
    setDetail({ kind: 'none' })
    setHasMore(true)
    pageRef.current = 1
    void loadList(nextTab, 1, true)
  }, [loadList])

  const handleLoadMore = useCallback(() => {
    if (!hasMore || loadingMore || detail.kind != 'none') return
    void loadList(tab, pageRef.current + 1, false)
  }, [detail.kind, hasMore, loadList, loadingMore, tab])

  const renderCover = (cover: string | undefined | null, fallback: string) => {
    const uri = buildCoverUrl(cover)
    if (uri) return <Image source={{ uri }} style={styles.cover} />
    return (
      <View style={{ ...styles.cover, backgroundColor: theme['c-primary-alpha-200'], alignItems: 'center', justifyContent: 'center' }}>
        <Text size={16} color={theme['c-350']}>{(fallback || '?').slice(0, 1)}</Text>
      </View>
    )
  }

  const renderAlbum: ListRenderItem<BydSyncAlbum> = useCallback(({ item }) => {
    const desc = [item.artist, item.songCount ? t('server_music_song_count', { count: item.songCount }) : ''].filter(Boolean).join(' · ')
    return (
      <TouchableOpacity style={styles.item} onPress={() => { void openAlbum(item) }}>
        {renderCover(item.cover, item.name)}
        <View style={styles.itemContent}>
          <Text size={14} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
          <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{desc}</Text>
        </View>
        <Icon name="chevron-right" size={14} color={theme['c-350']} />
      </TouchableOpacity>
    )
  }, [openAlbum, t, theme])

  const renderArtist: ListRenderItem<BydSyncArtist> = useCallback(({ item }) => {
    const desc = [item.albumCount ? t('server_music_album_count', { count: item.albumCount }) : '', item.songCount ? t('server_music_song_count', { count: item.songCount }) : ''].filter(Boolean).join(' · ')
    return (
      <TouchableOpacity style={styles.item} onPress={() => { void openArtist(item) }}>
        {renderCover(item.cover, item.name)}
        <View style={styles.itemContent}>
          <Text size={14} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
          <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{desc}</Text>
        </View>
        <Icon name="chevron-right" size={14} color={theme['c-350']} />
      </TouchableOpacity>
    )
  }, [openArtist, t, theme])

  const renderGenre: ListRenderItem<BydSyncGenre> = useCallback(({ item }) => {
    return (
      <TouchableOpacity style={styles.item} onPress={() => { void openGenre(item) }}>
        {renderCover(item.cover, item.name)}
        <View style={styles.itemContent}>
          <Text size={14} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
          <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{item.count ? t('server_music_song_count', { count: item.count }) : ''}</Text>
        </View>
        <Icon name="chevron-right" size={14} color={theme['c-350']} />
      </TouchableOpacity>
    )
  }, [openGenre, t, theme])

  const renderSongList = (list: BydSyncTrack[], album?: BydSyncAlbum | null) => {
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
        getItemLayout={(_, index) => ({ length: SONG_ITEM_HEIGHT, offset: SONG_ITEM_HEIGHT * index, index })}
        ListEmptyComponent={<Text size={13} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
      />
    )
  }

  const renderHeader = () => {
    return (
      <View style={styles.header}>
        <View style={styles.headerTop}>
          {detail.kind != 'none'
            ? <TouchableOpacity style={styles.backBtn} onPress={() => { setDetail({ kind: 'none' }) }}>
              <Icon name="chevron-left" size={18} color={theme['c-font']} />
              <Text size={13} color={theme['c-font']}>{t('server_music_back')}</Text>
            </TouchableOpacity>
            : <View style={styles.tabs}>
              {TABS.map(id => (
                <TouchableOpacity key={id} style={{ ...styles.tab, backgroundColor: tab == id ? theme['c-primary-alpha-200'] : 'transparent' }} onPress={() => { handleTabPress(id) }}>
                  <Text size={13} color={tab == id ? theme['c-primary'] : theme['c-font-label']}>{t(TAB_LABEL[id])}</Text>
                </TouchableOpacity>
              ))}
            </View>}
          <View style={styles.headerActions}>
            {selectionMode
              ? <>
                <Text size={12} color={theme['c-350']} style={styles.selectedText}>{t('server_music_selected_count', { count: selectedCount })}</Text>
                <TouchableOpacity style={styles.iconBtn} onPress={() => { void handleCacheSelected() }}>
                  <Icon name="download-2" size={17} color={theme['c-primary']} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.iconBtn} onPress={clearSelection}>
                  <Icon name="close" size={17} color={theme['c-font-label']} />
                </TouchableOpacity>
              </>
              : <>
                <TouchableOpacity style={styles.iconBtn} onPress={() => { setShowForm(v => !v) }}>
                  <Icon name="setting" size={16} color={theme['c-font-label']} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.iconBtn} onPress={() => { setDetail({ kind: 'none' }); void loadList(tab, 1, true) }}>
                  <Icon name="available_updates" size={16} color={theme['c-font-label']} />
                </TouchableOpacity>
              </>}
          </View>
        </View>
        {detail.kind == 'album'
          ? <View style={styles.detailHeader}>
            <View style={styles.itemContent}>
              <Text size={16} color={theme['c-font']} numberOfLines={1}>{detail.album.name}</Text>
              <Text size={11} color={theme['c-350']} numberOfLines={1}>{[detail.album.artist, detail.album.year].filter(Boolean).join(' · ')}</Text>
            </View>
            <TouchableOpacity style={{ ...styles.playAllBtn, backgroundColor: theme['c-primary-alpha-200'] }} onPress={() => { void playSongs(detail.tracks, 0, detail.album) }}>
              <Icon name="play" size={14} color={theme['c-primary']} />
              <Text size={13} color={theme['c-primary']} style={styles.playAllText}>{t('server_music_play_all')}</Text>
            </TouchableOpacity>
          </View>
          : detail.kind == 'artist'
            ? <View style={styles.detailHeader}>
              <View style={styles.itemContent}>
                <Text size={16} color={theme['c-font']} numberOfLines={1}>{detail.artist.name}</Text>
                <Text size={11} color={theme['c-350']} numberOfLines={1}>{t('server_music_album_count', { count: detail.albums.length })}</Text>
              </View>
            </View>
            : detail.kind == 'genre'
              ? <View style={styles.detailHeader}>
                <View style={styles.itemContent}>
                  <Text size={16} color={theme['c-font']} numberOfLines={1}>{detail.genre.name}</Text>
                  <Text size={11} color={theme['c-350']} numberOfLines={1}>{t('server_music_song_count', { count: detail.tracks.length })}</Text>
                </View>
                <TouchableOpacity style={{ ...styles.playAllBtn, backgroundColor: theme['c-primary-alpha-200'] }} onPress={() => { void playSongs(detail.tracks, 0) }}>
                  <Icon name="play" size={14} color={theme['c-primary']} />
                  <Text size={13} color={theme['c-primary']} style={styles.playAllText}>{t('server_music_play_all')}</Text>
                </TouchableOpacity>
              </View>
              : null}
      </View>
    )
  }

  const renderForm = () => {
    return (
      <View style={styles.form}>
        <Text size={12} color={theme['c-350']} style={styles.formTip}>{t('server_music_form_tip')}</Text>
        <Text size={11} color={theme['c-350']} style={styles.formTip}>{t('server_music_form_tip_settings')}</Text>
        <View style={styles.field}>
          <Text size={12} color={theme['c-350']} style={styles.fieldLabel}>{t('server_music_host')}</Text>
          <TextInput
            value={cfg.host}
            onChangeText={host => { setCfg(prev => ({ ...prev, host })) }}
            placeholder="http://10.168.3.150:8001"
            placeholderTextColor={theme['c-350']}
            style={{ ...styles.input, color: theme['c-font'], borderColor: theme['c-350'] }}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <View style={styles.field}>
          <Text size={12} color={theme['c-350']} style={styles.fieldLabel}>{t('server_music_user')}</Text>
          <TextInput
            value={cfg.user}
            onChangeText={user => { setCfg(prev => ({ ...prev, user })) }}
            placeholder="admin"
            placeholderTextColor={theme['c-350']}
            style={{ ...styles.input, color: theme['c-font'], borderColor: theme['c-350'] }}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <View style={styles.field}>
          <Text size={12} color={theme['c-350']} style={styles.fieldLabel}>{t('server_music_pass')}</Text>
          <TextInput
            value={cfg.pass}
            onChangeText={pass => { setCfg(prev => ({ ...prev, pass })) }}
            placeholder=""
            placeholderTextColor={theme['c-350']}
            style={{ ...styles.input, color: theme['c-font'], borderColor: theme['c-350'] }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <View style={styles.formActions}>
          <TouchableOpacity
            style={{ ...styles.btn, backgroundColor: theme['c-primary'] }}
            onPress={() => {
              if (!cfg.host.trim()) {
                toast(t('server_music_host_required'), 'long')
                return
              }
              void connect(cfg)
            }}
            disabled={connecting}
          >
            <Text size={13} color={theme['c-primary-font']}>{connecting ? t('server_music_connecting') : t('server_music_connect')}</Text>
          </TouchableOpacity>
          {ready ? <TouchableOpacity style={{ ...styles.btn, backgroundColor: theme['c-primary-alpha-200'] }} onPress={() => { setShowForm(false) }}>
            <Text size={13} color={theme['c-font']}>{t('server_music_cancel')}</Text>
          </TouchableOpacity> : null}
        </View>
      </View>
    )
  }

  const renderBody = () => {
    if (showForm || !ready) return renderForm()
    if (loading) return <Loading style={styles.loading} />
    if (detail.kind == 'album') return renderSongList(detail.tracks, detail.album)
    if (detail.kind == 'genre') return renderSongList(detail.tracks)
    if (detail.kind == 'artist') {
      return (
        <FlatList
          data={detail.albums}
          renderItem={renderAlbum}
          keyExtractor={item => String(item.id)}
          getItemLayout={(_, index) => ({ length: ITEM_HEIGHT, offset: ITEM_HEIGHT * index, index })}
          ListEmptyComponent={<Text size={13} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
        />
      )
    }
    if (tab == 'song') return renderSongList(songs)
    if (tab == 'artist') {
      return (
        <FlatList
          data={artists}
          renderItem={renderArtist}
          keyExtractor={item => String(item.id)}
          getItemLayout={(_, index) => ({ length: ITEM_HEIGHT, offset: ITEM_HEIGHT * index, index })}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={loadingMore ? <Loading style={styles.footerLoading} /> : null}
          ListEmptyComponent={<Text size={13} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
        />
      )
    }
    if (tab == 'genre') {
      return (
        <FlatList
          data={genres}
          renderItem={renderGenre}
          keyExtractor={item => String(item.id)}
          getItemLayout={(_, index) => ({ length: ITEM_HEIGHT, offset: ITEM_HEIGHT * index, index })}
          ListEmptyComponent={<Text size={13} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
        />
      )
    }
    return (
      <FlatList
        data={albums}
        renderItem={renderAlbum}
        keyExtractor={item => String(item.id)}
        getItemLayout={(_, index) => ({ length: ITEM_HEIGHT, offset: ITEM_HEIGHT * index, index })}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <Loading style={styles.footerLoading} /> : null}
        ListEmptyComponent={<Text size={13} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
      />
    )
  }

  const current = getConfig()

  return (
    <View style={styles.container}>
      {renderHeader()}
      {ready && !showForm
        ? <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.hostLine}>{current.host}</Text>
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
  const cover = buildCoverUrl(item.cover)
  return (
    <TouchableOpacity style={styles.songItem} onPress={onPress} onLongPress={onLongPress} delayLongPress={350}>
      {selectionMode
        ? <Icon name={selected ? 'checkbox-marked' : 'checkbox-blank-outline'} size={18} color={selected ? theme['c-primary'] : theme['c-350']} style={styles.songCheck} />
        : <Text size={12} color={theme['c-350']} style={styles.songIndex}>{index + 1}</Text>}
      {cover
        ? <Image source={{ uri: cover }} style={styles.songCover} />
        : <View style={{ ...styles.songCover, backgroundColor: theme['c-primary-alpha-200'] }} />}
      <View style={styles.songContent}>
        <Text size={14} color={theme['c-font']} numberOfLines={1}>{item.title}</Text>
        <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{item.artist ?? ''}</Text>
      </View>
      <Text size={11} color={theme['c-350']}>{formatDuration(item.duration)}</Text>
    </TouchableOpacity>
  )
})

const styles = createStyle({
  container: { flex: 1 },
  header: { paddingHorizontal: 12, paddingTop: 6 },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  selectedText: { marginRight: 4 },
  iconBtn: { padding: 8 },
  tabs: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  tab: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, marginRight: 8, marginBottom: 4 },
  backBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingRight: 12 },
  detailHeader: { flexDirection: 'row', alignItems: 'center', paddingTop: 6 },
  playAllBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16 },
  playAllText: { marginLeft: 4 },
  hostLine: { paddingHorizontal: 14, paddingTop: 2 },
  body: { flex: 1, marginTop: 4 },
  item: { height: ITEM_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  itemContent: { flex: 1, justifyContent: 'center', marginLeft: 10 },
  itemDesc: { marginTop: 2 },
  cover: { width: 44, height: 44, borderRadius: 8 },
  songItem: { height: SONG_ITEM_HEIGHT, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  songIndex: { width: 22 },
  songCheck: { width: 22 },
  songCover: { width: 36, height: 36, borderRadius: 6 },
  songContent: { flex: 1, justifyContent: 'center', marginLeft: 10 },
  empty: { textAlign: 'center', marginTop: 40 },
  loading: { marginTop: 40 },
  footerLoading: { marginVertical: 12 },
  form: { paddingHorizontal: 18, paddingTop: 10 },
  formTip: { marginBottom: 14, lineHeight: 18 },
  field: { marginBottom: 12 },
  fieldLabel: { marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  formActions: { flexDirection: 'row', marginTop: 6 },
  btn: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 18, marginRight: 10 },
})
