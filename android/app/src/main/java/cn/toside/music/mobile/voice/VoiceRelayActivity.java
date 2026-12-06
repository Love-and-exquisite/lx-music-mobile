package cn.toside.music.mobile.voice;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

/**
 * 无界面中转 Activity: 接收酷我语音 intent 后交给 VoiceReceiver, 立即结束。
 */
public class VoiceRelayActivity extends Activity {
  private static final String TAG = "VoiceCommand";

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    Intent intent = getIntent();
    if (intent != null) {
      try {
        new VoiceReceiver().onReceive(this, intent);
      } catch (Exception e) {
        Log.w(TAG, "relay failed", e);
      }
    }
    finish();
  }

  @Override
  public void finish() {
    super.finish();
    overridePendingTransition(0, 0);
  }
}
