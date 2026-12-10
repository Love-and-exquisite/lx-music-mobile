package cn.toside.music.mobile;

import android.content.Intent;
import android.os.Bundle;

import com.reactnativenavigation.NavigationActivity;

import cn.toside.music.mobile.voice.VoiceDiagnostics;

public class MainActivity extends NavigationActivity {

  private static void logVoiceIntent(android.content.Context ctx, String from, Intent intent) {
    if (intent == null || ctx == null) return;
    try {
      StringBuilder sb = new StringBuilder();
      sb.append(from).append(" action=").append(intent.getAction());
      Bundle extras = intent.getExtras();
      if (extras != null) {
        for (String k : extras.keySet()) {
          if (sb.length() > 220) break;
          sb.append(';').append(k).append('=').append(String.valueOf(extras.get(k)));
        }
      }
      VoiceDiagnostics.recordAction(ctx, "activity", sb.toString());
    } catch (Throwable ignored) {
    }
  }

  @Override
  public void onCreate(Bundle savedInstanceState) {
    logVoiceIntent(getApplicationContext(), "onCreate", getIntent());
    super.onCreate(savedInstanceState);
  }

  @Override
  public void onNewIntent(Intent intent) {
    logVoiceIntent(getApplicationContext(), "onNewIntent", intent);
    super.onNewIntent(intent);
  }

  @Override
  public void onResume() {
    super.onResume();
    VoiceDiagnostics.recordAction(getApplicationContext(), "activity", "onResume");
  }
}
