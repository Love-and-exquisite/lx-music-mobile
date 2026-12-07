import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { FlatList, TouchableOpacity, View, type ListRenderItem } from 'react-native'

import { getListMusics, setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import { rescanLocalMusic, selectLocalMusicFolder } from '@/core/local'
import {
  buildGroups,
  GROUP_DIMENSIONS,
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
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Loading from '@/components/common/Loading'
import { isExtraTagSupported } from '@/utils/localTags'

const GROUP_ITEM_HEIGHT = scaleSizeH(58)
const SONG_ITEM_HEIGHT = scaleSizeH(52)

const DIMENSION_LABEL_KEY: Record<GroupDimension, keyof Message> = {
  artist: 'local_music_group_artist',
  composer: 'local_music_group_composer',
  album: 'local_music_group_album',
  year: 'local_music_group_year',
}
const UNKNOWN_LABEL_KEY: keyof Message = 'local_music_ungrouped'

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

  return (
    <TouchableOpacity style={{ ...styles.item, height: GROUP_ITEM_HEIGHT }} onPress={() => { onPress(item) }}>
      <View style={styles.itemContent}>
        <Text size={14} numberOfLines={1}>{item.title}</Text>
        <Text size={11} color={theme['c-350']} style={styles.itemDesc}>
          {t('local_music_group_count', { count: item.musics.length })}
        </Text>
      </View>
      <Icon name="chevron-right" size={13} color={theme['c-350']} />
    </TouchableOpacity>
  )
})

