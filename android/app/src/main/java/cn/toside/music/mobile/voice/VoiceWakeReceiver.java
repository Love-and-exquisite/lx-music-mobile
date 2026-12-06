package cn.toside.music.mobile.voice;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 开机 / 语音服务唤醒时重新注册。
 */
public class VoiceWakeReceiver extends BroadcastReceiver {

  @Override
  public void onReceive(Context context, Intent intent) {
    VoiceRegistrar.register(context);
  }
}
