package cn.toside.music.mobile.voice;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.IBinder;
import android.util.Log;

import java.util.Locale;

/**
 * 比亚迪语音助手（com.byd.autovoice）媒体接入桥。
 *
 * 之前只做了「广播注册 + 广播指令」，但车机助手实际走的是 AIDL：
 *   1) App 绑定 com.byd.autovoice 的 BYDMediaService（action com.byd.action.AUTOVOICE_MEDIA_REGISTER）
 *   2) 绑定成功后调用 IBydMediaAIDL.P2(targetPkg, pkg, mediaTypes, listener) 注册自己
 *   3) 助手把指令通过 IBydMediaListener.v0/D4/F0(method, param) 直接回调过来
 *   4) App 通过 IBydMediaCallback.H0(mediaApp, result) 回包
 * 只有完成这套注册，助手才会把「打开音乐 / 播放 XX」派发给我们。
 */
public final class BydVoiceBridge {
  private static final String TAG = "VoiceAidl";

  public static final String PKG_ASSISTANT = "com.byd.autovoice";
  public static final String ACTION_REGISTER = "com.byd.action.AUTOVOICE_MEDIA_REGISTER";

  /** 车机语音引擎/助手「拉起应用」类广播（不同固件叫法不同，全部监听）。 */
  public static final String ACTION_APP_LAUNCH = "com.byd.action.VOICE_ENGINE_APP_LAUNCH";
  public static final String ACTION_TTS_APP_LAUNCH = "com.byd.action.TTS_APP_LAUNCH";
  public static final String ACTION_FULL_SCREEN = "com.byd.action.AUTOVOICE_FULL_SCREEN";
  public static final String ACTION_OPEN_LIST = "com.byd.action.AUTOVOICE_OPEN_LIST";

  public static final String ACTION_COMMON_CONTROL = "com.byd.action.AUTOVOICE_COMMON_CONTROL";
  public static final String ACTION_COMMON_OPERATION = "com.byd.action.AUTOVOICE_COMMON_OPERATION";
  public static final String ACTION_COMMON_QUERY = "com.byd.action.AUTOVOICE_COMMON_QUERY";

  private static final String EXTRA_CONTROL_METHOD = "EXTRA_COMMON_CONTROL_METHOD";
  private static final String EXTRA_CONTROL_PARAM = "EXTRA_COMMON_CONTROL_PARAM";
  private static final String EXTRA_OPERATION_METHOD = "EXTRA_COMMON_OPERATION_METHOD";
  private static final String EXTRA_OPERATION_PARAM = "EXTRA_COMMON_OPERATION_PARAM";
  private static final String EXTRA_QUERY_METHOD = "EXTRA_COMMON_QUERY_METHOD";
  private static final String EXTRA_QUERY_PARAM = "EXTRA_COMMON_QUERY_PARAM";

  /** 声明支持的音乐能力（助手侧 mediaTypes 取值 1..18）。 */
  private static final int[] MEDIA_TYPES = new int[]{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18};

  private static Context appContext;
  private static BydMediaAidl remote;
  private static BydMediaCallback callback;
  private static boolean bindRequested;
  private static boolean registered;

  private static final BydMediaListenerStub LISTENER = new BydMediaListenerStub(new BydMediaListenerStub.Handler() {
    @Override
    public void onCallback(IBinder cb) {
      callback = new BydMediaCallback(cb);
      Log.i(TAG, "callback bound");
    }

    @Override
    public void onControl(String method, String param) {
      handle("control", method, param);
    }

    @Override
    public void onOperation(String method, String param) {
      handle("operation", method, param);
    }

    @Override
    public void onQuery(String method, String param) {
      handle("query", method, param);
    }
  });

  private static final ServiceConnection CONN = new ServiceConnection() {
    @Override
    public void onServiceConnected(ComponentName name, IBinder service) {
      remote = new BydMediaAidl(service);
      registerRemote();
    }

    @Override
    public void onServiceDisconnected(ComponentName name) {
      remote = null;
      registered = false;
    }

    @Override
    public void onBindingDied(ComponentName name) {
      remote = null;
      registered = false;
      bindRequested = false;
      start(appContext);
    }

    @Override
    public void onNullBinding(ComponentName name) {
      bindRequested = false;
      Log.w(TAG, "null binding from " + name);
    }
  };

  private BydVoiceBridge() {
  }

  public static synchronized void start(Context context) {
    if (context == null) return;
    if (appContext == null) appContext = context.getApplicationContext();
    if (bindRequested || remote != null) return;
    Intent intent = new Intent(ACTION_REGISTER).setPackage(PKG_ASSISTANT);
    try {
      bindRequested = context.getApplicationContext().bindService(intent, CONN, Context.BIND_AUTO_CREATE);
      Log.i(TAG, "bind " + PKG_ASSISTANT + " -> " + bindRequested);
      VoiceDiagnostics.recordAction(appContext, "aidl", "bind=" + bindRequested);
    } catch (Exception e) {
      bindRequested = false;
      Log.w(TAG, "bind failed", e);
    }
  }

