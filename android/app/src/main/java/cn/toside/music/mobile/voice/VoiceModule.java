package cn.toside.music.mobile.voice;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

/**
 * JS 侧访问语音指令 / 设置的入口。
 */
public class VoiceModule extends ReactContextBaseJavaModule {
  private final ReactApplicationContext reactContext;

  public VoiceModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
  }

  @Override
  public String getName() {
    return "VoiceModule";
  }

  @ReactMethod
  public void consumePendingCommand(Promise promise) {
    try {
      promise.resolve(VoicePendingStore.consume(getContext()));
    } catch (Exception e) {
      promise.reject(e);
    }
  }

  @ReactMethod
  public void clearPendingCommand() {
    VoicePendingStore.clear(getContext());
  }

  @ReactMethod
  public void getTipEnabled(Promise promise) {
    promise.resolve(VoiceSettings.isTipEnabled(getContext()));
  }

  @ReactMethod
  public void setTipEnabled(boolean enabled) {
    VoiceSettings.setTipEnabled(getContext(), enabled);
  }

  @ReactMethod
  public void reregisterVoice() {
    VoiceRegistrar.register(getContext());
  }

  @ReactMethod
  public void reportState(boolean playing, String title, String artist) {
    VoiceStateReporter.report(getContext(), playing, title, artist);
  }

  private ReactApplicationContext getContext() {
    return reactContext != null ? reactContext : getReactApplicationContext();
  }
}
