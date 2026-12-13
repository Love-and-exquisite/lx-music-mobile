package cn.toside.music.mobile.voice;

import android.content.Context;
import android.content.SharedPreferences;

import java.io.File;
import java.io.FileOutputStream;
import java.io.RandomAccessFile;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 车机语音链路诊断：记录「何时注册过」「最近收到什么广播」以及滚动日志。
 *
 * 车机语音助手在超时/失败时会自行改用本地音乐播放（提示“网络不好”），
 * 把注册与接收记录暴露到设置页，便于判断是“没注册上”还是“广播没到”还是“播放失败”。
 */
public final class VoiceDiagnostics {
  private static final String PREF = "voice_diag";
  private static final String KEY_LAST_REGISTER = "last_register";
  private static final String KEY_LAST_ACTION = "last_action";
  private static final String KEY_LAST_ACTION_AT = "last_action_at";
  private static final String KEY_LAST_EXTRAS = "last_extras";
  private static final String LOG_FILE = "voice.log";
  private static final int MAX_LOG_BYTES = 64 * 1024;
  private static final int TAIL_LOG_CHARS = 4000;

  private VoiceDiagnostics() {
  }

  private static String now() {
    return new SimpleDateFormat("MM-dd HH:mm:ss", Locale.US).format(new Date());
  }

  public static void recordRegister(Context ctx) {
    if (ctx == null) return;
    try {
      SharedPreferences sp = ctx.getSharedPreferences(PREF, 0);
      sp.edit().putString(KEY_LAST_REGISTER, now()).apply();
      append(ctx, "register -> com.byd.autovoice, pkg=" + ctx.getPackageName());
    } catch (Exception ignored) {
    }
  }

  public static void recordAction(Context ctx, String action, String extrasSummary) {
    if (ctx == null) return;
    try {
      SharedPreferences sp = ctx.getSharedPreferences(PREF, 0);
      sp.edit()
        .putString(KEY_LAST_ACTION, action == null ? "(none)" : action)
        .putString(KEY_LAST_ACTION_AT, now())
        .putString(KEY_LAST_EXTRAS, extrasSummary == null ? "" : extrasSummary)
        .apply();
      append(ctx, "receive action=" + action + (extrasSummary == null || extrasSummary.isEmpty()
        ? "" : " extras={" + extrasSummary + "}"));
    } catch (Exception ignored) {
    }
  }

  public static String getLastRegister(Context ctx) {
    return ctx == null ? "" : pref(ctx).getString(KEY_LAST_REGISTER, "");
  }

  public static String getLastAction(Context ctx) {
    return ctx == null ? "" : pref(ctx).getString(KEY_LAST_ACTION, "");
  }

  public static String getLastActionAt(Context ctx) {
    return ctx == null ? "" : pref(ctx).getString(KEY_LAST_ACTION_AT, "");
  }

  public static String getLastExtras(Context ctx) {
    return ctx == null ? "" : pref(ctx).getString(KEY_LAST_EXTRAS, "");
  }

  public static void recordFatalError(Context ctx, String message) {
    if (ctx == null) return;
    pref(ctx).edit()
        .putString("last_error", message == null ? "" : message)
        .putString("last_error_at", now())
        .apply();
    append(ctx, now() + " fatal -> " + message);
  }

  public static String getLastError(Context ctx) {
    return ctx == null ? "" : pref(ctx).getString("last_error", "");
  }

  public static String readLog(Context ctx, int maxChars) {
    if (ctx == null) return "";
    File file = new File(ctx.getFilesDir(), LOG_FILE);
    if (!file.exists()) return "";
    RandomAccessFile raf = null;
    try {
      raf = new RandomAccessFile(file, "r");
      long length = raf.length();
      int want = Math.max(1, Math.min(maxChars <= 0 ? TAIL_LOG_CHARS : maxChars, 20000));
      long start = Math.max(0, length - want);
      raf.seek(start);
      byte[] buffer = new byte[(int) (length - start)];
      raf.readFully(buffer);
      return new String(buffer, "UTF-8");
    } catch (Exception e) {
      return "";
    } finally {
      if (raf != null) {
        try {
          raf.close();
        } catch (Exception ignored) {
        }
      }
    }
  }

