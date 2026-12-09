package cn.toside.music.mobile.voice;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/**
 * 只做记录：把车机语音可能下发的各类广播原样写进诊断日志，
 * 用于在车机上定位「打开音乐」到底走的是哪条派发路径。
 * 如果广播里点名了我们（EXTRA_PACKAGE_NAME == 本包名）或属于拉起类动作，
 * 顺带把界面拉起来。
 */
public class VoiceSniffReceiver extends BroadcastReceiver {
  private static final String TAG = "VoiceSniff";

  @Override
  public void onReceive(Context context, Intent intent) {
    if (context == null || intent == null) return;
    String action = intent.getAction();
    if (action == null) return;
    String extras = BydVoiceBridge.summarize(intent);
    Log.i(TAG, "sniff " + action + " " + extras);
    VoiceDiagnostics.recordAction(context, "sniff", action + "|" + extras);

    String target = intent.getStringExtra("EXTRA_PACKAGE_NAME");
    if (target == null) target = intent.getStringExtra("packageName");
    if (target != null && !target.equals(context.getPackageName())) return;

    if (BydVoiceBridge.isLaunchAction(action) || context.getPackageName().equals(target)) {
      BydVoiceBridge.launchSelf(context);
    }
  }
}
