package cn.toside.music.mobile.wg;

import android.app.Activity;
import android.content.Intent;
import android.net.VpnService;
import android.text.TextUtils;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.wireguard.android.backend.Backend;
import com.wireguard.android.backend.BackendException;
import com.wireguard.android.backend.GoBackend;
import com.wireguard.android.backend.Tunnel;
import com.wireguard.config.BadConfigException;
import com.wireguard.config.Config;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.StringReader;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * WireGuard VPN 原生模块（wireguard-android GoBackend）。
 *
 * 连接时把本应用写入 IncludedApplications，实现仅本 App 走隧道，
 * 车机里其他 App（服务端曲库、OTA、系统服务等）的网络不受影响。
 */
public class WgModule extends ReactContextBaseJavaModule {
  public static final String NAME = "WgModule";
  private static final String TAG = "WgModule";
  /** Tunnel 名需符合 [a-zA-Z0-9_=+.-]{1,15} */
  private static final String TUNNEL_NAME = "bydmusic";
  /** 系统 VPN 授权框的 requestCode */
  private static final int REQUEST_CODE_PREPARE = 0x5747;

  private static final Object LOCK = new Object();

  private Backend backend;
  private boolean isDestroyed;
  /** 等待系统 VPN 授权结果的 Promise */
  private Promise preparePromise;

  /**
   * GoBackend.getState() 用引用相等（currentTunnel == tunnel）判断状态，
   * 所以必须全程复用同一个 Tunnel 实例，否则永远读到 DOWN。
   */
  private final Tunnel tunnel = new SimpleTunnel(TUNNEL_NAME);

  private final ActivityEventListener activityEventListener = new ActivityEventListener() {
    @Override
    public void onActivityResult(final Activity activity, final int requestCode, final int resultCode, final Intent data) {
      if (requestCode != REQUEST_CODE_PREPARE) return;
      final Promise p = preparePromise;
      preparePromise = null;
      if (p == null) return;
      try {
        p.resolve(VpnService.prepare(getReactApplicationContext()) == null ? "granted" : "denied");
      } catch (Throwable t) {
        p.reject(wgErrorCode(t), message(t));
      }
    }

    @Override
    public void onNewIntent(final Intent intent) {
    }
  };

  public WgModule(ReactApplicationContext reactContext) {
    super(reactContext);
    reactContext.addActivityEventListener(activityEventListener);
  }

  @Override
  public String getName() {
    return NAME;
  }

  @Override
  public void invalidate() {
    isDestroyed = true;
    try {
      getReactApplicationContext().removeActivityEventListener(activityEventListener);
    } catch (Throwable ignored) {
      // ignore
    }
    final Promise p = preparePromise;
    preparePromise = null;
    if (p != null) p.resolve("cancelled");
    synchronized (LOCK) {
      try {
        if (backend != null) {
          backend.setState(tunnel, Tunnel.State.DOWN, null);
          backend = null;
        }
      } catch (Throwable ignored) {
        // ignore
      }
    }
    super.invalidate();
  }

  private Backend getBackend() {
    if (backend == null) backend = new GoBackend(getReactApplicationContext());
    return backend;
  }

  /** @return 例如 "wireguard-go 0.0.20211230" */
  @ReactMethod
  public void getVersion(final Promise p) {
    new Thread(() -> {
      try {
        p.resolve(getBackend().getVersion());
      } catch (Throwable t) {
        p.reject(wgErrorCode(t), message(t));
      }
    }).start();
  }

  /** @return 系统是否已授予本 App VPN 权限。 */
  @ReactMethod
  public void isPrepared(final Promise p) {
    try {
      p.resolve(VpnService.prepare(getReactApplicationContext()) == null);
    } catch (Throwable t) {
      p.reject(wgErrorCode(t), message(t));
    }
  }

  /**
   * 请求 VPN 授权，等用户在系统弹框操作完再返回。
   *
   * @return already 已授权 / granted 刚授权 / denied 被拒绝 / cancelled 无法弹框
   */
  @ReactMethod
  public void prepare(final Promise p) {
    final Intent intent;
    try {
      intent = VpnService.prepare(getReactApplicationContext());
    } catch (Throwable t) {
      p.reject(wgErrorCode(t), message(t));
      return;
    }
    if (intent == null) {
      p.resolve("already");
      return;
    }
    final Activity activity = getCurrentActivity();
    if (activity == null) {
      p.resolve("cancelled");
      return;
    }
    if (preparePromise != null) {
      // 已有一次授权请求在等结果，直接复用
      p.resolve("pending");
      return;
    }
    preparePromise = p;
    try {
      activity.startActivityForResult(intent, REQUEST_CODE_PREPARE);
    } catch (Throwable t) {
      preparePromise = null;
      p.reject(wgErrorCode(t), message(t));
    }
  }