  /**
   * 描述车机语音相关目标：目标包是否安装、注册广播能被谁接收、设备上与 byd/voice 有关的包。
   *
   * 用于判断“注册广播发出去没人收”（目标包不存在/包名不匹配）还是“对方收了但不派发”。
   */
  /** 助手用 Intent(action=android.intent.category.APP_MUSIC) 枚举音乐应用，检查本应用是否命中。 */
  private static String musicEnumeration(Context ctx) {
    try {
      android.content.Intent intent = new android.content.Intent("android.intent.category.APP_MUSIC");
      java.util.List<android.content.pm.ResolveInfo> list =
          ctx.getPackageManager().queryIntentActivities(intent, android.content.pm.PackageManager.MATCH_DEFAULT_ONLY);
      StringBuilder names = new StringBuilder();
      boolean hit = false;
      for (android.content.pm.ResolveInfo ri : list) {
        String pkg = ri.activityInfo != null ? ri.activityInfo.packageName : null;
        if (pkg == null) continue;
        if (pkg.equals(ctx.getPackageName())) hit = true;
        if (names.length() > 0) names.append(", ");
        names.append(pkg);
      }
      return (hit ? "命中 " : "未命中 ") + "(" + names + ")";
    } catch (Throwable t) {
      return "error: " + t;
    }
  }

  public static String describeTargets(Context ctx) {
    if (ctx == null) return "";
    StringBuilder sb = new StringBuilder();
    sb.append("autovoice pkg: ").append(packageInfo(ctx, "com.byd.autovoice"));
    sb.append("\nFUNCTION_UPDATE receivers: ").append(resolvers(ctx, "com.byd.action.FUNCTION_UPDATE"));
    sb.append("\nAUTOVOICE_SEARCH receivers: ").append(resolvers(ctx, "com.byd.action.AUTOVOICE_SEARCH"));
    sb.append("\nbyd/voice packages: ").append(bydPackages(ctx));
    sb.append("\nAPP_MUSIC 枚举: ").append(musicEnumeration(ctx));
    return sb.toString();
  }

  private static String packageInfo(Context ctx, String pkg) {
    try {
      android.content.pm.PackageInfo info = ctx.getPackageManager().getPackageInfo(pkg, 0);
      return "installed v" + info.versionName + "(" + info.versionCode + ")";
    } catch (Exception e) {
      return "not installed";
    }
  }

  private static String resolvers(Context ctx, String action) {
    try {
      java.util.List<android.content.pm.ResolveInfo> list = ctx.getPackageManager()
        .queryBroadcastReceivers(new android.content.Intent(action), 0);
      if (list == null || list.isEmpty()) return "0 (nobody)";
      StringBuilder sb = new StringBuilder(String.valueOf(list.size()));
      int limit = Math.min(list.size(), 5);
      for (int i = 0; i < limit; i++) {
        android.content.pm.ResolveInfo ri = list.get(i);
        String name = ri.activityInfo != null ? ri.activityInfo.packageName
          : (ri.serviceInfo != null ? ri.serviceInfo.packageName : "?");
        sb.append(i == 0 ? ": " : ", ").append(name);
      }
      return sb.toString();
    } catch (Exception e) {
      return "query failed: " + e.getClass().getSimpleName();
    }
  }

  private static String bydPackages(Context ctx) {
    try {
      java.util.List<android.content.pm.PackageInfo> all = ctx.getPackageManager().getInstalledPackages(0);
      StringBuilder sb = new StringBuilder();
      int count = 0;
      for (android.content.pm.PackageInfo info : all) {
        String name = info.packageName == null ? "" : info.packageName.toLowerCase(Locale.US);
        if (!(name.contains("byd") || name.contains("autovoice") || name.contains("voice"))) continue;
        if (count++ > 0) sb.append(", ");
        sb.append(info.packageName);
        if (count >= 15) {
          sb.append(" ...");
          break;
        }
      }
      return count == 0 ? "(none)" : sb.toString();
    } catch (Exception e) {
      return "query failed: " + e.getClass().getSimpleName();
    }
  }

  private static SharedPreferences pref(Context ctx) {
    return ctx.getSharedPreferences(PREF, 0);
  }

  private static void append(Context ctx, String line) {
    File file = new File(ctx.getFilesDir(), LOG_FILE);
    try {
      if (file.exists() && file.length() > MAX_LOG_BYTES) {
        // 只保留后半段，避免日志无限增长
        String tail = readLog(ctx, MAX_LOG_BYTES / 2);
        FileOutputStream reset = new FileOutputStream(file, false);
        try {
          reset.write(tail.getBytes("UTF-8"));
        } finally {
          reset.close();
        }
      }
      FileOutputStream out = new FileOutputStream(file, true);
      try {
        out.write((now() + " " + line + "\n").getBytes("UTF-8"));
      } finally {
        out.close();
      }
    } catch (Exception ignored) {
    }
  }
}
