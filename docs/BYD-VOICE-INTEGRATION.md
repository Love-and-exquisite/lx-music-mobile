# 比亚迪 DiLink 车机语音接入指南（实测版）

> 本文基于本仓库在比亚迪车机上的实测结果整理，适用于「把自己的 Android 音乐应用接进小迪语音」这个场景。
> 车机系统：DiLink（小迪语音 `com.byd.autovoice` v15.3.140.13 系列，语音引擎 `com.byd.autovoice.engine`）。

## 一、整体架构：小迪是怎么“叫”起一个音乐 App 的

```
用户说话
  │
  ▼
com.byd.autovoice.engine（ASR 识别 + NLU 意图）
  │
  ▼
com.byd.autovoice（决策层，system uid）
  │
  ├─ ① 打开应用：按「应用名 → 包名」映射，或读默认音乐设置 MUSIC_SWITCH
  │      → startActivity(ACTION_MAIN)  ├─ 你只需要一个正常的启动 Activity
  │
  ├─ ② 指令广播：Intent().setAction("com.byd.action.AUTOVOICE_*").setPackage(目标包)
  │      → sendBroadcast(extras)        ├─ 你声明 Receiver 就能收到
  │      → 你回执靠 ③
  │
  ├─ ③ AIDL 注册/回执：bindService("com.byd.action.AUTOVOICE_MEDIA_REGISTER")
  │      → IBydMediaAIDL.P2(目标包, 你的包, 媒体类型, listener)
  │      → 你实现 listener(v0/D4/F0)，并用 IBydMediaCallback.H0(你的包, resultJson) 回执
  │      → 同时可发 com.byd.action.AUTOVOICE_COMMON_RESULT 广播
  │
  └─ ④（本仓库自加的兜底）无障碍抢答：读小迪屏幕上的「播放XXX」文字，自己搜播
```

三条主通道互相独立，**推荐全部实现**；④ 只在 ② 拿不到歌名时兜底。

## 二、实测已通过的语音指令

| 你这样说 | 小迪的实际动作 | 本仓库的处理 |
|---|---|---|
| 打开音乐 / 打开网易云音乐 | ① `startActivity(ACTION_MAIN)`（带歌名时也走这里，歌名不带） | `MainActivity.onNewIntent` → 续播上次歌曲/当前列表第一首 |
| 播放毛不易的尘海 | ② `com.byd.action.AUTOVOICE_SEARCH`（extras 带歌名/歌手） | `VoiceReceiver` → `searchPlay` → 本地优先搜索并播放 |
| 暂停播放 / 继续播放 | ② 控制类 action 或 `cn.kuwo.kwmusicauto.action.MEDIA_BUTTON`（`EXTRA=pause/play`） | `player` 指令 → `pause()` / `play()` |
| 下一首 / 上一首 | ② `MEDIA_BUTTON`（`EXTRA=next/prev`） | `player` → `playNext()` / `playPrev()` |
| 关闭音乐 | ② `MEDIA_BUTTON`（`EXTRA=stop` 或 `pause`） | `player` → 暂停（默认 toggle） |
| 我的收藏 | ② `AUTOVOICE_PLAY_FAVORITE` | `playFavorite` → 播放「我的收藏」列表 |
| 随便听听 / 推荐 | ② `AUTOVOICE_PLAY_RANDOM / RECOMMEND / JUMP_TO` | `continuePlay` |

> 关键点：**歌名只会出现在 `AUTOVOICE_SEARCH` 的 extras 里**。小迪的键名不一定叫 `EXTRA_KEYWORDS_SEARCH`，所以要做通用兜底解析（见第四节）。

## 三、最小接入清单（新 App 照这个做）

### 1. 让系统“认得出”你

- **包名**：`com.byd.autovoice` 内部有白名单（`MediaApi.<clinit>`），包含：
  `cn.kuwo.kwmusiccar`、`com.kugou.android.auto`、`com.ximalaya.ting.android.car`、`cmgyunting.vehicleplayer.cnr`、`com.tencent.qqmusic`、`com.tencent.qqmusiccar`、`com.netease.cloudmusic`、`com.netease.cloudmusic.iot` 等。
  不在白名单里也能靠“默认音乐”工作，但点歌可能被忽略。
- **应用名**：小迪还有一张「中文名 → 包名」映射（`MediaApi.g`）：`网易云音乐 / 网易云 / 酷我 / 酷狗 / QQ音乐 / 喜马拉雅 / 云听 / 蓝牙 / 本地 …`。
  名字对上，喊「打开网易云音乐」就会拉起你。
- **默认音乐**：`MUSIC_SWITCH` 存在小迪自己的 greenDAO 库里（键值对），默认 `com.byd.mediacenter`；用户在车机「默认音乐」里选你即可，重启后可能被重置，需要重新设。

### 2. Manifest：声明广播接收器

