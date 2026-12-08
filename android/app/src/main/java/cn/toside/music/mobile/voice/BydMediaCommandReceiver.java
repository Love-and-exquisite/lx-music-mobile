package cn.toside.music.mobile.voice;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 兜底：有些车机固件用广播下发媒体指令（AUTOVOICE_COMMON_*），
 * 正常路径是 AIDL 回调（见 BydVoiceBridge）。
 */
public class BydMediaCommandReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    BydVoiceBridge.onBroadcast(context, intent);
  }
}
