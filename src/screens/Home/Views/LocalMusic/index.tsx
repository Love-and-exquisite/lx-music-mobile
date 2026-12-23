import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { FlatList, Image, TouchableOpacity, View, type ListRenderItem } from 'react-native'

import { getListMusics, setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import { rescanLocalMusic, selectLocalMusicFolder } from '@/core/local'
import {
  buildGroups,
  GROUP_PAGE_SIZE,
  GROUP_SONG_PAGE_SIZE,
  type GroupDimension,
  type MusicGroup,
} from '@/core/local/group'
import { LOCAL_LIST_ID, LIST_IDS } from '@/config/constant'
import { useLocalScanProgress, type LocalScanProgress } from '@/core/local/progress'
import { useListFetching } from '@/store/list/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n, type Message } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { log } from '@/utils/log'
import { scaleSizeH } from '@/utils/pixelRatio'
import { readPic } from '@/utils/localMediaMetadata'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Loading from '@/components/common/Loading'
import { isExtraTagSupported } from '@/utils/localTags'
import { useHmiLayout } from '@/utils/hmi'
import { getContrastTextColor } from '@/utils/color'

/** 曲库页签：音乐（按歌名排序的平铺列表）+ 四个分组维度 */
type LibraryTab = 'song' | GroupDimension
const TAB_ORDER: LibraryTab[] = ['song', 'artist', 'composer', 'album', 'year']
const TAB_LABEL_KEY: Record<LibraryTab, keyof Message> = {
  song: 'local_music_group_song',
  artist: 'local_music_group_artist',
  composer: 'local_music_group_composer',
  album: 'local_music_group_album',
  year: 'local_music_group_year',
}
const UNKNOWN_LABEL_KEY: keyof Message = 'local_music_ungrouped'

/** 内嵌封面的路径缓存：同一首歌只读一次，避免滚动时反复解压 */
const artworkCache = new Map<string, string | null>()
const artworkPending = new Map<string, Promise<string | null>>()

const loadArtwork = (filePath: string) => {
  const cached = artworkCache.get(filePath)
  if (cached !== undefined) return Promise.resolve(cached)
  let task = artworkPending.get(filePath)
  if (!task) {
    task = readPic(filePath)
      .then(path => (path ? (path.startsWith('/') ? `file://${path}` : path) : null))
      .catch(() => null)
      .then((uri) => {
        artworkCache.set(filePath, uri)
        artworkPending.delete(filePath)
        return uri
      })
    artworkPending.set(filePath, task)
  }
  return task
}

const useArtwork = (filePath?: string) => {
  const [uri, setUri] = useState<string | null>(() => (filePath ? artworkCache.get(filePath) ?? null : null))
  useEffect(() => {
    let isUnmounted = false
    if (!filePath) {
      setUri(null)
      return
    }
    const cached = artworkCache.get(filePath)
    if (cached !== undefined) {
      setUri(cached)
      return
    }
    void loadArtwork(filePath).then((res) => {
      if (!isUnmounted) setUri(res)
    })
    return () => { isUnmounted = true }
  }, [filePath])
  return uri
}

/** 加载本地音乐列表，列表被扫描覆盖时自动刷新 */
const useLocalMusics = () => {
  const [musics, setMusics] = useState<LX.Music.MusicInfoLocal[]>([])

  useEffect(() => {
    let isUnmounted = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = () => {
      void getListMusics(LOCAL_LIST_ID).then((list) => {
        if (isUnmounted) return
        setMusics(list as LX.Music.MusicInfoLocal[])
      })
    }
    // 扫描期间列表会以约 0.8s 一次渐进刷新，这里再做一次合并，避免频繁重算分组
    const scheduleLoad = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        load()
      }, 300)
    }
    const handleMusicUpdate = (ids: string[]) => {
      if (ids.includes(LOCAL_LIST_ID)) scheduleLoad()
    }
    const handleFetching = () => { load() }

    global.app_event.on('myListMusicUpdate', handleMusicUpdate)
    global.state_event.on('fetchingListStatusUpdated', handleFetching)
    load()

    return () => {
      isUnmounted = true
      if (timer) clearTimeout(timer)
      global.app_event.off('myListMusicUpdate', handleMusicUpdate)
      global.state_event.off('fetchingListStatusUpdated', handleFetching)
    }
  }, [])

  return musics
}