  /** 强制重连（手动「重新注册」时调用）。 */
  public static synchronized void restart(Context context) {
    if (context != null && appContext == null) appContext = context.getApplicationContext();
    try {
      if (bindRequested && appContext != null) appContext.unbindService(CONN);
    } catch (Exception ignored) {
    }
    remote = null;
    callback = null;
    registered = false;
    bindRequested = false;
    start(context);
  }

  private static void registerRemote() {
    BydMediaAidl r = remote;
    if (r == null || appContext == null) return;
    String pkg = appContext.getPackageName();
    try {
      r.register(PKG_ASSISTANT, pkg, MEDIA_TYPES, LISTENER);
      registered = true;
      Log.i(TAG, "registered pkg=" + pkg);
      VoiceDiagnostics.recordAction(appContext, "aidl", "register ok pkg=" + pkg);
    } catch (Exception e) {
      registered = false;
      Log.w(TAG, "register failed", e);
      VoiceDiagnostics.recordAction(appContext, "aidl", "register failed " + e);
    }
  }

  public static boolean isRegistered() {
    return registered;
  }

  /** 广播兜底：部分车机固件会走广播而不是 AIDL 回调。 */
  public static void onBroadcast(Context context, Intent intent) {
    if (context == null || intent == null) return;
    if (appContext == null) appContext = context.getApplicationContext();
    String action = intent.getAction();
    if (action == null) return;
    if (ACTION_REGISTER.equals(action)) {
      start(context);
      return;
    }
    if (ACTION_APP_LAUNCH.equals(action) || ACTION_TTS_APP_LAUNCH.equals(action)
      || ACTION_FULL_SCREEN.equals(action) || ACTION_OPEN_LIST.equals(action)) {
      String target = intent.getStringExtra("EXTRA_PACKAGE_NAME");
      if (target == null) target = intent.getStringExtra("packageName");
      VoiceDiagnostics.recordAction(context, "appLaunch", action + "|target=" + target + "|" + summarizeExtras(intent));
      launchSelf(context);
      return;
    }
    if (ACTION_COMMON_CONTROL.equals(action)) {
      handle("control", intent.getStringExtra(EXTRA_CONTROL_METHOD), intent.getStringExtra(EXTRA_CONTROL_PARAM));
    } else if (ACTION_COMMON_OPERATION.equals(action)) {
      handle("operation", intent.getStringExtra(EXTRA_OPERATION_METHOD), intent.getStringExtra(EXTRA_OPERATION_PARAM));
    } else if (ACTION_COMMON_QUERY.equals(action)) {
      handle("query", intent.getStringExtra(EXTRA_QUERY_METHOD), intent.getStringExtra(EXTRA_QUERY_PARAM));
    }
  }

