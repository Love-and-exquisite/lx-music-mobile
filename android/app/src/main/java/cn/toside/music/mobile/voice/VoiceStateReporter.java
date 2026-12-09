package cn.toside.music.mobile.voice;

import android.content.Context;
import android.content.Intent;
import android.util.Log;

/**
 * 把当前播放状态回报给 BYD 车机语音服务。
 */
public class VoiceStateReporter {
  private static final String TAG = "VoiceCommand";

  /** 上一次上报的内容, 用于静态去重。 */
  private static String lastState;
  /** 最近一次上报的播放状态，供 AIDL 查询回包使用。 */
  private static boolean lastPlaying;
  /** 最近一次上报的曲名 / 艺人，供语音查询回包使用。 */
  private static String lastTitle = "";
  private static String lastArtist = "";

  private VoiceStateReporter() {
  }

  public static String getLastTitle() {
    return lastTitle;
  }

  public static String getLastArtist() {
    return lastArtist;
  }

  public static boolean isLastPlaying() {
    return lastPlaying;
  }

  public static synchronized void report(Context context, boolean playing, String title, String artist) {
    if (context == null || title == null || title.isEmpty()) return;

    String tags = artist == null ? "" : artist;
    String state = (playing ? "play" : "pause") + "|" + title + "|" + tags;
    if (state.equals(lastState)) return;
    lastState = state;
    lastPlaying = playing;
    lastTitle = title;
    lastArtist = tags;

    // 同步给 MediaSession，车机侧查询播放状态时能读到真实值
    BydMediaBrowserService.updatePlaybackState(playing, title, tags);

    try {
      Intent intent = new Intent(VoiceRegistrar.ACTION_NOTIFY_STATE);
      intent.setPackage(VoiceRegistrar.PACKAGE_BYD);
      intent.putExtra(VoiceRegistrar.EXTRA_PACKAGE_NAME, context.getPackageName());
      // 反汇编显示这里传的是 playing 布尔值对应的 1/0, 而不是固定 1。
      intent.putExtra(VoiceRegistrar.EXTRA_PALY_STATE, playing ? 1 : 0);
      intent.putExtra(VoiceRegistrar.EXTRA_PROGRAM_NAME, title);
      intent.putExtra(VoiceRegistrar.EXTRA_PROGRAM_TAGS, tags);
      intent.putExtra(VoiceRegistrar.EXTRA_APPLICATION_TYPE, 1);

      context.sendBroadcast(intent);
      Log.i(TAG, "reported: " + state);
    } catch (Exception e) {
      Log.w(TAG, "report failed", e);
    }
  }
}