  /** @return 是否连接成功 */
  @ReactMethod
  public void connect(final String conf, final Promise p) {
    if (TextUtils.isEmpty(conf)) {
      p.reject("E_PARAM", "WireGuard 配置为空");
      return;
    }
    new Thread(() -> {
      synchronized (LOCK) {
        try {
          final Config config = parseConfig(conf);
          final Tunnel.State state = getBackend().setState(tunnel, Tunnel.State.UP, config);
          p.resolve(state == Tunnel.State.UP);
        } catch (Throwable t) {
          p.reject(wgErrorCode(t), message(t));
        }
      }
    }).start();
  }

  @ReactMethod
  public void disconnect(final Promise p) {
    new Thread(() -> {
      synchronized (LOCK) {
        try {
          final Tunnel.State state = getBackend().setState(tunnel, Tunnel.State.DOWN, null);
          p.resolve(state == Tunnel.State.DOWN);
        } catch (Throwable t) {
          p.reject(wgErrorCode(t), message(t));
        }
      }
    }).start();
  }

  /** @return 隧道是否正在运行 */
  @ReactMethod
  public void isConnected(final Promise p) {
    new Thread(() -> {
      try {
        p.resolve(getBackend().getState(tunnel) == Tunnel.State.UP);
      } catch (Throwable t) {
        p.reject(wgErrorCode(t), message(t));
      }
    }).start();
  }

  /** @return { up, version, authorized } */
  @ReactMethod
  public void getStatus(final Promise p) {
    new Thread(() -> {
      try {
        final WritableMap result = Arguments.createMap();
        result.putBoolean("up", getBackend().getState(tunnel) == Tunnel.State.UP);
        result.putString("version", backend.getVersion());
        result.putBoolean("authorized", VpnService.prepare(getReactApplicationContext()) == null);
        p.resolve(result);
      } catch (Throwable t) {
        p.reject(wgErrorCode(t), message(t));
      }
    }).start();
  }

  /**
   * 应用级分流：解析前把本应用写进 IncludedApplications，
   * 并删掉配置里的 IncludedApplications / ExcludedApplications
   * （二者同时非空会让 Interface.Builder 抛 BAD_CONFIG）。
   */
  private Config parseConfig(final String conf) throws IOException, BadConfigException {
    final String pkg = getReactApplicationContext().getPackageName();
    final String[] lines = conf.split("\\r\\n|\\r|\\n");
    final List<String> out = new ArrayList<>(lines.length + 2);
    boolean sawInterface = false;
    boolean inInterface = false;
    for (final String line : lines) {
      final String trimmed = line.trim();
      if (trimmed.equalsIgnoreCase("[Interface]")) {
        sawInterface = true;
        inInterface = true;
        out.add(line);
        out.add("IncludedApplications = " + pkg);
        continue;
      }
      if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
        inInterface = trimmed.equalsIgnoreCase("[Interface]");
      }
      if (inInterface) {
        final int eq = trimmed.indexOf('=');
        final String key = eq < 0 ? null : trimmed.substring(0, eq).trim().toLowerCase(Locale.ENGLISH);
        if (key != null && (key.equals("includedapplications") || key.equals("excludedapplications"))) {
          continue;
        }
      }
      out.add(line);
    }
    if (!sawInterface) {
      out.add(0, "IncludedApplications = " + pkg);
      out.add(0, "[Interface]");
    }
    // 不用 String.join：minSdk 21 上 java.lang.String.join 需要 API 26
    final StringBuilder sb = new StringBuilder(conf.length() + 64);
    for (int i = 0; i < out.size(); i++) {
      if (i > 0) sb.append('\n');
      sb.append(out.get(i));
    }
    return Config.parse(new BufferedReader(new StringReader(sb.toString())));
  }

  private String wgErrorCode(final Throwable t) {
    if (t instanceof BackendException) {
      final BackendException.Reason reason = ((BackendException) t).getReason();
      if (reason == BackendException.Reason.VPN_NOT_AUTHORIZED) return "E_VPN_NOT_AUTHORIZED";
      if (reason == BackendException.Reason.UNABLE_TO_START_VPN) return "E_UNABLE_TO_START_VPN";
      return "E_BACKEND";
    }
    if (t instanceof BadConfigException) return "E_BAD_CONFIG";
    if (t instanceof IllegalArgumentException) return "E_PARAM";
    if (t instanceof SecurityException) return "E_PERMISSION";
    return "E_UNKNOWN";
  }

  private String message(final Throwable t) {
    final String msg = t.getMessage();
    if (msg == null || msg.trim().length() == 0) return t.getClass().getSimpleName();
    return msg;
  }

  private static final class SimpleTunnel implements Tunnel {
    private final String name;

    private SimpleTunnel(final String name) {
      this.name = name;
    }

    @Override
    public String getName() {
      return name;
    }

    @Override
    public void onStateChange(final Tunnel.State state) {
      // no-op：状态通过 setState 返回值回传 JS
    }
  }
}