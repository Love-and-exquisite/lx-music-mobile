package cn.toside.music.mobile.voice;

import android.content.Context;
import android.content.Intent;
import android.util.Log;

/**
 * 向 BYD 车机语音服务注册本 App。
 */
public class VoiceRegistrar {
  private static final String TAG = "VoiceCommand";

  public static final String ACTION_FUNCTION_UPDATE = "com.byd.action.FUNCTION_UPDATE";
  public static final String ACTION_NOTIFY_STATE = "com.byd.action.NOTIFY_AUTOVOICE_CURRENT_STATE";
  public static final String PACKAGE_BYD = "com.byd.autovoice";

  public static final String EXTRA_PACKAGE_NAME = "EXTRA_PACKAGE_NAME";
  public static final String EXTRA_APPLICATION_TYPE = "EXTRA_APPLICATION_TYPE";
  public static final String EXTRA_SERVICE_NAME = "EXTRA_SERVICE_NAME";
  public static final String ISCONTROL = "ISCONTROL";
  public static final String EXTRA_PALY_STATE = "EXTRA_PALY_STATE";
  public static final String EXTRA_PROGRAM_NAME = "EXTRA_PROGRAM_NAME";
  public static final String EXTRA_PROGRAM_TAGS = "EXTRA_PROGRAM_TAGS";

  private VoiceRegistrar() {
  }

  public static void register(Context context) {
    if (context == null) return;
    try {
      String packageName = context.getPackageName();
      Intent intent = new Intent(ACTION_FUNCTION_UPDATE);
      intent.setPackage(PACKAGE_BYD);
      intent.putExtra(EXTRA_PACKAGE_NAME, packageName);
      intent.putExtra(EXTRA_APPLICATION_TYPE, "MUSIC");
      intent.putExtra(ISCONTROL, "true");
      intent.putExtra(EXTRA_SERVICE_NAME,
        packageName + "/com.guichaguri.trackplayer.service.MusicService");

      context.sendBroadcast(intent);
      try {
        // 有些车机固件把 FUNCTION_UPDATE 的接收器装在别的应用里，补发一次不指定包名的广播
        Intent global = new Intent(intent);
        global.setPackage(null);
        context.sendBroadcast(global);
      } catch (Exception ignored) {
      }
      Log.i(TAG, "registered: " + packageName);
      VoiceDiagnostics.recordRegister(context);
    } catch (Exception e) {
      Log.w(TAG, "register failed", e);
    }
    BydVoiceBridge.start(context);
  }
}
