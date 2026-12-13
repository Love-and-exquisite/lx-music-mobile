import { memo, useCallback, useEffect, useState } from 'react'
import { FlatList, Image, TextInput, TouchableOpacity, View, type ListRenderItem } from 'react-native'

import { setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import {
  buildCoverUrl,
  getAlbum,
  getAlbumList,
  getArtist,
  getArtists,
  getConfig,
  isConfigured,
  loadConfig,
  ping,
  saveConfig,
  toMusicInfo,
  type BydSyncAlbum,
  type BydSyncArtist,
  type BydSyncConfig,
  type BydSyncSong,
} from '@/core/bydsync'
import { LIST_IDS } from '@/config/constant'
import { useTheme } from '@/store/theme/hook'
import { useI18n, type Message } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { log } from '@/utils/log'
import { scaleSizeH } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Loading from '@/components/common/Loading'

const ITEM_HEIGHT = scaleSizeH(66)
const SONG_ITEM_HEIGHT = scaleSizeH(56)

type TabId = 'album' | 'artist'
const TABS: TabId[] = ['album', 'artist']
const TAB_LABEL: Record<TabId, keyof Message> = {
  album: 'server_music_tab_album',
  artist: 'server_music_tab_artist',
}

type DetailState =
  | { kind: 'none' }
  | { kind: 'album', album: BydSyncAlbum, songs: BydSyncSong[] }
  | { kind: 'artist', artist: BydSyncArtist, albums: BydSyncAlbum[] }

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()

  const [cfg, setCfg] = useState<BydSyncConfig>({ host: '', user: '', pass: '' })
  const [ready, setReady] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [tab, setTab] = useState<TabId>('album')
  const [albums, setAlbums] = useState<BydSyncAlbum[]>([])
  const [artists, setArtists] = useState<BydSyncArtist[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [detail, setDetail] = useState<DetailState>({ kind: 'none' })
  const [showForm, setShowForm] = useState(false)

  const loadTab = useCallback(async(nextTab: TabId, offset = 0) => {
    if (!isConfigured()) return
    if (offset === 0) setLoading(true)
    else setLoadingMore(true)
    try {
      if (nextTab == 'album') {
        const list = await getAlbumList('alphabeticalByName', 30, offset)
        setAlbums(prev => offset === 0 ? list : [...prev, ...list])
        setHasMore(list.length >= 30)
      } else {
        const list = await getArtists()
        setArtists(list)
        setHasMore(false)
      }
    } catch (err: any) {
      log.error(err?.stack ?? String(err))
      toast(t('server_music_connect_failed'), 'long')
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }, [t])

  const connect = useCallback(async(config: BydSyncConfig, silent = false) => {
    setConnecting(true)
    try {
      await saveConfig(config)
      if (!silent) {
        const version = await ping()
        toast(t('server_music_connected', { version }))
      } else {
        await ping()
      }
      setReady(true)
      setShowForm(false)
      setDetail({ kind: 'none' })
      setHasMore(true)
      await loadTab(tab, 0)
    } catch (err: any) {
      log.error(err?.stack ?? String(err))
      setReady(false)
      if (!silent) toast(t('server_music_connect_failed'), 'long')
    } finally {
      setConnecting(false)
    }
  }, [loadTab, t, tab])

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

  const playSongs = useCallback(async(songs: BydSyncSong[], album?: BydSyncAlbum | null) => {
    if (!songs.length) return
    try {
      const list = songs.map(song => toMusicInfo(song, album ?? null))
      await setTempList(LIST_IDS.TEMP, list as unknown as LX.Music.MusicInfoOnline[])
      await playList(LIST_IDS.TEMP, 0)
    } catch (err: any) {
      log.error(err?.stack ?? String(err))
      toast(t('server_music_play_failed'), 'long')
    }
  }, [t])

  const openAlbum = useCallback(async(album: BydSyncAlbum) => {
    setLoading(true)
    try {
      const res = await getAlbum(album.id)
      setDetail({ kind: 'album', album: { ...album, ...res.album }, songs: res.songs })
    } catch (err: any) {
      log.error(err?.stack ?? String(err))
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
    } catch (err: any) {
      log.error(err?.stack ?? String(err))
      toast(t('server_music_load_failed'), 'long')
    } finally {
      setLoading(false)
    }
  }, [t])

  const handleTabPress = useCallback((nextTab: TabId) => {
    setTab(nextTab)
    setDetail({ kind: 'none' })
    setHasMore(true)
    void loadTab(nextTab, 0)
  }, [loadTab])

  const handleBack = useCallback(() => {
    setDetail({ kind: 'none' })
  }, [])

  const renderAlbum: ListRenderItem<BydSyncAlbum> = useCallback(({ item }) => {
    const cover = buildCoverUrl(item.coverArt)
    const desc = [item.artist, item.songCount ? t('server_music_song_count', { count: item.songCount }) : ''].filter(Boolean).join(' · ')
    return (
      <TouchableOpacity style={styles.item} onPress={() => { void openAlbum(item) }}>
        {cover
          ? <Image source={{ uri: cover }} style={styles.cover} />
          : <View style={{ ...styles.cover, backgroundColor: theme['c-primary-alpha-200'], alignItems: 'center', justifyContent: 'center' }}><Text size={16} color={theme['c-350']}>{(item.name || '?').slice(0, 1)}</Text></View>}
        <View style={styles.itemContent}>
          <Text size={14} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
          <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{desc}</Text>
        </View>
        <Icon name="chevron-right" size={14} color={theme['c-350']} />
      </TouchableOpacity>
    )
  }, [openAlbum, t, theme])

  const renderArtist: ListRenderItem<BydSyncArtist> = useCallback(({ item }) => {
    return (
      <TouchableOpacity style={styles.item} onPress={() => { void openArtist(item) }}>
        <View style={{ ...styles.cover, backgroundColor: theme['c-primary-alpha-200'], alignItems: 'center', justifyContent: 'center' }}><Text size={16} color={theme['c-350']}>{(item.name || '?').slice(0, 1)}</Text></View>
        <View style={styles.itemContent}>
          <Text size={14} color={theme['c-font']} numberOfLines={1}>{item.name}</Text>
          <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{item.albumCount ? t('server_music_album_count', { count: item.albumCount }) : ''}</Text>
        </View>
        <Icon name="chevron-right" size={14} color={theme['c-350']} />
      </TouchableOpacity>
    )
  }, [openArtist, t, theme])

  const renderSong: ListRenderItem<BydSyncSong> = useCallback(({ item, index }) => {
    return (
      <TouchableOpacity style={styles.songItem} onPress={() => { void (detail.kind == 'album' ? playSongs([item], detail.album) : playSongs([item])) }}>
        <Text size={12} color={theme['c-350']} style={styles.songIndex}>{index + 1}</Text>
        <View style={styles.itemContent}>
          <Text size={14} color={theme['c-font']} numberOfLines={1}>{item.title}</Text>
          <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{item.artist ?? ''}</Text>
        </View>
        <Text size={11} color={theme['c-350']}>{typeof item.duration == 'number' ? `${Math.floor(item.duration / 60)}:${String(Math.floor(item.duration % 60)).padStart(2, '0')}` : ''}</Text>
      </TouchableOpacity>
    )
  }, [detail, playSongs, theme])

  const handleFormSave = useCallback(() => {
    if (!cfg.host.trim()) {
      toast(t('server_music_host_required'), 'long')
      return
    }
    void connect(cfg)
  }, [cfg, connect, t])

  const renderForm = () => {
    return (
      <View style={styles.form}>
        <Text size={12} color={theme['c-350']} style={styles.formTip}>{t('server_music_form_tip')}</Text>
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
          <TouchableOpacity style={{ ...styles.btn, backgroundColor: theme['c-primary'] }} onPress={handleFormSave} disabled={connecting}>
            <Text size={13} color={theme['c-primary-font']}>{connecting ? t('server_music_connecting') : t('server_music_connect')}</Text>
          </TouchableOpacity>
          {ready ? <TouchableOpacity style={{ ...styles.btn, backgroundColor: theme['c-primary-alpha-200'] }} onPress={() => { setShowForm(false) }}>
            <Text size={13} color={theme['c-font']}>{t('server_music_cancel')}</Text>
          </TouchableOpacity> : null}
        </View>
      </View>
    )
  }

  const renderHeader = () => {
    return (
      <View style={styles.header}>
        <View style={styles.headerTop}>
          {detail.kind != 'none'
            ? <TouchableOpacity style={styles.backBtn} onPress={handleBack}>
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
            <TouchableOpacity style={styles.iconBtn} onPress={() => { setShowForm(v => !v) }}>
              <Icon name="setting" size={16} color={theme['c-font-label']} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.iconBtn} onPress={() => { void loadTab(tab, 0) }}>
              <Icon name="available_updates" size={16} color={theme['c-font-label']} />
            </TouchableOpacity>
          </View>
        </View>
        {detail.kind == 'album'
          ? <View style={styles.detailHeader}>
            <View style={styles.itemContent}>
              <Text size={16} color={theme['c-font']} numberOfLines={1}>{detail.album.name}</Text>
              <Text size={11} color={theme['c-350']} numberOfLines={1}>{detail.album.artist ?? ''}</Text>
            </View>
            <TouchableOpacity style={{ ...styles.playAllBtn, backgroundColor: theme['c-primary-alpha-200'] }} onPress={() => { void playSongs(detail.songs, detail.album) }}>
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
            : null}
      </View>
    )
  }

  const renderBody = () => {
    if (showForm) return renderForm()
    if (!ready) return renderForm()
    if (loading) return <Loading style={styles.loading} />
    if (detail.kind == 'album') {
      return (
        <FlatList
          data={detail.songs}
          renderItem={renderSong}
          keyExtractor={item => String(item.id)}
          getItemLayout={(_, index) => ({ length: SONG_ITEM_HEIGHT, offset: SONG_ITEM_HEIGHT * index, index })}
          ListEmptyComponent={<Text size={13} color={theme['c-350']} style={styles.empty}>{t('server_music_empty')}</Text>}
        />
      )
    }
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
    if (tab == 'artist') {
      return (
        <FlatList
          data={artists}
          renderItem={renderArtist}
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
        onEndReached={() => {
          if (!hasMore || loadingMore) return
          void loadTab('album', albums.length)
        }}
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

const styles = createStyle({
  container: { flex: 1 },
  header: { paddingHorizontal: 12, paddingTop: 6 },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  iconBtn: { padding: 8 },
  tabs: { flexDirection: 'row', alignItems: 'center' },
  tab: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14, marginRight: 8 },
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
  songIndex: { width: 24 },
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
