package cn.toside.music.mobile.voice;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 开机 / 应用被替换后立即向车机语音注册。
 *
 * 车机语音助手在开机后若没有拿到本应用的注册信息，会把“打开音乐”等指令交给系统音乐；
 * 参考 APK 只靠进程存活时注册，这里补上开机与升级后的注册，尽量让注册信息不丢。
 */
public class VoiceBootReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    if (context == null) return;
    VoiceRegistrar.register(context);
  }
}
