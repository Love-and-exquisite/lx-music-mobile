package cn.toside.music.mobile.voice;

import android.util.Log;

import com.facebook.react.bridge.ReactContext;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

/**
 * 向 JS 侧发送 voice-command 事件。
 */
public class VoiceEvent {
  public static final String EVENT_NAME = "voice-command";
  private static final String TAG = "VoiceCommand";

  private VoiceEvent() {
  }

  public static void send(ReactContext reactContext, WritableMap params) {
    if (reactContext == null) return;
    try {
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit(EVENT_NAME, params);
    } catch (Exception e) {
      Log.w(TAG, "send event failed", e);
    }
  }
}
