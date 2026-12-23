import Content from './Content'
import HomeTabBar from './HomeTabBar'
import PlayerBar from '@/components/player/PlayerBar'

export default () => {
  return (
    <>
      <Content />
      <PlayerBar isHome />
      <HomeTabBar />
    </>
  )
}