const GroupItem = memo(({ item, onPress }: {
  item: MusicGroup
  onPress: (item: MusicGroup) => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  const hmi = useHmiLayout()
  const itemHeight = hmi.isWide ? 72 : 66
  const coverSize = hmi.isWide ? 48 : 42
  // 分组用组内第一首歌的封面：专辑维度就是专辑封面，艺人/作曲人维度就是该歌手/作曲人的代表封面
  const artwork = useArtwork(item.musics[0]?.meta?.filePath)

  return (
    <TouchableOpacity style={{ ...styles.item, height: itemHeight }} onPress={() => { onPress(item) }}>
      <Cover uri={artwork} size={coverSize} />
      <View style={styles.itemContent}>
        <Text size={hmi.isWide ? 16 : 15} numberOfLines={1}>{item.title}</Text>
        <Text size={12} color={theme['c-350']} style={styles.itemDesc}>
          {t('local_music_group_count', { count: item.musics.length })}
        </Text>
      </View>
      <Icon name="chevron-right" rawSize={hmi.isWide ? 18 : 16} color={theme['c-350']} />
    </TouchableOpacity>
  )
})

const Cover = memo(({ uri, size }: { uri: string | null, size: number }) => {
  const theme = useTheme()
  if (uri) {
    return <Image source={{ uri }} style={{ ...styles.cover, width: size, height: size }} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
  }
  return (
    <View style={{ ...styles.cover, width: size, height: size, backgroundColor: theme['c-primary-alpha-200'], alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="album" rawSize={Math.round(size * 0.45)} color={theme['c-350']} />
    </View>
  )
})

const SongItem = memo(({ item, index, onPress }: {
  item: LX.Music.MusicInfoLocal
  index: number
  onPress: (index: number) => void
}) => {
  const theme = useTheme()
  const hmi = useHmiLayout()
  const itemHeight = hmi.isWide ? 64 : 58
  const coverSize = hmi.isWide ? 48 : 42
  const artwork = useArtwork(item.meta?.filePath)

  const singer = item.singer?.trim()
  const composer = item.meta?.composer?.trim()
  // 第二行展示 ID3 里的艺人 / 作曲人
  const subTitle = [singer, composer ? `作曲: ${composer}` : ''].filter(Boolean).join(' · ') || '-'

  return (
    <TouchableOpacity style={{ ...styles.item, height: itemHeight }} onPress={() => { onPress(index) }}>
      <Text size={13} color={theme['c-350']} style={styles.songIndex}>{index + 1}</Text>
      <Cover uri={artwork} size={coverSize} />
      <View style={styles.itemContent}>
        <Text size={hmi.isWide ? 16 : 15} numberOfLines={1}>{item.name}</Text>
        <Text size={12} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>{subTitle}</Text>
      </View>
      <View style={styles.songRight}>
        <Text size={12} color={theme['c-350']}>{item.interval ?? ''}</Text>
        <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>
          {[item.meta?.albumName, item.meta?.year].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </TouchableOpacity>
  )
})

/** 底部「上拉加载更多」提示 */
const LoadMoreFooter = memo(({ hasMore, loaded, total }: {
  hasMore: boolean
  loaded: number
  total: number
}) => {
  const theme = useTheme()
  const t = useI18n()
  if (!total) return null

  return (
    <View style={styles.footer}>
      {hasMore
        ? <Text size={11} color={theme['c-350']}>{t('local_music_load_more', { loaded, total })}</Text>
        : <Text size={11} color={theme['c-350']}>{t('local_music_all_loaded')}</Text>}
    </View>
  )
})

/** 扫描/读取进度面板 */
const ScanProgressPanel = memo(({ progress }: { progress: LocalScanProgress }) => {
  const theme = useTheme()
  const t = useI18n()
  if (progress.phase == 'idle') return null

  const isScanningDir = progress.phase == 'scanning'
  const percent = progress.total ? Math.min(1, Math.max(0, progress.done / progress.total)) : 0

  return (
    <View style={styles.progressPanel}>
      <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
        {isScanningDir
          ? t('local_music_scan_scanning', { found: progress.found, dirs: progress.dirs })
          : t('local_music_scan_reading', { done: progress.done, total: progress.total })}
      </Text>
      {isScanningDir
        ? progress.currentDir
          ? <Text size={10} color={theme['c-350']} numberOfLines={1} style={styles.progressDesc}>{progress.currentDir}</Text>
          : null
        : (
          <View style={styles.progressBar}>
            <View style={{ ...styles.progressBarInner, flex: Math.max(percent, 0.002), backgroundColor: theme['c-primary'] }} />
            <View style={{ flex: Math.max(1 - percent, 0.002) }} />
          </View>
          )}
      {progress.failed
        ? <Text size={10} color={theme['c-350']} style={styles.progressDesc}>{t('local_music_scan_failed_count', { failed: progress.failed })}</Text>
        : null}
    </View>
  )
})

export default () => {
  const theme = useTheme()
  const t = useI18n()
  const hmi = useHmiLayout()
  const primaryTextColor = getContrastTextColor(theme['c-primary'])
  const groupItemHeight = hmi.isWide ? 72 : 66
  const songItemHeight = hmi.isWide ? 64 : 58
  const musics = useLocalMusics()
  const fetching = useListFetching(LOCAL_LIST_ID)
  const scanProgress = useLocalScanProgress()

  const [tab, setTab] = useState<LibraryTab>('song')
  // 下拉分页：只渲染前 N 个分组 / 前 N 首歌，滚动到底部再追加
  const [visibleGroupCount, setVisibleGroupCount] = useState(GROUP_PAGE_SIZE)
  const [activeGroupKey, setActiveGroupKey] = useState<string | null>(null)
  const [visibleSongCount, setVisibleSongCount] = useState(GROUP_SONG_PAGE_SIZE)

  // 「音乐」页签：按歌名排序的平铺列表
  const sortedSongs = useMemo(() => {
    return [...musics].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
  }, [musics])

  const groups = useMemo(
    () => tab === 'song' ? [] : buildGroups(musics, tab, t(UNKNOWN_LABEL_KEY)),
    [musics, tab, t],
  )

  // 切换页签时回到顶部并退出分组详情
  useEffect(() => {
    setVisibleGroupCount(GROUP_PAGE_SIZE)
    setActiveGroupKey(null)
    setVisibleSongCount(GROUP_SONG_PAGE_SIZE)
  }, [tab])

  const activeGroup = useMemo(
    () => tab === 'song' ? null : (groups.find(group => group.key === activeGroupKey) ?? null),
    [groups, activeGroupKey, tab],
  )

  const visibleGroups = useMemo(
    () => visibleGroupCount >= groups.length ? groups : groups.slice(0, visibleGroupCount),
    [groups, visibleGroupCount],
  )

  // 当前正在展示的歌曲全集：平铺模式是全部歌曲，分组模式是选中分组
  const songList = useMemo(
    () => {
      if (tab === 'song') return sortedSongs
      return [...(activeGroup?.musics ?? [])].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
    },
    [tab, sortedSongs, activeGroup],
  )

  const visibleSongs = useMemo(
    () => visibleSongCount >= songList.length ? songList : songList.slice(0, visibleSongCount),
    [songList, visibleSongCount],
  )

  const handleGroupEndReached = useCallback(() => {
    setVisibleGroupCount(count => count < groups.length ? Math.min(count + GROUP_PAGE_SIZE, groups.length) : count)
  }, [groups.length])

  const handleSongEndReached = useCallback(() => {
    setVisibleSongCount(count => count < songList.length ? Math.min(count + GROUP_SONG_PAGE_SIZE, songList.length) : count)
  }, [songList.length])

  const playMusics = useCallback(async(listId: string, list: LX.Music.MusicInfoLocal[], index: number) => {
    try {
      await setTempList(listId, list as unknown as LX.Music.MusicInfoOnline[])
      await playList(LIST_IDS.TEMP, index)
    } catch (err: any) {
      log.error(err?.stack ?? String(err))
      toast(global.i18n.t('local_music_play_failed'), 'long')
    }
  }, [])

  const playGroup = useCallback((group: MusicGroup, index: number) => {
    // 队列用与界面一致的“按歌名排序”顺序，而不是扫描入库顺序
    const sorted = [...group.musics].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
    void playMusics(`local_group_${group.key.replace(/\s+/g, '_')}`, sorted, index)
  }, [playMusics])

  const playSongList = useCallback((index: number) => {
    void playMusics('local_song_all', sortedSongs, index)
  }, [playMusics, sortedSongs])

  const handleScan = useCallback(() => {
    void rescanLocalMusic()
  }, [])

  const handleSelectFolder = useCallback(() => {
    void selectLocalMusicFolder()
  }, [])

  const renderGroup = useCallback<ListRenderItem<MusicGroup>>(({ item }) => (
    <GroupItem
      item={item}
      onPress={(group) => {
        setActiveGroupKey(group.key)
        setVisibleSongCount(GROUP_SONG_PAGE_SIZE)
      }}
    />
  ), [])

  const renderSong = useCallback<ListRenderItem<LX.Music.MusicInfoLocal>>(({ item, index }) => (
    <SongItem
      item={item}
      index={index}
      onPress={(i) => {
        if (tab === 'song') playSongList(i)
        else if (activeGroup) playGroup(activeGroup, i)
      }}
    />
  ), [tab, activeGroup, playGroup, playSongList])

  const header = (
    <View>
      <View style={{ ...styles.toolbar, height: hmi.isWide ? 56 : 48 }}>
        <View style={styles.toolbarTitle}>
          <Icon name="sd-card" rawSize={hmi.isWide ? 22 : 20} color={theme['c-primary-font']} />
          <Text size={hmi.isWide ? 18 : 17} style={styles.toolbarTitleText}>{t('nav_local')}</Text>
          <Text size={12} color={theme['c-350']} style={styles.toolbarCount}>
            {t('local_music_total', { total: musics.length })}
          </Text>
        </View>
        <View style={styles.toolbarActions}>
          <TouchableOpacity style={styles.toolbarBtn} onPress={handleSelectFolder}>
            <Icon name="add_folder" rawSize={hmi.isWide ? 22 : 20} color={theme['c-primary-font']} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.toolbarBtn} onPress={handleScan}>
            <Icon name="available_updates" rawSize={hmi.isWide ? 22 : 20} color={theme['c-primary-font']} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.tabs}>
        {TAB_ORDER.map(item => (
          <TouchableOpacity
            key={item}
            style={{
              ...styles.tab,
              minHeight: hmi.isWide ? 42 : 38,
              backgroundColor: item === tab ? theme['c-primary'] : 'transparent',
            }}
            onPress={() => { setTab(item) }}
            accessibilityRole="button"
            accessibilityState={{ selected: item === tab }}
          >
            <Text size={hmi.isWide ? 15 : 14} color={item === tab ? primaryTextColor : theme['c-font']} numberOfLines={1}>
              {t(TAB_LABEL_KEY[item])}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {!isExtraTagSupported && (tab === 'composer' || tab === 'year')
        ? <Text size={11} color={theme['c-350']} style={styles.tip}>{t('local_music_tag_unsupported_tip')}</Text>
        : null}
    </View>
  )

  if (!musics.length) {
    return (
      <View style={styles.container}>
        {header}
        <ScanProgressPanel progress={scanProgress} />
        {fetching
          ? <Loading />
          : <View style={styles.empty}>
              <Text size={13} color={theme['c-350']}>{t('local_music_empty_tip')}</Text>
              <TouchableOpacity style={styles.emptyBtn} onPress={handleSelectFolder}>
                <Text size={13} color={theme['c-primary-font']}>{t('setting_local_music_select_folder')}</Text>
              </TouchableOpacity>
            </View>}
      </View>
    )
  }

  return (
    <View style={styles.container}>
      {header}
      <ScanProgressPanel progress={scanProgress} />
      {tab === 'song'
        ? (
          <View style={styles.container}>
            <View style={{ ...styles.groupHeader, height: hmi.isWide ? 52 : 46 }}>
              <Text size={hmi.isWide ? 16 : 15} numberOfLines={1} style={styles.groupTitle}>
                {t('local_music_group_song')} · {t('local_music_total', { total: sortedSongs.length })}
              </Text>
              <TouchableOpacity style={{ ...styles.playAllBtn, backgroundColor: theme['c-primary'] }} onPress={() => { playSongList(0) }}>
                <Icon name="play-outline" rawSize={hmi.isWide ? 18 : 16} color={primaryTextColor} />
                <Text size={13} color={primaryTextColor} style={styles.playAllText}>{t('local_music_play_all')}</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              data={visibleSongs}
              renderItem={renderSong}
              keyExtractor={(item) => item.id}
              onEndReached={handleSongEndReached}
              onEndReachedThreshold={0.5}
              initialNumToRender={12}
              maxToRenderPerBatch={8}
              windowSize={9}
              removeClippedSubviews
              getItemLayout={(_, index) => ({ length: songItemHeight, offset: songItemHeight * index, index })}
              ListFooterComponent={
                <LoadMoreFooter
                  hasMore={visibleSongs.length < sortedSongs.length}
                  loaded={visibleSongs.length}
                  total={sortedSongs.length}
                />
              }
            />
          </View>
          )
        : activeGroup
          ? (
            <View style={styles.container}>
              <View style={{ ...styles.groupHeader, height: hmi.isWide ? 52 : 46 }}>
                <TouchableOpacity style={styles.groupBack} onPress={() => { setActiveGroupKey(null) }}>
                  <Icon name="chevron-left" rawSize={hmi.isWide ? 20 : 18} color={theme['c-primary-font']} />
                  <Text size={13} color={theme['c-primary-font']}>{t('local_music_back_to_groups')}</Text>
                </TouchableOpacity>
                <Text size={hmi.isWide ? 16 : 15} numberOfLines={1} style={styles.groupTitle}>{activeGroup.title}</Text>
                <TouchableOpacity style={{ ...styles.playAllBtn, backgroundColor: theme['c-primary'] }} onPress={() => { playGroup(activeGroup, 0) }}>
                  <Icon name="play-outline" rawSize={hmi.isWide ? 18 : 16} color={primaryTextColor} />
                  <Text size={13} color={primaryTextColor} style={styles.playAllText}>{t('local_music_play_all')}</Text>
                </TouchableOpacity>
              </View>
              <FlatList
                data={visibleSongs}
                renderItem={renderSong}
                keyExtractor={(item) => item.id}
                onEndReached={handleSongEndReached}
                onEndReachedThreshold={0.5}
                initialNumToRender={12}
                maxToRenderPerBatch={8}
                windowSize={9}
                removeClippedSubviews
                getItemLayout={(_, index) => ({ length: songItemHeight, offset: songItemHeight * index, index })}
                ListFooterComponent={
                  <LoadMoreFooter
                    hasMore={visibleSongs.length < activeGroup.musics.length}
                    loaded={visibleSongs.length}
                    total={activeGroup.musics.length}
                  />
                }
              />
            </View>
            )
          : (
            <FlatList
              data={visibleGroups}
              renderItem={renderGroup}
              keyExtractor={(item) => item.key}
              onEndReached={handleGroupEndReached}
              onEndReachedThreshold={0.5}
              initialNumToRender={10}
              maxToRenderPerBatch={6}
              windowSize={7}
              removeClippedSubviews
              getItemLayout={(_, index) => ({ length: groupItemHeight, offset: groupItemHeight * index, index })}
              ListFooterComponent={
                <LoadMoreFooter
                  hasMore={visibleGroups.length < groups.length}
                  loaded={visibleGroups.length}
                  total={groups.length}
                />
              }
            />
            )}
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 16,
    paddingRight: 10,
    height: 48,
  },
  toolbarTitle: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  toolbarTitleText: {
    marginLeft: 8,
  },
  toolbarCount: {
    marginLeft: 8,
  },
  toolbarActions: {
    flexDirection: 'row',
  },
  toolbarBtn: {
    padding: 10,
    minWidth: 48,
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingLeft: 10,
    paddingRight: 10,
    paddingBottom: 4,
  },
  tab: {
    paddingLeft: 12,
    paddingRight: 12,
    paddingTop: 8,
    paddingBottom: 8,
    borderRadius: 16,
    marginRight: 8,
    marginBottom: 4,
    justifyContent: 'center',
  },
  tip: {
    paddingLeft: 16,
    paddingBottom: 6,
  },
  progressPanel: {
    paddingLeft: 16,
    paddingRight: 16,
    paddingBottom: 8,
  },
  progressDesc: {
    marginTop: 3,
  },
  progressBar: {
    flexDirection: 'row',
    height: 3,
    borderRadius: 2,
    marginTop: 6,
    overflow: 'hidden',
    backgroundColor: 'rgba(128,128,128,0.25)',
  },
  progressBarInner: {
    borderRadius: 2,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 16,
  },
  itemContent: {
    flex: 1,
    justifyContent: 'center',
  },
  itemDesc: {
    marginTop: 3,
  },
  songIndex: {
    width: 28,
  },
  cover: {
    width: 40,
    height: 40,
    borderRadius: 4,
    marginRight: 10,
  },
  songRight: {
    alignItems: 'flex-end',
    maxWidth: 96,
    marginLeft: 6,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 12,
    height: 46,
  },
  groupBack: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingRight: 6,
  },
  groupTitle: {
    flex: 1,
    marginLeft: 10,
  },
  playAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: 18,
  },
  playAllText: {
    marginLeft: 4,
  },
  footer: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 20,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBtn: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: 24,
  },
})
