# 节点加速（WireGuard，仅本应用分流）

车机用 4G 时，家里/内网的服务端曲库（Music Tag Web、Subsonic）通常访问不到。
本版本内置了 WireGuard 客户端，把这条链路单独打通，并且**只让本应用走隧道**。

## 为什么是「仅本应用分流」

连接时把应用的包名（车机上安装后的实际包名，例如 `com.netease.cloudmusic.iot`）
写进 WireGuard 配置的 `IncludedApplications`，再由 `GoBackend`（wireguard-android）
在建立 `VpnService` 时调用 `addAllowedApplication(pkg)`。

因此：

- 只有音乐播放器自己的 socket 进隧道；
- 车机里其他 App（OTA、导航、系统服务、其他音源）完全不受影响；
- 不需要 root，不需要改系统路由表，退出应用后隧道也不会把整车网络带偏。

## 使用步骤

1. 打开「设置 → 网络」；
2. 把 WireGuard 客户端导出的配置（`[Interface]` / `[Peer]` 全文）粘贴进输入框；
3. 点「保存配置」；
4. 点「连接」，首次会弹出系统的 VPN 授权框，允许后自动继续连接；
5. 需要开机自动连的话，勾选「启动时自动连接」。

配置里如果原本写了 `DNS = ...`，隧道内解析会走该 DNS；只填 IP 访问服务端时可以不写。
`IncludedApplications` / `ExcludedApplications` 由程序接管，手写会被忽略。

## 与服务端曲库的关系

WireGuard 打通链路后，在同一个「网络」页里把服务端地址（例如
`http://10.168.3.150:8001`）、账号、密码填好并「保存并连接」，
回到「服务端曲库」就能浏览和播放了。

## 实现位置

| 位置 | 作用 |
| --- | --- |
| `android/app/src/main/java/cn/toside/music/mobile/wg/WgModule.java` | 原生模块：`prepare` / `connect` / `disconnect` / `getStatus`，负责写 `IncludedApplications` |
| `android/app/src/main/java/cn/toside/music/mobile/wg/WgPackage.java` | React Native 包注册 |
| `src/core/wg/index.ts` | JS 封装与配置持久化（`wg_conf` / `wg_auto_connect`） |
| `src/core/wg/init.ts` | 启动时按配置自动连接 |
| `src/screens/Home/Views/Setting/settings/Network.tsx` | 「设置 → 网络」界面 |

## 已知限制

- 依赖 `com.wireguard.android:tunnel`（Go 实现的用户态 WireGuard），因此每个 ABI 的 APK
  会增大约 3–4 MB；安装包是按 ABI 分别产出的，arm64 车机只用 `arm64-v8a` 那个即可。
- 系统 VPN 授权一旦被用户拒绝，需要在系统设置里重置应用偏好或重新点「连接」再授权。
- 隧道建立失败的错误码会以 toast 形式显示（`E_VPN_NOT_AUTHORIZED`、
  `E_UNABLE_TO_START_VPN`、`E_BAD_CONFIG` 等），便于定位是授权、配置还是内核层问题。

## 连上了 VPN 但服务端曲库连不上？

最常见的原因是 WireGuard 配置里的 `AllowedIPs` 没有覆盖服务端曲库的地址。
例如配置只写了 `AllowedIPs = 10.7.0.0/24`（隧道网段），而服务端曲库是
`http://10.168.3.150:8001`，发往 `10.168.3.150` 的包不会进入隧道，只会走蜂窝网
并超时。

现在连接前会自动从「服务端曲库」地址中取出主机名并解析出 IP，以 `/32`
（IPv6 为 `/128`）追加到每个 `[Peer]` 的 `AllowedIPs` 后面，原有条目保持不变，
所以内网地址无需手动改配置。填写服务端地址时建议直接写内网 IP，而不是域名。

仍连不上时可依次检查：

1. 在「设置 → 网络」连接 VPN 后，界面会显示「服务端曲库连通性」。失败时括号里是
   具体报错，可据此判断是网络不通还是账号问题。
2. 服务端曲库地址与端口要在车机所在位置可访问——WireGuard 对端（路由器/服务器）
   需要允许转发到内网，或 WireGuard 服务端本身就在那台内网机器上。
3. 域名形式的主机需要车机当前网络的 DNS 能在连接前解析；内网域名建议直接写 IP。
4. 部分运营商网络会拦截 WireGuard 的 UDP 端口，可尝试更换对端端口。
