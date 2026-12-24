# 比亚迪车机适配说明（基于 lx-music-mobile）

本项目是 [lx-music-mobile](https://github.com/lyswhut/lx-music-mobile) 的**比亚迪车机定制分支**：

1. 把参考 APK（`LuoXue-Music-BYD-v1.0.32-arm64-v8a.apk`）里**适配比亚迪车机**的原生能力，用纯 Java 重写并移植进来；
2. 把产品重心从「在线音源搜索」改为「**本地音乐优先**」：新增本地音乐库、设置项，并让应用默认落在「我的列表」。

> 参考 APK 是 lx-music-mobile 的定制构建（`com.netease.cloudmusic.iot`，versionCode 132003），
> 所以本移植以 lx-music-mobile 为基线而不是 lx-music-desktop（Electron 版无法运行在 Android 车机上）。

---

## 一、参考 APK 的分析结论

APK 结构与关键证据：

| 项 | 值 |
| --- | --- |
| 包名 | `com.netease.cloudmusic.iot`（伪装成网易云音乐 IoT 包名，便于车机/语音白名单识别） |
| 版本 | versionName 1.0.32 / versionCode 132003 |
| 技术栈 | React Native + Hermes（`assets/index.android.bundle` 为 Hermes 字节码） |
| 原生库 | `lib/arm64-v8a/libhermes.so`、`libreactnativejni.so`、`libquickjs-android-wrapper.so` 等 |
| 播放器 | `react-native-track-player`（`com.guichaguri.trackplayer.service.MusicService`） |

APK 相比上游新增的 Java 包：`voice`（10 个类，BYD 语音适配）、`eq`、`lanImport`。
`eq`/`lanImport` 与该分支自身功能相关，**不属于比亚迪适配，本次未移植**。

### BYD 相关组件（全部已还原并重写）

| 类 | 作用 |
| --- | --- |
| `VoiceModule` | RN 原生模块，JS 侧 API：`consumePendingCommand` / `clearPendingCommand` / `getTipEnabled` / `setTipEnabled` / `reregisterVoice` / `reportState` |
| `VoicePackage` | 注册 `VoiceModule` |
| `VoiceEvent` | 向 JS 发 `voice-command` 事件（`RCTDeviceEventEmitter`） |
| `VoiceReceiver` | 广播接收器：解析车机语音/酷我车机协议广播 → 转成 JS 指令 |
| `VoiceRelayActivity` | 透明中转 Activity：被广播拉起时转发给 `VoiceReceiver` 后立即结束（不改栈） |
| `VoiceRegistrar` | 向 `com.byd.autovoice` 发送 `FUNCTION_UPDATE`，声明「我是可被语音控制的音乐应用」 |
| `VoiceStateReporter` | 向车机上报当前播放状态（歌名/歌手/播放中） |
| `VoicePendingStore` | 冷启动暂存语音指令（应用未启动时先存，起来后再消费） |
| `VoiceSettings` | 语音提示开关（SharedPreferences `voice_settings`，`tip_enabled` 默认 true） |
| `VoiceWakeReceiver` | 备用唤醒接收器（参考 APK 未在 manifest 注册，本移植同样保留但不注册） |

### 语音协议（本移植完整实现）

**比亚迪语音助手**（`com.byd.autovoice`，发广播给本应用）：

| action | 语义 | 本应用行为 |
| --- | --- | --- |
| `com.byd.action.AUTOVOICE_SEARCH` | 语音点歌（关键词在 `EXTRA_KEYWORDS_SEARCH`，歌手在 `EXTRA_ARTIST_SEARCH`） | 清洗关键词 → **先在本地曲库按歌名/歌手匹配并立即播放**，未命中再走在线音源 |
| `com.byd.action.AUTOVOICE_SEARCH_PLUS` | 同上（增强版） | 同上 |
| `com.byd.action.AUTOVOICE_PLAY_FAVORITE` | 播放收藏 | 播放「我的收藏」列表 |
| `com.byd.action.AUTOVOICE_PLAY_RANDOM` | 随机播放 | 继续播放 |
| `com.byd.action.AUTOVOICE_PLAY_LATELY` | 播放最近 | 继续播放 |
| `com.byd.action.AUTOVOICE_PLAY_DOWNLOAD` | 播放下载 | 继续播放 |
| `com.byd.action.AUTOVOICE_RECOMMEND` | 推荐 | 继续播放 |
| `com.byd.action.AUTOVOICE_JUMP_TO` | 跳转/打开 | 打开应用并续播（车机要求「打开音乐」后立刻有声音） |

**兼容酷我车机协议**（`cn.kuwo.kwmusicauto.action.*`，部分车机语音走这套）：
`STARTAPP`/`JUMP`/`PAGE_OPERATION` → 打开应用；`SEARCH_MUSIC`/`PLAY_MUSIC`/`PLAY_MUSIC_BY_TYPE`/`PLAY_ALBUM`/`PLAY_MUSIC_INDEX`/`SEARCH_AND_PLAY_MUSIC_BY_SONGLISTID` → 搜索并播放（关键词按 13 种字段名、歌手按 11 种字段名提取）；`OPEN_FAVORITE_MUSIC`/`vip.PLAY_ALL_MUSIC`/`RANDOM_PLAY_MUSIC` → 继续播放。

**媒体按键**：`android.intent.action.MEDIA_BUTTON` + `EXTRA` 字符串（`play`/`pause`/`toggle`/`next`/`prev`）。

**本应用 → 车机**：

| action | 说明 |
| --- | --- |
| `com.byd.action.FUNCTION_UPDATE` | 注册为可控音乐应用（携带 `EXTRA_PACKAGE_NAME`/`EXTRA_APPLICATION_TYPE=MUSIC`/`ISCONTROL=true`/`EXTRA_SERVICE_NAME`） |
| `com.byd.action.NOTIFY_AUTOVOICE_CURRENT_STATE` | 上报播放态（`EXTRA_PROGRAM_NAME` 歌名、`EXTRA_PROGRAM_TAGS` 歌手、`EXTRA_PALY_STATE` 恒为 1、`EXTRA_APPLICATION_TYPE` 恒为 1，拼写与取值均沿用原 APK 字节码） |

**注册生命周期（与原 APK 对齐）**：

| 时机 | 行为 |
| --- | --- |
| 进程启动（`MainApplication.onCreate`） | 立即发送 `FUNCTION_UPDATE` 注册 |
| 屏幕点亮 / 解锁（`SCREEN_ON`、`USER_PRESENT`） | 动态注册的 `VoiceWakeReceiver` 重新注册 |
| 每隔 5 分钟 | `Handler` 定时重新注册（车机侧会清理过期注册） |
| 开机 / 应用升级（`BOOT_COMPLETED`、`MY_PACKAGE_REPLACED`） | `VoiceBootReceiver` 注册（本次额外补充，参考 APK 没有） |
| 收到任意语音广播 | 重新注册一次 |

> 只有注册被车机语音接受后，「打开音乐」「播放某某的歌」才会被派发到本应用；注册过期时车机会改播系统本地音乐并提示“网络不好”。

**语音诊断**：设置 → 列表设置 → 车机语音，可看到「最近注册」「最近指令（action + 时间）」「最近 extras」和滚动日志（`files/voice.log`），并提供「重新注册」「刷新」「发测试广播」按钮。车机仍报“网络不好”时，先手动打开本应用一次再试，然后把日志发给开发者判断是注册没送达、广播没到达、还是播放失败。

- **广播探测**（v1.9.4 / versionCode 134 起）：面板会列出 `FUNCTION_UPDATE`、`AUTOVOICE_SEARCH/JUMP_TO/RECOMMEND`、`KUWO_STARTAPP`、`PLAY_FROM_SEARCH` 这些广播**当前有谁在监听**，以及设备上所有名字像语音助手（voice/assist/asr/speech…）与音乐应用的包。若 `FUNCTION_UPDATE` 显示 `0`，说明固件里没有应用监听注册广播（或它用的是动态注册、只在助手进程内可见），此时“打开音乐”不会被派发到本应用。
- **发测试广播**：向自己发一条 `ACTION_MEDIA_BUTTON`，若「最近指令」随即变成 `android.intent.action.MEDIA_BUTTON`，说明「广播 → 原生接收器 → JS」链路是通的，问题一定在“车机没有把指令发给我们”。
- 注册时会同时发一次**不指定包名**的 `FUNCTION_UPDATE`，兼容把接收器装在其它系统应用里的固件。

### AIDL 媒体注册（关键，第二轮）

只发广播是不够的。参考 APK 与车机助手 `com.byd.autovoice`（v15.3.140.x）之间的真实协议是 AIDL：

1. App 绑定助手的 `com.byd.autovoice_function.function.media.api.control.BYDMediaService`
   （action `com.byd.action.AUTOVOICE_MEDIA_REGISTER`）。
2. 绑定成功后调用 `IBydMediaAIDL.P2(\"com.byd.autovoice\", 本应用包名, mediaTypes[], listener)` 注册。
   助手会把它记进 `ThirdMusicDaoManger`（第三方音乐应用表），**没注册就不会被派发指令**，
   表现为「打开音乐」时车机说"网络不好"。
3. 指令通过我们实现的 `IBydMediaListener` 直接回调（`v0` 控制 / `D4` 操作 / `F0` 查询），
   也可走广播 `com.byd.action.AUTOVOICE_COMMON_CONTROL|OPERATION|QUERY`（本项目两条路都实现）。
4. 回包：AIDL `IBydMediaCallback.H0(包名, JSON)`，或广播 `com.byd.action.AUTOVOICE_COMMON_RESULT`
   （extras `mediaApp` / `result`，flag 32）。查询类回 `{"mediaType":1,"mediaSource":1,"playStatus":1|2,"name":..,"artist":..}`。

实现文件（`android/app/src/main/java/cn/toside/music/mobile/voice/`）：
`BydMediaAidl.java`（注册代理）、`BydMediaListenerStub.java`（指令回调）、`BydMediaCallback.java`（回包）、
`BydVoiceBridge.java`（绑定/注册/分发/回包）、`BydMediaCommandReceiver.java`（广播兜底）。

排查入口：设置 → 列表设置 → 车机语音，「AIDL 媒体注册」显示 `registered` 说明注册成功；
「最近指令」出现 `aidl-control` / `aidl-operation` 说明助手真的在给我们发指令。

### MediaBrowserService（第三轮）

AIDL 注册成功后，如果「打开音乐」仍然回退到车机自带播放器，说明助手只把本应用当成"可控制对象"，
而没有当成"可拉起的媒体应用"。车机侧判断一个应用是不是媒体应用的另一个硬指标是它有没有声明
`android.media.browse.MediaBrowserService`（系统媒体中心、QQ音乐车机版等都声明了）。

- 新增 `voice/BydMediaBrowserService.java`：`MediaBrowserServiceCompat` + `MediaSessionCompat`，
  `onGetRoot` 返回 `lx_root`，`onLoadChildren` 返回一个「本地音乐」可浏览节点；
  `onGetRoot / onLoadChildren` 的调用会写进「车机语音」日志（`mediaBrowserService: onGetRoot:<包名>`）。
- `AndroidManifest.xml` 声明 `<service android:name=".voice.BydMediaBrowserService" android:exported="true">`，
  intent-filter 为 `android.media.browse.MediaBrowserService`。
- 依赖 `androidx.media:media:1.7.0`。
- 探测面板的 `media browse svc` 行会显示 `self=yes/no`，用来确认系统是否已经把我们算进媒体浏览器服务列表。

排查顺序建议：`AIDL 媒体注册: registered` → `media browse svc self=yes` → 「最近指令」里出现
`aidl-control` / `aidl-operation` / `aidl-query` → 语音说「打开音乐」能直接拉起本应用。

### versionCode 与升级

参考 APK 的 `versionCode` 是 **132003**（`versionName` 1.0.32）。如果车机上装过那个包，再用 `versionCode` 更低的包覆盖安装会被系统拒绝（`INSTALL_FAILED_VERSION_DOWNGRADE`），表现是“装了但还是旧行为”。

因此本项目的 `package.json` 里 `versionCode` 设为 **133**（AGP 按 ABI 换算成 `133000 + abi`，arm64-v8a 即 **133003**），始终高于参考 APK。若以后要与参考 APK 并行升级，只改这一个数字即可。

> 装完可在「设置 → 列表设置 → 车机语音」看到诊断面板，其中「目标检测」会显示车机上是否存在 `com.byd.autovoice`、注册广播能被谁接收、以及设备上所有 byd/voice 相关包；看不到面板就说明装的还是旧包。

### 近光灯
APK 里 `UtilsModule.getLowBeamState(Promise)` 通过**反射**访问
`android.hardware.bydauto.light.BYDAutoLightDevice#getLightStatus(int)`（参数 `2`），
返回值 `1` 表示近光灯开启，失败时返回 `{available:false,state:"unknown"}`。
因为是反射，**不需要引入比亚迪 SDK 即可编译**。本移植已在 `UtilsModule` 中实现，可在 JS 侧用
`NativeModules.UtilsModule.getLowBeamState()` 调用（例如做「夜间自动深色主题」）。

---

## 二、本地音乐改造（本次重点）

上游的「本地音乐」只有「把文件添加到列表」这一条路径。本移植增加了**本地音乐库**：

- **实现方式**：用固定 id 的用户列表 `local`（`LOCAL_LIST_ID`）承载本地音乐，内容是所选文件夹的镜像。
  这样排序、搜索、播放、收藏、歌词、封面等全部复用现有列表实现，改动小、行为稳定。
- **入口**：列表页抽屉「我的列表」里会出现 **本地音乐**（首次启动自动创建并选中）。
- **设置**：`设置 → 列表设置 → 本地音乐`
  - 显示当前文件夹 / 「选择文件夹」/「重新扫描」/「启动时自动扫描」
  - 以及「车机语音 → 语音提示」开关（仅真机存在 `VoiceModule` 时显示）
- **默认落地页**：`viewPrevState.id` 由 `nav_search` 改为 `nav_love`，启动直接进入列表（车机以本地音乐为主）。
- **递归扫描**：上游的 `scanAudioFiles` 只读一层目录（`readDir` 单层），选到 `Music/` 这类按歌手/专辑分子目录的目录会漏歌。
  这里改成广度优先递归（`src/utils/localMediaMetadata.ts`）：
  - 最多 4 个目录并发读取、默认递归深度 32，路径去重防环；
  - 跳过 `.` 开头的隐藏目录、`LOST.DIR`、`$RECYCLE.BIN`、`System Volume Information`，以及存储根下的 `Android/data`、`Android/obb`；
  - 单个子目录不可读（权限/介质移除）只跳过该目录，不会让整次扫描失败；
  - 音频识别除 `mimeType` 外增加扩展名兜底（SAF 常返回 `application/octet-stream` 或 null）；
  - 元数据解析失败的歌曲仍以文件名入库，不再从列表里消失。
- **扫描速度**（车机上调过一轮，明显快于最初版本）：
  - 每首歌只调用**一次**原生读取：`TagModule.getAllTags` 用单个 `MediaMetadataRetriever` 同时取歌名/歌手/专辑/时长/码率/作曲人/年份/流派/track/disc，
    替代原来 `readMetadata` + `getExtraTags` 两次打开文件（老版本 APK 没有该接口时自动退回两次调用）。
  - **元数据缓存**：按 `路径 + 修改时间 + 大小` 缓存已解析结果（storage key `@local_music_meta_cache`），
    再次扫描（包括每次启动的自动扫描）只读变化的文件；缓存按当前文件夹裁剪，不会无限增长。
  - 读取并发 6，并**渐进刷新列表**（每约 0.8 秒或 80 首写回一次），扫描过程中就能看到歌、点播放。
- **进度显示**：扫描开始后，本地曲库页顶部显示进度面板 ——
  扫描阶段显示「正在扫描文件夹，已发现 N 首（M 个目录）」与当前目录；
  读取阶段显示「正在读取音乐信息 done / total」+ 进度条 + 失败数量。
- **歌名兜底**：SAF 的 `content://` 路径里文件标识是 `primary:Music/xxx.mp3` 这种文档 ID，
  直接取路径尾段会把歌名显示成 `primary…` 长串。现在统一走 `fileNameFromPath`（先 URL 解码再取文件名、去掉卷前缀），
  且 `getAllTags` 结果里若歌名为空/非法、时长为 0（`MediaMetadataRetriever` 对部分文件会返回全空），
  会自动回退到 `readMetadata`（jaudiotagger）重新读取，不会再用文件名占位污染列表。

### 本地曲库（音乐 / 艺人 / 作曲人 / 专辑 / 发布时间）

新增一个独立的导航页 **本地曲库**（`nav_local`，抽屉菜单自动出现，图标 `sd-card`），
用于在大曲库下按维度浏览，避免车机上翻几千首的平铺列表：

- **五个页签（固定顺序）**：音乐 → 艺人 → 作曲人 → 专辑 → 发布时间。
  - **音乐**：按歌名排序的平铺列表，点任意一首即从该首开始播放整个曲库，支持「播放全部」。
  - **艺人 / 作曲人 / 专辑 / 发布时间**：点击分组进入组内歌曲列表，可「播放全部」（组内循环）。
- **分组行封面**：艺人 / 作曲人 / 专辑分组行同样展示组内第一首歌的内嵌封面（专辑维度即专辑封面）。
- **行内信息**：每行展示 ID3 的**内嵌封面**（`readPic` 取图，带内存缓存与占位图标）、歌名、
  「艺人 · 作曲: xxx」，右侧显示时长与「专辑 · 年份」。
- **分页**：分组列表与歌曲列表都改成**下拉分页**（滚动到底部自动追加）：分组每次 30 组、歌曲每次 100 首，
  底部显示「上拉加载更多（已显示 x/y）」，全部加载后显示「已全部加载」。
  只把已加载的部分交给 `FlatList`，配合 `getItemLayout`，避免一次性渲染几千行。
- **排序**：音乐页按歌名排序；时间维度新的在前；其它维度按歌曲数量倒序，数量相同按名称排序；
  缺标签的歌统一进「**未分组**」并**固定排在第一页第一个**，随时能点进去（不会因为分组多而被挤到后面翻不到）。
- **标签来源**：`readMetadata` 只能拿到 歌名/歌手/专辑/时长/码率，**没有作曲人(TCOM)与年份(TDRC/TYER)**。
  因此新增原生模块 `TagModule`（`MediaMetadataRetriever` 实现，支持 `content://`）：
  - `getAllTags`：一次调用取「基础信息 + 扩展标签」，扫描主路径用它（性能关键）；
  - `getExtraTags`：只取扩展标签，老版本 APK 没有 `getAllTags` 时的兼容路径。
  标签写入 `MusicInfoLocal.meta.{composer,year,genre,track,disc}`；缺失时归入「未分组」，
  并在维度页顶部提示当前构建不支持标签。
- **多艺人拆分**：ID3 里常见「周杰伦/费玉清」「A feat. B」这种合作写法。分组时按
  `/ ／ 、 , ， ; ； & ＆ feat. ft. with x` 拆分，**每首歌会同时出现在每个艺人（作曲人）自己的分组里**，
  不再出现「周杰伦/费玉清」这种多人合成一组的情况；拆出的名字去重去空，单个艺人不受影响。
- **注意**：已有列表项在旧版本里没有这两个字段，升级后需要点一次「重新扫描」才能补齐分组。

代码位置（新增）：
| 文件 | 说明 |
| --- | --- |
| `src/screens/Home/Views/LocalMusic/index.tsx` | 本地曲库页：五页签切换、分组列表、歌曲列表、封面、下拉分页、播放 |
| `src/core/local/group.ts` | 纯函数：四维度分组、排序、分页（可单测） |
| `src/utils/localTags.ts` | `TagModule` 的 JS 桥：`readFullMetadata` 优先一次调用，缺模块时退化为两次调用 |
| `src/core/local/progress.ts` | 扫描/读取进度状态与订阅（`useLocalScanProgress`） |
| `android/.../local/TagModule.java`、`TagPackage.java` | 原生标签模块（`getAllTags` 一次读全 + `getExtraTags` 兼容） |
| `src/config/constant.ts` | `NAV_MENUS` 新增 `nav_local` |

代码位置：

| 文件 | 说明 |
| --- | --- |
| `src/core/local/index.ts` | 本地音乐库：扫描、元数据、Mirror 到 `local` 列表、文件夹选择、自动扫描 |
| `src/utils/localMediaMetadata.ts` | 递归扫描文件夹、音频类型识别（mimeType + 扩展名兜底） |
| `src/core/voice/index.ts` | 语音指令分发、状态上报、提示开关 |
| `src/screens/Home/Views/Setting/settings/List/LocalMusic.tsx` | 设置项 UI |
| `src/config/constant.ts` | `LOCAL_LIST_ID`、默认页面 |
| `src/config/defaultSetting.ts` / `src/types/app_setting.d.ts` | 新增设置项 |
| `android/.../voice/*.java` | 10 个原生类 |
| `android/app/src/main/AndroidManifest.xml` | BYD 权限、组件、intent-filter |

### 启动性能（避免冷启动卡顿）

冷启动时**不做**任何重活，全部推到首屏渲染之后：

| 优化 | 位置 | 说明 |
| --- | --- | --- |
| 本地音乐初始化不再阻塞启动 | `src/core/init/index.ts` | 由 `await initLocalMusic()` 改为 `void`，不再挡在初始化链路上 |
| 重活延后 + 自动扫描冷却 | `src/core/local/index.ts` | 建列表后 `setTimeout` 1.2s 再修歌名/首次选列表；自动扫描再延 2.5s，且**10 分钟内扫过就跳过**（`@local_music_last_scan`） |
| 在线音源 SDK 延后 | `src/core/init/dataInit.ts` | `musicSdkInit()` 推后 800ms，让本地列表先出首屏 |
| 列表增量渲染（下拉分页） | `src/screens/Home/Views/Mylist/MusicList/List.tsx` | 首屏 60 条，滚动到底 `onEndReached` 每次 +60；不再一次性把几千条塞进 `FlatList` |
| 滚动位置写盘合并 | 同上 | 原每帧 `saveListPosition` 写存储 → 合并为 400ms 一次 |
| 分组页下拉分页 | `src/screens/Home/Views/LocalMusic/index.tsx` | 分组/歌曲都按滚动追加，`getItemLayout` 固定行高 |

> 说明：`@local_music_last_scan` 只在**扫描成功后**写入；失败不会进入冷却，下次启动仍会尝试。

---

## 三、编译

> 4 个 `react-native-*` 依赖是 lx-music 自己的 fork，已随仓库放在 `vendor/` 下，
> `package.json` 里用 `file:./vendor/<pkg>` 引用，**不需要访问 GitHub**，任何机器都能装。

### 环境要求

| 项 | 版本 |
| --- | --- |
| Node.js | 22（>=18 即可） |
| JDK | 17 |
| Android SDK | build-tools 34.0.0 / 35.0.0、platform android-36 |
| NDK | 26.1.10909125 |
| CMake | 3.22.1 |

### 本地编译（Windows 注意事项）

```bash
npm install --legacy-peer-deps --install-links   # --install-links：file: 依赖复制而不是软链
cd android
# release 用仓库自带的 android/app/debug.keystore 签名（RN 模板自带，可直接安装）
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# 产物：android/app/build/outputs/apk/release/*arm64-v8a.apk
```

Windows 上如果工程路径含中文（例如 `C:\Users\xxx\Desktop\音乐播放器`），会踩两个坑：

1. Gradle 调 node 时中文路径按 ANSI 传参变乱码 → `native_modules.gradle` 里的
   `Runtime.getRuntime().exec(...)` 需改成 `ProcessBuilder`（本仓库的 CI 是 Linux，无此问题）。
2. Kotlin / Hermes 不支持非 ASCII 路径 → 用 `mklink /J` 或 `New-Item -ItemType Junction`
   在纯英文路径下建一个联接指向工程，再在联接路径里编译。

另有沙箱/CI 差异：若运行环境禁止 Node 派生子进程（Metro 的 `jest-worker` 会 `spawn EPERM`），
改为「先在 Gradle 外单进程打包 JS」再让 Gradle 复用：

```bash
node node_modules/@react-native-community/cli/build/bin.js bundle \
  --platform android --dev false --entry-file index.js \
  --bundle-output android/app/src/main/assets/index.android.bundle \
  --assets-dest android/app/src/main/res --max-workers 1
# 然后给 @react-native/gradle-plugin 的 BundleHermesCTask 打 skip 补丁，再：
./gradlew assembleRelease -Drn.skipBundle=1 ...
```

正常环境（含 GitHub Actions）**不需要**这两步，直接 `assembleRelease` 即可。

### 用 GitHub Actions 编译（推荐，零本地环境）

仓库已带 `.github/workflows/build-android.yml`，Ubuntu 上自动装 SDK/NDK、装依赖、
跑 `assembleRelease` 并上传 APK。完整操作步骤：

```bash
# 1) 在本目录初始化并推到自己的 GitHub 仓库（.git 已被删除，需新建）
git init
git add .
git commit -m "feat: BYD car head unit adaptation + local music first"
git branch -M main
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

2) 打开仓库页面 → **Actions** 标签页（首次会提示启用）→ 左侧选
「Build Android APK (BYD 车机 / arm64)」→ 右侧 **Run workflow**：

| 输入 | 说明 |
| --- | --- |
| `appId` | 默认 `com.netease.cloudmusic.iot`（与参考 APK 同包名）；想用 `cn.toside.music.mobile` 就改这里 |
| `arch` | 默认 `arm64-v8a`（车机基本只有这个）；模拟器可用 `x86_64` |

3) 约 10–25 分钟后，进入这次 run 页面 → 底部 **Artifacts** 下载 `lx-music-byd-arm64-v8a.zip`，
解压得到：

| 文件 | 用途 |
| --- | --- |
| `lx-music-mobile-v1.9.4-arm64-v8a.apk` | 车机用（arm64-v8a，13 MB） |
| `lx-music-mobile-v1.9.4-universal.apk` | 包含全部 ABI 的通用包（27 MB，手机/模拟器调试用） |

拷进 U 盘装到车机。当前 CI 产物已实测：`package=com.netease.cloudmusic.iot`、
`versionName=1.9.4`、`versionCode=133003`（早期构建为 81003）、`minSdk=21`、`targetSdk=29`、debug 证书签名（可直接安装）。

4) **push 到 `main` 会自动构建**（工作流已配置 `push: branches: [main]`，改 `.md`/`docs/**` 不触发）；
打 `v*` 标签（`git tag v1.9.4-byd && git push --tags`）也会自动构建。

5) 换正式签名（可选）：`Settings → Secrets and variables → Actions` 添加
`KEYSTORE_BASE64`/`KEYSTORE_PASSWORD`/`KEY_ALIAS`/`KEY_PASSWORD`，并在
`android/app/build.gradle` 的 `signingConfigs` 里读取；不配置时用内置 debug 证书，产物同样可安装。

### 伪装包名

部分车机按包名做语音白名单（参考 APK 用的就是 `com.netease.cloudmusic.iot`）。
本移植**默认已伪装**成该包名（`android/app/build.gradle` 的 `applicationId` 默认值），
临时改用其它包名：

```bash
./gradlew assembleRelease -PappId=cn.toside.music.mobile
```

CI 里对应工作流的 `appId` 输入框。注意：换包名后可与参考 APK 共存，语音白名单是否生效取决于车机固件；
`FileProvider` 与 `taskAffinity` 都已参数化：`AndroidManifest.xml` 里是 `android:authorities="${applicationId}.provider"`、`android:taskAffinity="${applicationId}.voicerelay"`，会随 applicationId 自动跟随，无需手工改。

---

## 四、安装与使用（比亚迪车机）

1. 把 `*-arm64-v8a.apk` 拷到 U 盘，插车机 → 用文件管理器安装（需允许「未知来源」）。
2. 首次启动：`设置 → 列表设置 → 本地音乐 → 选择文件夹`，选中音乐所在目录（SAF 授权，重启后仍然有效）。
3. 扫描完成后回到「我的列表 → 本地音乐」，即整个曲库；点歌即播放，支持后台/歌词/封面。
4. 语音：直接说「播放 xxx」「我想听 xxx」「播放收藏」等，车机语音会把指令广播给本应用。

---

## 五、已知限制

- 参考 APK 的 JS 侧（Hermes 字节码）无法完整反编译，本移植的 JS 桥是**按原生代码语义重写**的，
  行为对齐但不等价于逐行还原。
- `eq`、`lanImport` 两个非 BYD 模块未移植。
- 语音点歌依赖在线搜索源（`设置 → 搜索 → 默认音源`），本地音乐播放不依赖网络。
- 本地音乐以「文件夹镜像」方式管理：在 `local` 列表里手动增删的歌曲，下次扫描会被覆盖。


---

## 六、自动发布与自动更新（GitHub Release）

### 1. 发布：push 即出包 + 自动写 Release

`.github/workflows/build-android.yml` 在 push 到 `main`（或手动触发）时：

1. 构建 arm64-v8a release APK；
2. 读取 `package.json` 的 `version` / `versionCode`，生成 tag `v{version}-{versionCode}`（例如 `v1.9.4-144`）；
3. 用「上一个 tag 以来的 commit 标题」生成更新备注（首次发布取最近 30 条）；
4. 调 `softprops/action-gh-release` 发布 Release，并把两个 APK（arm64-v8a / universal）作为 asset 上传；
5. 同时保留 Actions artifact，方便临时下载。

所以日常发版只需要：改代码 → 改 `versionCode`（+1）→ push。

### 2. 更新：App 内「检查更新」直接读 GitHub Release

`src/utils/version.js` 已改为：

- 请求 `https://api.github.com/repos/Love-and-exquisite/lx-music-mobile/releases/latest`；
- `tag_name`（如 `v1.9.4-144`）去掉前缀 `v` 即为新版本号，`body` 即更新说明；
- 下载时在该 Release 的 assets 中按本机 ABI 找 `*-{abi}.apk`（找不到退回 `*-universal.apk`），用 `browser_download_url` 下载；
- 下载完成调用 `installApk(path, APP_PROVIDER_NAME)` 拉起系统安装器。

版本比较用 `src/utils/compareVer`，因此 `1.9.4-143 < 1.9.4-144` 能正确判断；
当前版本字符串来自 `src/config/globalData.ts` 的 `process.versions.app = ${version}-${versionCode}`。

### 3. 关键前置条件（别踩坑）

- **FileProvider authority 必须等于 applicationId + ".provider"**：
  `src/config/constant.ts` 的 `APP_PROVIDER_NAME` 已改为 `com.netease.cloudmusic.iot.provider`，
  与 `AndroidManifest.xml` 中 `android:authorities="${applicationId}.provider"` 对齐。
  如果改了 `-PappId=xxx`，这里要同步改，否则安装器会抛 FileProvider 找不到 authority。
- AndroidManifest 需保留 `REQUEST_INSTALL_PACKAGES`（已存在），
  且首次安装时用户要允许「安装未知应用」。
- 仓库需为 **public**（本仓库是 public，App 才能不带 token 调 GitHub API）；私有仓库需在 App 里配 token。
- GitHub API 匿名限流为 60 次/小时/IP，正常使用足够。

### 4. 手动验证

```bash
# 看最新 release 的 tag 和 asset
curl -s https://api.github.com/repos/Love-and-exquisite/lx-music-mobile/releases/latest | grep -E '"tag_name"|"name"|browser_download_url'
```

在车机上：`设置 → 关于/版本 → 检查更新`，应显示新版本号与更新备注，点下载→安装即可。

## 十二、服务器曲库（Subsonic / Music Tag Web）

162 版新增「服务器曲库」入口（侧边栏「服务器曲库」），可直接浏览局域网音乐服务器上的专辑/艺术家并在线播放，适合车机不拷贝文件、用手机或 NAS 当曲库的场景。

- 兼容性：按 Subsonic API 1.16 实现，实测 Music Tag Web（`/rest/getAlbumList2`、`getArtists`、`getAlbum`、`stream`、`getCoverArt`）可用；服务器自带 `subsonic_token`，但直接用账号密码即可。
- 配置：进入「服务器曲库」→ 右上角齿轮 → 填「服务器地址（含 http:// 和端口）/ 用户名 / 密码」→ 连接。配置保存在本机（`bydsync_host/user/pass`）。
- 播放：歌曲以本地源形式进入播放器（`filePath` 为 `/rest/stream/?id=...` 的 http 流），支持 Range 拖动进度；封面用 `getCoverArt`（300px）。
- 数据源代码：`src/core/bydsync/index.ts`（API 客户端与 `toMusicInfo` 转换），视图：`src/screens/Home/Views/ServerMusic/index.tsx`。
- 注意：服务端曲库必须能被车机网络访问；用车机流量卡时填车机能访问的内网/公网地址。

## 十三、车机分屏 / 三分屏兼容

- 本应用是普通 Android 多窗口应用，**分屏（含三窗并排）的入口与界面上限由比亚迪车机系统/桌面控制**；应用只能声明“允许被调整窗口大小”并适配窄窗口布局，无法自行强制车机进入三分屏。
- `AndroidManifest.xml` 已按参考车机 APK 补齐：
  - `android:resizeableActivity="true"`（application 与 MainActivity）；
  - `<meta-data android:name="BYD_SUPPORT_SPLIT_ACTIVITY" android:value="@integer/byd_support_split_activity"/>`：
    与参考 APK 一样使用**整数资源**而非字面量 `true`（默认 0，`values-v32` 为 1），兼容按 `getInt` 读取的比亚迪框架；
  - MainActivity 下的 `<layout android:minWidth="320dp" android:minHeight="240dp"/>`，声明多窗口最小宽度/高度。
- 窄窗口下应用按宽高比（`src/utils/hmi.ts`，`width / height > 1.2` 为横屏车机布局）自动切换到手机竖屏 + 底部导航布局；是否被车机桌面列入分屏/三分屏可选应用仍取决于具体车型与固件白名单。
