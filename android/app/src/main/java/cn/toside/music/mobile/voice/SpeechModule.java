package cn.toside.music.mobile.voice;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.TextUtils;
import android.util.Log;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

import java.util.ArrayList;
import java.util.List;

/**
 * 应用内「语音输入」：把用户说的话变成文字（用于搜索框等）。
 *
 * 三条通道，按可靠性排序：
 * 1. 系统 SpeechRecognizer（应用自己录音，需要 RECORD_AUDIO）—— 能拿到实时结果；
 * 2. ACTION_RECOGNIZE_SPEECH 对话框（系统语音输入界面录音，应用不需要录音权限）；
 * 3. 拉起小迪语音助手（com.byd.autovoice），再截获它发给本应用的 AUTOVOICE_SEARCH
 *    广播里的歌名 —— 依赖「本应用是默认音乐」，但几乎所有车机都能用。
 */
public class SpeechModule extends ReactContextBaseJavaModule implements ActivityEventListener {
  public static final String NAME = "SpeechModule";

  private static final String TAG = "VoiceSpeech";
  private static final int REQ_RECOGNIZE = 0x5350;
  private static final int REQ_ASSISTANT = 0x5351;

  private final Handler mainHandler = new Handler(Looper.getMainLooper());

  private SpeechRecognizer recognizer;
  private Promise listenPromise;
  private Runnable listenTimeout;

  private Promise dialogPromise;

  private Promise capturePromise;
  private Runnable captureTimeout;

  public SpeechModule(ReactApplicationContext reactContext) {
    super(reactContext);
    reactContext.addActivityEventListener(this);
  }

  @Override
  public String getName() {
    return NAME;
  }

  @Override
  public void onCatalystInstanceDestroy() {
    destroyRecognizer();
    stopCapture();
    super.onCatalystInstanceDestroy();
  }

  // ---------------------------------------------------------------- 能力探测

  /** 系统识别服务是否可用（可用则能拿到实时/分段结果）。 */
  @ReactMethod
  public void isRecognitionAvailable(Promise promise) {
    try {
      promise.resolve(SpeechRecognizer.isRecognitionAvailable(getReactApplicationContext()));
    } catch (Throwable e) {
      promise.resolve(false);
    }
  }

