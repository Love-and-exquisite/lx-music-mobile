import { memo, useEffect, useMemo, useRef } from 'react'
import { FlatList, TouchableOpacity, View, type ListRenderItem } from 'react-native'

import { getList } from '@/core/player/playInfo'
import { playList } from '@/core/player/player'
import { pop } from '@/navigation'
import { usePlayMusicInfo } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import StatusBar from '@/components/common/StatusBar'
import { useHmiLayout } from '@/utils/hmi'

const QueueItem = memo(({ musicInfo, index, isCurrent, onPress, itemHeight, isWide }: {
  musicInfo: LX.Music.MusicInfo
  index: number
  isCurrent: boolean
  onPress: (index: number) => void
  itemHeight: number
  isWide: boolean
}) => {
  const theme = useTheme()
  const singer = 'singer' in musicInfo ? musicInfo.singer : ''
  return (
    <TouchableOpacity
      style={{ ...styles.item, height: itemHeight, backgroundColor: isCurrent ? theme['c-primary-background-hover'] : 'transparent' }}
      onPress={() => { onPress(index) }}
      activeOpacity={0.7}
    >
      <Text size={12} color={isCurrent ? theme['c-primary'] : theme['c-350']} style={[styles.index, { width: isWide ? 48 : 40 }]}>{index + 1}</Text>
      <View style={styles.info}>
        <Text size={isWide ? 16 : 15} color={isCurrent ? theme['c-primary'] : theme['c-font']} numberOfLines={1}>{musicInfo.name}</Text>
        <Text size={isWide ? 12 : 12} color={theme['c-font-label']} numberOfLines={1} style={styles.singer}>{singer}</Text>
      </View>
      {isCurrent ? <Icon name="play-outline" rawSize={isWide ? 18 : 16} color={theme['c-primary']} /> : null}
    </TouchableOpacity>
  )
})

export default memo(({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const t = useI18n()
  const playMusicInfo = usePlayMusicInfo()
  const listRef = useRef<FlatList<LX.Music.MusicInfo>>(null)
  const hmi = useHmiLayout()
  const itemHeight = hmi.isWide ? 64 : 56
  const headerHeight = hmi.isWide ? 56 : 48

  const listId = playMusicInfo?.listId ?? null
  const currentId = playMusicInfo?.musicInfo?.id

  const musics = useMemo(() => {
    if (!listId) return [] as LX.Music.MusicInfo[]
    return getList(listId) as LX.Music.MusicInfo[]
  }, [listId, currentId])

  const currentIndex = musics.findIndex(m => m.id == currentId)

  useEffect(() => {
    if (currentIndex > 3) {
      const timer = setTimeout(() => {
        listRef.current?.scrollToIndex({ index: currentIndex, animated: false, viewPosition: 0.3 })
      }, 150)
      return () => { clearTimeout(timer) }
    }
  }, [currentIndex])

  const back = () => { void pop(componentId) }

  const handlePlay = (index: number) => {
    if (!listId) return
    void playList(listId, index)
  }

  const renderItem: ListRenderItem<LX.Music.MusicInfo> = ({ item, index }) => (
    <QueueItem musicInfo={item} index={index} isCurrent={item.id == currentId} onPress={handlePlay} itemHeight={itemHeight} isWide={hmi.isWide} />
  )

  return (
    <View style={styles.container}>
      <StatusBar />
      <View style={{ ...styles.header, height: headerHeight, borderBottomColor: theme['c-border-background'] }}>
        <TouchableOpacity style={{ ...styles.back, width: headerHeight }} onPress={back} activeOpacity={0.6}>
          <Icon name="chevron-left" rawSize={hmi.isWide ? 24 : 22} color={theme['c-font-label']} />
        </TouchableOpacity>
        <Text size={hmi.isWide ? 18 : 16} numberOfLines={1} style={styles.title}>{t('play_queue_title')}</Text>
        <Text size={12} color={theme['c-350']}>{musics.length}</Text>
      </View>
      {musics.length
        ? (
          <FlatList
            ref={listRef}
            data={musics}
            renderItem={renderItem}
            keyExtractor={item => item.id}
            getItemLayout={(_, index) => ({ length: itemHeight, offset: itemHeight * index, index })}
            initialScrollIndex={currentIndex > 3 ? currentIndex : undefined}
            onScrollToIndexFailed={({ index }) => {
              setTimeout(() => { listRef.current?.scrollToIndex({ index, animated: false }) }, 200)
            }}
            style={styles.list}
          />
          )
        : (
          <View style={styles.empty}>
            <Text size={12} color={theme['c-350']}>{t('play_queue_empty')}</Text>
          </View>
          )}
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingRight: 12,
    borderBottomWidth: 1,
  },
  back: {
    width: 48,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
    paddingRight: 12,
  },
  index: {
    width: 40,
    textAlign: 'center',
  },
  info: {
    flex: 1,
    justifyContent: 'center',
  },
  singer: {
    marginTop: 2,
  },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
