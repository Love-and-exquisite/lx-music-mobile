package cn.toside.music.mobile.voice;

import android.content.Intent;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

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
    BydVoiceBridge.restart(getContext());
  }

  @ReactMethod
  public void reportState(boolean playing, String title, String artist) {
    VoiceStateReporter.report(getContext(), playing, title, artist);
  }

  /** 往自己发一条 MEDIA_BUTTON，用于验证「广播 -> 接收器 -> JS」链路是否通。 */
  @ReactMethod
  public void testCommand() {
    try {
      ReactApplicationContext ctx = getContext();
      Intent intent = new Intent(Intent.ACTION_MEDIA_BUTTON);
      intent.setPackage(ctx.getPackageName());
      intent.putExtra("EXTRA", "toggle");
      ctx.sendBroadcast(intent);
    } catch (Exception ignored) {
    }
  }

  /** 打开系统「无障碍」设置页。 */
  @ReactMethod
  public void openAccessibilitySettings() {
    final android.content.Context ctx = getContext();
    final String result = VoiceAccessibilityService.openSettings(ctx);
    VoiceDiagnostics.recordAction(ctx, "a11y-open", result);
    if (result.startsWith("fail:")) {
      new android.os.Handler(android.os.Looper.getMainLooper()).post(new Runnable() {
        @Override
        public void run() {
          try {
            android.widget.Toast.makeText(ctx,
                "没有找到系统无障碍设置页，请手动到 设置 → 系统 → 无障碍 里开启「LX Music」",
                android.widget.Toast.LENGTH_LONG).show();
          } catch (Throwable ignored) {
          }
        }
      });
    }
  }

  /** 无障碍抢答服务是否已开启。 */
  @ReactMethod
  public void isAccessibilityEnabled(Promise promise) {
    try {
      promise.resolve(VoiceAccessibilityService.isEnabled(getContext()));
    } catch (Exception e) {
      promise.reject(e);
    }
  }

  /** 语音链路诊断信息，供设置页展示。 */
  @ReactMethod
  public void getDiagnostics(Promise promise) {
    try {
      ReactApplicationContext ctx = getContext();
      WritableMap map = Arguments.createMap();
      map.putString("lastRegister", VoiceDiagnostics.getLastRegister(ctx));
      map.putString("lastAction", VoiceDiagnostics.getLastAction(ctx));
      map.putString("lastActionAt", VoiceDiagnostics.getLastActionAt(ctx));
      map.putString("lastExtras", VoiceDiagnostics.getLastExtras(ctx));
      map.putString("log", VoiceDiagnostics.readLog(ctx, 4000));
      map.putString("targets", VoiceDiagnostics.describeTargets(ctx));
      map.putString("probes", VoiceProbe.describe(ctx));
      map.putString("aidl", BydVoiceBridge.isRegistered() ? "registered" : "not-registered");
      promise.resolve(map);
    } catch (Exception e) {
      promise.reject(e);
    }
  }

  private ReactApplicationContext getContext() {
    return reactContext != null ? reactContext : getReactApplicationContext();
  }
}