  /** 系统「语音输入」对话框是否可用。 */
  @ReactMethod
  public void isDialogAvailable(Promise promise) {
    try {
      Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
      ResolveInfo info = getReactApplicationContext().getPackageManager()
        .resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY);
      promise.resolve(info != null);
    } catch (Throwable e) {
      promise.resolve(false);
    }
  }

  /** 车机语音助手（小迪 / 系统默认）是否可拉起。 */
  @ReactMethod
  public void isAssistantAvailable(Promise promise) {
    try {
      promise.resolve(resolveAssistantIntent() != null);
    } catch (Throwable e) {
      promise.resolve(false);
    }
  }

  // ------------------------------------------------- 通道 1：应用内录音识别

  @ReactMethod
  public void startListening(final String lang, final int timeoutMs, final Promise promise) {
    final ReactApplicationContext ctx = getReactApplicationContext();
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        try {
          if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
            promise.reject("E_UNAVAILABLE", "no speech recognition service");
            return;
          }
          finishListen();
          recognizer = SpeechRecognizer.createSpeechRecognizer(ctx);
          listenPromise = promise;
          recognizer.setRecognitionListener(createListener());
          Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
          intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
          intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, TextUtils.isEmpty(lang) ? "zh-CN" : lang);
          intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, TextUtils.isEmpty(lang) ? "zh-CN" : lang);
          intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
          intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
          intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, ctx.getPackageName());
          recognizer.startListening(intent);

          final int wait = timeoutMs > 0 ? timeoutMs : 12000;
          listenTimeout = new Runnable() {
            @Override
            public void run() {
              rejectListen("E_TIMEOUT", "speech timeout");
            }
          };
          mainHandler.postDelayed(listenTimeout, wait + 3000);
        } catch (Throwable e) {
          rejectListen("E_START_FAILED", String.valueOf(e.getMessage()));
        }
      }
    });
  }

  @ReactMethod
  public void stopListening() {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        try {
          if (recognizer != null) recognizer.stopListening();
        } catch (Throwable ignored) {
        }
      }
    });
  }

  @ReactMethod
  public void cancelListening() {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        rejectListen("E_CANCELLED", "cancelled");
      }
    });
  }

  // ------------------------------------------- 通道 2：系统语音输入对话框

  @ReactMethod
  public void startDialogRecognizer(final String lang, final int timeoutMs, final Promise promise) {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        Activity activity = getCurrentActivity();
        if (activity == null) {
          promise.reject("E_NO_ACTIVITY", "no activity");
          return;
        }
        if (dialogPromise != null) {
          try {
            dialogPromise.reject("E_BUSY", "recognizer busy");
          } catch (Throwable ignored) {
          }
          dialogPromise = null;
        }
        try {
          Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
          intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
          intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, TextUtils.isEmpty(lang) ? "zh-CN" : lang);
          intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
          intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "请说出要听的歌名");
          dialogPromise = promise;
          activity.startActivityForResult(intent, REQ_RECOGNIZE);
        } catch (Throwable e) {
          dialogPromise = null;
          promise.reject("E_UNAVAILABLE", String.valueOf(e.getMessage()));
        }
      }
    });
  }

  // ------------------------------- 通道 3：拉起小迪 + 截获搜索广播里的歌名

  @ReactMethod
  public void listenViaAssistant(final int timeoutMs, final Promise promise) {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        final Intent intent = resolveAssistantIntent();
        if (intent == null) {
          promise.reject("E_UNAVAILABLE", "no voice assistant");
          return;
        }
        stopCapture();
        capturePromise = promise;

        VoicePendingStore.setCapture(new VoicePendingStore.CaptureListener() {
          @Override
          public void onCaptured(String type, String keyword, String artist, String playerAction) {
            resolveCapture(keyword, artist);
          }
        });

        final int wait = timeoutMs > 0 ? timeoutMs : 15000;
        captureTimeout = new Runnable() {
          @Override
          public void run() {
            rejectCapture("E_TIMEOUT", "assistant timeout");
          }
        };
        mainHandler.postDelayed(captureTimeout, wait);

        try {
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          getReactApplicationContext().startActivity(intent);
          Log.i(TAG, "assistant launched: " + intent);
        } catch (Throwable e) {
          rejectCapture("E_START_FAILED", String.valueOf(e.getMessage()));
        }
      }
    });
  }

  @ReactMethod
  public void stopCapture() {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        rejectCapture("E_CANCELLED", "cancelled");
      }
    });
  }

  /** 只拉起语音助手，不等待识别结果。 */
  @ReactMethod
  public void openAssistant(Promise promise) {
    try {
      Intent intent = resolveAssistantIntent();
      if (intent == null) {
        promise.reject("E_UNAVAILABLE", "no voice assistant");
        return;
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getReactApplicationContext().startActivity(intent);
      promise.resolve(true);
    } catch (Throwable e) {
      promise.reject("E_START_FAILED", String.valueOf(e.getMessage()));
    }
  }

  // ------------------------------------------------------------------ 内部实现

  private Intent resolveAssistantIntent() {
    ReactApplicationContext ctx = getReactApplicationContext();
    PackageManager pm = ctx.getPackageManager();

    // 1) 比亚迪小迪语音（决策层）
    Intent byd = pm.getLaunchIntentForPackage("com.byd.autovoice");
    if (byd != null) return byd;

    // 2) 系统语音指令入口（大多数车机把它映射到自家助手）
    Intent voiceCommand = new Intent(Intent.ACTION_VOICE_COMMAND);
    if (pm.resolveActivity(voiceCommand, PackageManager.MATCH_DEFAULT_ONLY) != null) return voiceCommand;

    // 3) 语音搜索入口
    Intent webSearch = new Intent(RecognizerIntent.ACTION_WEB_SEARCH);
    if (pm.resolveActivity(webSearch, PackageManager.MATCH_DEFAULT_ONLY) != null) return webSearch;

    // 4) 系统语音输入对话框（也能借它的界面录音）
    Intent recognize = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
    if (pm.resolveActivity(recognize, PackageManager.MATCH_DEFAULT_ONLY) != null) return recognize;

    return null;
  }

  private RecognitionListener createListener() {
    return new RecognitionListener() {
      @Override
      public void onReadyForSpeech(Bundle params) {
      }

      @Override
      public void onBeginningOfSpeech() {
      }

      @Override
      public void onRmsChanged(float rmsdB) {
      }

      @Override
      public void onBufferReceived(byte[] buffer) {
      }

      @Override
      public void onEndOfSpeech() {
      }

      @Override
      public void onError(int error) {
        rejectListen("E_RECOGNIZER", describeError(error));
      }

      @Override
      public void onResults(Bundle results) {
        String text = firstResult(results);
        if (TextUtils.isEmpty(text)) {
          rejectListen("E_NO_MATCH", "no match");
        } else {
          resolveListen(text);
        }
      }

      @Override
      public void onPartialResults(Bundle partialResults) {
      }

      @Override
      public void onEvent(int eventType, Bundle params) {
      }
    };
  }

  private String firstResult(Bundle results) {
    if (results == null) return null;
    ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
    if (list == null || list.isEmpty()) return null;
    for (String item : list) {
      if (!TextUtils.isEmpty(item) && !TextUtils.isEmpty(item.trim())) return item.trim();
    }
    return null;
  }

  private String describeError(int error) {
    switch (error) {
      case SpeechRecognizer.ERROR_AUDIO:
        return "audio";
      case SpeechRecognizer.ERROR_CLIENT:
        return "client";
      case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
        return "insufficient_permissions";
      case SpeechRecognizer.ERROR_NETWORK:
      case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
        return "network";
      case SpeechRecognizer.ERROR_NO_MATCH:
        return "no_match";
      case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
        return "busy";
      case SpeechRecognizer.ERROR_SERVER:
        return "server";
      case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
        return "speech_timeout";
      default:
        return "unknown_" + error;
    }
  }

  private void resolveListen(String text) {
    Promise promise = listenPromise;
    listenPromise = null;
    clearListenTimeout();
    destroyRecognizer();
    if (promise == null) return;
    WritableMap map = Arguments.createMap();
    map.putString("text", text);
    map.putString("source", "system");
    promise.resolve(map);
  }

  private void rejectListen(String code, String message) {
    Promise promise = listenPromise;
    listenPromise = null;
    clearListenTimeout();
    destroyRecognizer();
    if (promise == null) return;
    promise.reject(code, message);
  }

  private void clearListenTimeout() {
    if (listenTimeout != null) {
      mainHandler.removeCallbacks(listenTimeout);
      listenTimeout = null;
    }
  }

  private void destroyRecognizer() {
    if (recognizer == null) return;
    try {
      recognizer.destroy();
    } catch (Throwable ignored) {
    }
    recognizer = null;
  }

  private void finishListen() {
    rejectListen("E_CANCELLED", "restarted");
  }

  private void resolveCapture(String keyword, String artist) {
    Promise promise = capturePromise;
    capturePromise = null;
    if (captureTimeout != null) {
      mainHandler.removeCallbacks(captureTimeout);
      captureTimeout = null;
    }
    VoicePendingStore.clearCapture();
    if (promise == null) return;
    String text = !TextUtils.isEmpty(keyword) ? keyword : artist;
    WritableMap map = Arguments.createMap();
    map.putString("text", text == null ? "" : text);
    if (!TextUtils.isEmpty(artist)) map.putString("artist", artist);
    map.putString("source", "assistant");
    promise.resolve(map);
  }

  private void rejectCapture(String code, String message) {
    Promise promise = capturePromise;
    capturePromise = null;
    if (captureTimeout != null) {
      mainHandler.removeCallbacks(captureTimeout);
      captureTimeout = null;
    }
    VoicePendingStore.clearCapture();
    if (promise == null) return;
    promise.reject(code, message);
  }

  // ------------------------------------------------------- Activity 结果回调

  @Override
  public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {
    if (requestCode != REQ_RECOGNIZE) return;
    Promise promise = dialogPromise;
    dialogPromise = null;
    if (promise == null) return;

    if (resultCode != Activity.RESULT_OK || data == null) {
      promise.reject("E_CANCELLED", "cancelled");
      return;
    }
    List<String> results = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
    String text = null;
    if (results != null) {
      for (String item : results) {
        if (!TextUtils.isEmpty(item) && !TextUtils.isEmpty(item.trim())) {
          text = item.trim();
          break;
        }
      }
    }
    if (TextUtils.isEmpty(text)) {
      promise.reject("E_NO_MATCH", "no match");
      return;
    }
    WritableMap map = Arguments.createMap();
    map.putString("text", text);
    map.putString("source", "dialog");
    promise.resolve(map);
  }

  @Override
  public void onNewIntent(Intent intent) {
  }
}