const SongItem = memo(({ item, index, onPress }: {
  item: LX.Music.MusicInfoLocal
  index: number
  onPress: (index: number) => void
}) => {
  const theme = useTheme()

  return (
    <TouchableOpacity style={{ ...styles.item, height: SONG_ITEM_HEIGHT }} onPress={() => { onPress(index) }}>
      <Text size={12} color={theme['c-350']} style={styles.songIndex}>{index + 1}</Text>
      <View style={styles.itemContent}>
        <Text size={14} numberOfLines={1}>{item.name}</Text>
        <Text size={11} color={theme['c-350']} numberOfLines={1} style={styles.itemDesc}>
          {[item.singer, item.meta.albumName].filter(Boolean).join(' · ') || '-'}
        </Text>
      </View>
      <Text size={11} color={theme['c-350']}>{item.interval ?? ''}</Text>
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
  const musics = useLocalMusics()
  const fetching = useListFetching(LOCAL_LIST_ID)
  const scanProgress = useLocalScanProgress()

  const [dimension, setDimension] = useState<GroupDimension>('artist')
  // 下拉分页：只渲染前 N 个分组 / 前 N 首歌，滚动到底部再追加
  const [visibleGroupCount, setVisibleGroupCount] = useState(GROUP_PAGE_SIZE)
  const [activeGroupKey, setActiveGroupKey] = useState<string | null>(null)
  const [visibleSongCount, setVisibleSongCount] = useState(GROUP_SONG_PAGE_SIZE)

  const groups = useMemo(() => buildGroups(musics, dimension, t(UNKNOWN_LABEL_KEY)), [musics, dimension, t])

  // 切换维度时回到顶部并退出分组详情
  useEffect(() => {
    setVisibleGroupCount(GROUP_PAGE_SIZE)
    setActiveGroupKey(null)
    setVisibleSongCount(GROUP_SONG_PAGE_SIZE)
  }, [dimension])

  const activeGroup = useMemo(
    () => groups.find(group => group.key === activeGroupKey) ?? null,
    [groups, activeGroupKey],
  )

  const visibleGroups = useMemo(
    () => visibleGroupCount >= groups.length ? groups : groups.slice(0, visibleGroupCount),
    [groups, visibleGroupCount],
  )
  const visibleSongs = useMemo(
    () => activeGroup
      ? (visibleSongCount >= activeGroup.musics.length ? activeGroup.musics : activeGroup.musics.slice(0, visibleSongCount))
      : [],
    [activeGroup, visibleSongCount],
  )

  const handleGroupEndReached = useCallback(() => {
    setVisibleGroupCount(count => count < groups.length ? Math.min(count + GROUP_PAGE_SIZE, groups.length) : count)
  }, [groups.length])

  const handleSongEndReached = useCallback(() => {
    const total = activeGroup?.musics.length ?? 0
    setVisibleSongCount(count => count < total ? Math.min(count + GROUP_SONG_PAGE_SIZE, total) : count)
  }, [activeGroup])

  const playGroup = useCallback(async(group: MusicGroup, index: number) => {
    try {
      const listId = `local_group_${group.key.replace(/\s+/g, '_')}`
      await setTempList(listId, group.musics as unknown as LX.Music.MusicInfoOnline[])
      await playList(LIST_IDS.TEMP, index)
    } catch (err: any) {
      log.error(err?.stack ?? String(err))
      toast(global.i18n.t('local_music_play_failed'), 'long')
    }
  }, [])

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
      onPress={(i) => { if (activeGroup) void playGroup(activeGroup, i) }}
    />
  ), [activeGroup, playGroup])

  const header = (
    <View>
      <View style={styles.toolbar}>
        <View style={styles.toolbarTitle}>
          <Icon name="sd-card" size={15} color={theme['c-primary-font']} />
          <Text size={15} style={styles.toolbarTitleText}>{t('nav_local')}</Text>
          <Text size={11} color={theme['c-350']} style={styles.toolbarCount}>
            {t('local_music_total', { total: musics.length })}
          </Text>
        </View>
        <View style={styles.toolbarActions}>
          <TouchableOpacity style={styles.toolbarBtn} onPress={handleSelectFolder}>
            <Icon name="add_folder" size={15} color={theme['c-primary-font']} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.toolbarBtn} onPress={handleScan}>
            <Icon name="available_updates" size={15} color={theme['c-primary-font']} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.tabs}>
        {GROUP_DIMENSIONS.map(item => (
          <TouchableOpacity
            key={item}
            style={{ ...styles.tab, backgroundColor: item === dimension ? theme['c-primary-alpha-200'] : 'transparent' }}
            onPress={() => { setDimension(item) }}
          >
            <Text size={12} color={item === dimension ? theme['c-primary-font'] : theme['c-font-label']}>
              {t(DIMENSION_LABEL_KEY[item])}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {!isExtraTagSupported && (dimension === 'composer' || dimension === 'year')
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
      {activeGroup
        ? (
          <View style={styles.container}>
            <View style={styles.groupHeader}>
              <TouchableOpacity style={styles.groupBack} onPress={() => { setActiveGroupKey(null) }}>
                <Icon name="chevron-left" size={15} color={theme['c-primary-font']} />
                <Text size={12} color={theme['c-primary-font']}>{t('local_music_back_to_groups')}</Text>
              </TouchableOpacity>
              <Text size={14} numberOfLines={1} style={styles.groupTitle}>{activeGroup.title}</Text>
              <TouchableOpacity style={styles.playAllBtn} onPress={() => { void playGroup(activeGroup, 0) }}>
                <Icon name="play-outline" size={13} color={theme['c-primary-font']} />
                <Text size={12} color={theme['c-primary-font']} style={styles.playAllText}>{t('local_music_play_all')}</Text>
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
              getItemLayout={(_, index) => ({ length: SONG_ITEM_HEIGHT, offset: SONG_ITEM_HEIGHT * index, index })}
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
            getItemLayout={(_, index) => ({ length: GROUP_ITEM_HEIGHT, offset: GROUP_ITEM_HEIGHT * index, index })}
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
    height: scaleSizeH(44),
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
    padding: 8,
  },
  tabs: {
    flexDirection: 'row',
    paddingLeft: 10,
    paddingRight: 10,
    paddingBottom: 6,
  },
  tab: {
    paddingLeft: 12,
    paddingRight: 12,
    paddingTop: 6,
    paddingBottom: 6,
    borderRadius: 4,
    marginRight: 8,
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
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 12,
    height: scaleSizeH(40),
  },
  groupBack: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  groupTitle: {
    flex: 1,
    marginLeft: 10,
  },
  playAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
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
    padding: 10,
  },
})
