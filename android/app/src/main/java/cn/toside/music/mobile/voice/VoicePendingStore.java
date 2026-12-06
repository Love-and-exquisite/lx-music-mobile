package cn.toside.music.mobile.voice;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONObject;

/**
 * 待处理的语音指令。
 * 当 JS 侧或 App 尚未就绪时先把指令写入 SharedPreferences, 启动后再取走。
 * 存储: voice_pending / command, 内容为 {type, keyword?, artist?, playerAction?}
 */
public class VoicePendingStore {
  private static final String TAG = "VoiceCommand";
  private static final String PREF_NAME = "voice_pending";
  private static final String KEY_COMMAND = "command";

  /** 内存缓存, 避免刚写入就立刻读磁盘。 */
  private static String cache;

  private VoicePendingStore() {
  }

  public static synchronized void clear(Context context) {
    cache = null;
    if (context == null) return;
    try {
      context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        .edit()
        .remove(KEY_COMMAND)
        .apply();
    } catch (Exception e) {
      Log.w(TAG, "clear pending failed", e);
    }
  }

  public static synchronized String consume(Context context) {
    String command = cache;
    if (command == null && context != null) {
      try {
        SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        command = prefs.getString(KEY_COMMAND, null);
      } catch (Exception e) {
        Log.w(TAG, "read pending failed", e);
      }
    }
    cache = null;
    if (command != null && context != null) {
      try {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
          .edit()
          .remove(KEY_COMMAND)
          .apply();
      } catch (Exception e) {
        Log.w(TAG, "remove pending failed", e);
      }
    }
    return command;
  }

  public static synchronized void save(Context context, String type, String keyword, String artist,
                                       String playerAction) {
    if (context == null) return;
    try {
      JSONObject json = new JSONObject();
      json.put("type", type);
      if (keyword != null) json.put("keyword", keyword);
      if (artist != null) json.put("artist", artist);
      if (playerAction != null) json.put("playerAction", playerAction);

      String value = json.toString();
      cache = value;
      context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        .edit()
        .putString(KEY_COMMAND, value)
        .apply();
    } catch (Exception e) {
      // 反汇编中这里没有吞掉 JSONException, 但为了让广播接收器绝不崩溃, 这里记录后放弃。
      Log.w(TAG, "save pending failed", e);
    }
  }
}