```xml
<receiver android:name=".voice.VoiceReceiver" android:exported="true">
  <intent-filter>
    <action android:name="com.byd.action.AUTOVOICE_SEARCH" />
    <action android:name="com.byd.action.AUTOVOICE_SEARCH_PLUS" />
    <action android:name="com.byd.action.AUTOVOICE_PLAY_FAVORITE" />
    <action android:name="com.byd.action.AUTOVOICE_PLAY_RANDOM" />
    <action android:name="com.byd.action.AUTOVOICE_PLAY_LATELY" />
    <action android:name="com.byd.action.AUTOVOICE_PLAY_DOWNLOAD" />
    <action android:name="com.byd.action.AUTOVOICE_RECOMMEND" />
    <action android:name="com.byd.action.AUTOVOICE_JUMP_TO" />
    <!-- 酷我兼容别名，小迪历史上也会发这些 -->
    <action android:name="cn.kuwo.kwmusicauto.action.STARTAPP" />
    <action android:name="cn.kuwo.kwmusicauto.action.SEARCH_MUSIC" />
    <action android:name="cn.kuwo.kwmusicauto.action.PLAY_MUSIC" />
    <action android:name="cn.kuwo.kwmusicauto.action.MEDIA_BUTTON" />
    <action android:name="cn.kuwo.kwmusicauto.action.JUMP" />
  </intent-filter>
</receiver>
```

### 3. 解析 extras（歌名/歌手）

先按已知键取，取不到就扫全部 String 型 extras 兜底：

```java
String keyword = extras.getString("EXTRA_KEYWORDS_SEARCH");
String artist  = extras.getString("EXTRA_ARTIST_SEARCH");
if (isEmpty(keyword)) keyword = extractQuery(extras);   // 通用兜底
if (isEmpty(artist))  artist  = extractSinger(extras);
```

`extractQuery` 的过滤规则（本仓库 `VoiceReceiver.java` 实现）：
- 跳过 `android.*` 的系统键；
- 跳过包名/URL（`cn.`、`com.`、`http` 开头，或含 `/`）、`true/false`、纯数字；
- 命中优先级：包含 `KEYWORD/SONG/NAME/QUERY/TEXT/CONTENT` 的键 > 任意第一个合法字符串；
- 剥掉口头前缀：`播放/来一首/我想听/放首/听听…`、英文 `play/song/search…`。

### 4. 上报播放状态（很重要，否则它会以为你没响应）

```java
Intent i = new Intent("com.byd.action.NOTIFY_AUTOVOICE_CURRENT_STATE");
i.setPackage("com.byd.autovoice");
i.putExtra("EXTRA_PACKAGE_NAME", getPackageName());
i.putExtra("EXTRA_PALY_STATE", playing ? 1 : 0);   // 注意系统拼写就是 PALY
i.putExtra("EXTRA_PROGRAM_NAME", title);
i.putExtra("EXTRA_PROGRAM_TAGS", artist);
i.putExtra("EXTRA_APPLICATION_TYPE", "MUSIC");
sendBroadcast(i);
```

### 5. 注册 + AIDL 回执

- 传统注册：发 `com.byd.action.FUNCTION_UPDATE` 给 `com.byd.autovoice`，带 `EXTRA_PACKAGE_NAME / EXTRA_APPLICATION_TYPE=MUSIC / ISCONTROL=true / EXTRA_SERVICE_NAME=包名/你的 MediaBrowserService`；
- 新协议：bind `Intent("com.byd.action.AUTOVOICE_MEDIA_REGISTER").setPackage("com.byd.autovoice")`，
  服务里 `IBydMediaAIDL` 的 transact code：`1=U4(pkg, int[] types, listener)`、`2=P2(targetPkg, pkg, types, listener)`、`3=p3(userId, pkg, types, listener)`、`4=i6(String)`、`5=F0(String key,String def)→String`；
- 回执：`IBydMediaCallback.H0(mediaApp, resultJson)`，同时发 `com.byd.action.AUTOVOICE_COMMON_RESULT`，extras：`mediaApp`、`result`；
- **回执码**：成功 `code=12`，失败/超时 `code=15`；结果 JSON 键：`mediaType`、`mediaSource`、`playStatus`。

> 实测：把回执改成 `12` + 提供 `MediaBrowserService` 之后，小迪才开始把 `AUTOVOICE_SEARCH` 真正投给我们。

### 6. MediaBrowserService（让系统“看得见”你）

```xml
<service android:name=".voice.BydMediaBrowserService" android:exported="true">
  <intent-filter>
    <action android:name="android.media.browse.MediaBrowserService" />
  </intent-filter>
</service>
```
实现 `onGetRoot / onLoadChildren / onSearch` 即可；面板里出现 `media browse svc: N (self=yes)` 说明注册成功。

## 四、调试方法

- **应用内面板**：设置 → 列表设置 → 车机语音 → 能看到最近注册、最近指令、广播探测、AIDL 状态、最近 12 行日志；
- **日志 TAG**：`VoiceCommand`（广播）、`VoiceRegistrar`（注册）、`VoiceModule`（JS 桥）、`VoiceA11y`（无障碍）；
  `adb logcat -s VoiceCommand VoiceRegistrar VoiceModule`；
- **模拟广播**（需要 adb）：
  ```bash
  adb shell am broadcast -a com.byd.action.AUTOVOICE_SEARCH \
    -n com.你的包名/.voice.VoiceReceiver --es EXTRA_KEYWORDS_SEARCH 晴天
  ```