  /** 被助手/引擎点名后，自己把主界面拉起来。 */
  static void launchSelf(Context context) {
    Context ctx = context;
    if (ctx == null) ctx = appContext;
    if (ctx == null) return;
    try {
      Intent intent = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
      if (intent == null) {
        Log.w(TAG, "launch intent null for " + ctx.getPackageName());
        return;
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
        | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
      ctx.startActivity(intent);
      Log.i(TAG, "launch self by voice broadcast");
    } catch (Exception e) {
      Log.w(TAG, "launch self failed", e);
      VoiceDiagnostics.recordAction(ctx, "appLaunch", "failed " + e);
    }
  }

  private static String summarizeExtras(Intent intent) {    StringBuilder sb = new StringBuilder();
    try {
      java.util.Set<String> keys = intent.getExtras() == null ? null : intent.getExtras().keySet();
      if (keys == null) return "";
      for (String k : keys) {
        Object v = intent.getExtras().get(k);
        if (sb.length() > 0) sb.append(';');
        sb.append(k).append('=').append(v == null ? "" : String.valueOf(v));
        if (sb.length() > 180) break;
      }
    } catch (Exception ignored) {
    }
    return truncate(sb.toString(), 180);
  }

  /** 供诊断接收器使用：把 intent 的 extras 压成一行。 */
  static String summarize(Intent intent) {
    return summarizeExtras(intent);
  }

  /** 是否是「拉起应用」类动作。 */
  static boolean isLaunchAction(String action) {
    return ACTION_APP_LAUNCH.equals(action) || ACTION_TTS_APP_LAUNCH.equals(action)
      || ACTION_FULL_SCREEN.equals(action) || ACTION_OPEN_LIST.equals(action);
  }

  /** 从助手传来的参数里抽取歌名/歌手：参数可能是 JSON，也可能是纯文本。 */
  private static String[] extractKeyword(String param) {
    String p = param == null ? "" : param.trim();
    if (p.isEmpty()) return null;
    String keyword = null;
    String artist = null;
    if (p.startsWith("{") && p.endsWith("}")) {
      try {
        org.json.JSONObject obj = new org.json.JSONObject(p);
        for (String k : new String[]{"keyword", "query", "songName", "song", "name", "text", "word", "title", "content"}) {
          if (obj.has(k) && obj.optString(k, "").trim().length() > 0) { keyword = obj.optString(k).trim(); break; }
        }
        for (String k : new String[]{"artist", "singer", "singerName", "artistName"}) {
          if (obj.has(k) && obj.optString(k, "").trim().length() > 0) { artist = obj.optString(k).trim(); break; }
        }
      } catch (Throwable ignored) {
      }
    }
    if (keyword == null) keyword = p;
    return new String[]{keyword, artist};
  }

  private static void handle(String kind, String method, String param) {    String m = method == null ? "" : method.trim();
    String p = param == null ? "" : param.trim();
    Context ctx = appContext;
    Log.i(TAG, "aidl " + kind + " method=" + m + " param=" + p);
    if (ctx != null) VoiceDiagnostics.recordAction(ctx, "aidl-" + kind, "method=" + m + "|param=" + truncate(p, 120));

    String lower = m.toLowerCase(Locale.ROOT);
    if ("query".equals(kind)) {
      replyQuery();
      return;
    }

    String playerAction = mapPlayerAction(lower);
    if (playerAction != null) {
      VoiceReceiver.dispatch(ctx, "player", null, null, playerAction);
    } else if (looksLikeOpen(lower)) {
      VoiceReceiver.dispatch(ctx, "openApp", null, null, null);
    } else if (looksLikeSearch(lower)) {
      String[] kw = extractKeyword(p);
      VoiceReceiver.dispatch(ctx, "searchPlay", kw == null ? null : kw[0], kw == null ? null : kw[1], null);
    } else if (!p.isEmpty()) {
      // 未知方法但带了内容，按「搜这首歌」处理，最大化成功率
      String[] kw = extractKeyword(p);
      VoiceReceiver.dispatch(ctx, "searchPlay", kw == null ? null : kw[0], kw == null ? null : kw[1], null);
    } else {
      VoiceReceiver.dispatch(ctx, "openApp", null, null, null);
    }
    replyOk(kind);
  }

  private static String mapPlayerAction(String lower) {
    if (lower.contains("pause") || lower.contains("stop")) return "pause";
    if (lower.contains("resume") || lower.contains("continue")) return "play";
    if (lower.contains("next") || lower.contains("forward")) return "next";
    if (lower.contains("prev") || lower.contains("back") || lower.contains("rewind")) return "prev";
    if (lower.contains("toggle")) return "toggle";
    if (lower.contains("play")) return "play";
    return null;
  }

  private static boolean looksLikeOpen(String lower) {
    return lower.contains("open") || lower.contains("launch") || lower.contains("start")
      || lower.contains("jump") || lower.contains("switch") || lower.contains("foreground");
  }

  private static boolean looksLikeSearch(String lower) {
    return lower.contains("search") || lower.contains("query") || lower.contains("keyword")
      || lower.contains("song") || lower.contains("music");
  }

  private static void replyOk(String kind) {
    sendResult("{\"code\":12,\"msg\":\"ok\"}");
  }

  private static void replyQuery() {
    int playStatus = VoiceStateReporter.isLastPlaying() ? 1 : 2;
    sendResult("{\"mediaType\":1,\"mediaSource\":1,\"playStatus\":" + playStatus
      + ",\"name\":\"" + escapeJson(VoiceStateReporter.getLastTitle())
      + "\",\"artist\":\"" + escapeJson(VoiceStateReporter.getLastArtist()) + "\"}");
  }

  /** 兼容 SDK 的两种回包：AIDL callback（若助手设置过）和 AUTOVOICE_COMMON_RESULT 广播。 */
  private static void sendResult(String json) {
    Context ctx = appContext;
    if (ctx == null) return;
    BydMediaCallback cb = callback;
    if (cb != null) {
      try {
        cb.reply(ctx.getPackageName(), json);
      } catch (Exception e) {
        Log.w(TAG, "aidl reply failed", e);
      }
    }
    try {
      Intent reply = new Intent(VoiceReceiver.ACTION_COMMON_RESULT);
      reply.setPackage(PKG_ASSISTANT);
      reply.addFlags(32); // FLAG_INCLUDE_STOPPED_PACKAGES
      reply.putExtra("mediaApp", ctx.getPackageName());
      reply.putExtra("result", json);
      ctx.sendBroadcast(reply);
    } catch (Exception e) {
      Log.w(TAG, "broadcast reply failed", e);
    }
  }

  private static String escapeJson(String s) {
    if (s == null) return "";
    return s.replace("\\", "\\\\").replace("\"", "\\\"");
  }

  private static String truncate(String s, int max) {
    if (s == null) return "";
    return s.length() <= max ? s : s.substring(0, max);
  }
}
