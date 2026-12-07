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