- **发测试广播按钮**：应用内「发测试广播」会模拟一条 `searchPlay`。

## 五、常见坑

1. **`EXTRA_PALY_STATE` 拼写错误**是小迪自己的历史遗留，必须照抄；
2. **R8/混淆**：Release 包会重命名类，反射/诊断类名会变，日志里看到 `a.a.a` 属正常；
3. **`targetSdk`**：车机多为 Android 10/11（API 29/30），`targetSdk 29` 最稳；太高会触发后台/前台服务限制；
4. **默认音乐被重置**：小迪启动时会清 `MUSIC_SWITCH`，需要重新在车机设置里选；
5. **广播是定向的**（`setPackage`），所以必须让目标包解析到你：靠白名单包名、默认音乐、或名字映射；
6. **无障碍服务**在车机上容易被系统杀，且部分车机隐藏了「无障碍」设置入口；
7. **Toast 提示**可以在设置里关（「显示语音指令提示」），只是调试用。

## 六、本仓库代码地图

| 文件 | 作用 |
|---|---|
| `android/.../voice/VoiceReceiver.java` | 广播接收与分发（含 extras 兜底解析） |
| `android/.../voice/VoiceRegistrar.java` | `FUNCTION_UPDATE` 注册 + 状态上报 |
| `android/.../voice/BydMediaAidl.java` | AIDL 注册、listener 桩、回执 |
| `android/.../voice/BydMediaBrowserService.java` | MediaBrowserService 实现 |
| `android/.../voice/VoiceDiagnostics.java` | 诊断信息采集（面板数据源） |
| `android/.../voice/VoiceAccessibilityService.java` | 无障碍抢答兜底 |
| `src/core/voice/index.ts` | JS 侧命令处理（搜歌、播放控制、状态上报） |
| `android/.../voice/SpeechModule.java` | 应用内「语音输入」：自己录音 / 系统语音对话框 / 拉起小迪三种通道，把说的话变成文字 |
| `src/core/speech/index.ts` | JS 侧语音输入封装（权限、通道回退、错误码） |
| `src/components/common/VoiceInputButton.tsx` | 搜索框旁的「语音」按钮 |
| `src/screens/Home/Views/Setting/settings/List/LocalMusic.tsx` | 设置页可视化面板 |

---

### 如果你要做的是“另一个 App”

把上面 1–6 抄过去即可，**不用改小迪、不用 root**。最小可用版本 = Manifest Receiver + extras 兜底解析 + `NOTIFY_AUTOVOICE_CURRENT_STATE` 状态上报 + `MediaBrowserService`。AIDL 注册可以后加，实测它对“点歌能不能到”影响很大。

---

## 七、应用内语音输入（点按钮说话 → 变成搜索词）

前面几节是「小迪 → 本应用」的下行通道；这一节是反方向：**用户主动点应用里的「语音」按钮**，
把说的话取回来填进搜索框（歌名/歌手），适合车机上打字麻烦的场景。

入口：搜索页输入框右侧的「语音」按钮（`src/components/common/VoiceInputButton.tsx`）。
点击后按可靠性依次尝试三条通道，任一成功即返回文字并直接触发搜索：

| 通道 | 实现 | 前提 | 说明 |
|---|---|---|---|
| `system` | `android.speech.SpeechRecognizer` | 车机存在识别服务 + 录音权限 | 最直接，能拿到结果；权限在首次点击时申请 |
| `dialog` | `RecognizerIntent.ACTION_RECOGNIZE_SPEECH` 对话框 | 车机有语音输入界面 | 由系统界面录音，**不需要**录音权限 |
| `assistant` | 拉起小迪（`com.byd.autovoice`），截获它发给本应用的 `AUTOVOICE_SEARCH` 广播里的歌名 | 本应用是车机「默认音乐」（见第三节） | 兼容性最好；捕获期间的指令只当输入文字，不会顺带播放 |

实现要点：

- 原生模块名 `SpeechModule`（`android/.../voice/SpeechModule.java`），已注册进 `VoicePackage`；
- `assistant` 通道靠 `VoicePendingStore.setCapture()` 占住下一条带歌名的指令：`VoiceReceiver.dispatch`
  在捕获模式下把文字交给监听者并 **直接 return**，既不落盘也不转发 JS；
- 超时（默认 15s）无结果会 reject `E_TIMEOUT`，JS 侧映射成 `timeout` 并提示重试；
- 录音权限：`AndroidManifest.xml` 已声明 `RECORD_AUDIO`，JS 侧用 `PermissionsAndroid` 申请；
- 调试：`adb logcat -s VoiceSpeech`（语音输入）、`VoiceCommand`（广播捕获）。

```bash
# 验证 assistant 通道：先确保本应用是车机「默认音乐」，再说「播放晴天」
adb shell am broadcast -a com.byd.action.AUTOVOICE_SEARCH \
  -n com.你的包名/.voice.VoiceReceiver --es EXTRA_KEYWORDS_SEARCH 晴天
```
