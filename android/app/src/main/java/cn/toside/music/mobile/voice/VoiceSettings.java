package cn.toside.music.mobile.voice;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * 语音提示相关设置。
 * SharedPreferences: voice_settings / tip_enabled, 默认开启。
 */
public class VoiceSettings {
  public static final String PREF_NAME = "voice_settings";
  public static final String KEY_TIP_ENABLED = "tip_enabled";

  private VoiceSettings() {
  }

  public static boolean isTipEnabled(Context context) {
    if (context == null) return true;
    try {
      SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
      return prefs.getBoolean(KEY_TIP_ENABLED, true);
    } catch (Exception e) {
      return true;
    }
  }

  public static void setTipEnabled(Context context, boolean enabled) {
    if (context == null) return;
    try {
      SharedPreferences prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
      prefs.edit().putBoolean(KEY_TIP_ENABLED, enabled).apply();
    } catch (Exception ignored) {
    }
  }
}
