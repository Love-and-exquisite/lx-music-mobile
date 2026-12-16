package cn.toside.music.mobile;

import android.content.IntentFilter;
import android.os.Handler;
import android.os.Looper;

import com.facebook.react.PackageList;
import com.facebook.react.flipper.ReactNativeFlipper;
import com.reactnativenavigation.NavigationApplication;
import com.facebook.react.ReactNativeHost;
import com.facebook.react.ReactPackage;
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint;
import com.reactnativenavigation.react.NavigationReactNativeHost;
import java.util.List;

import cn.toside.music.mobile.cache.CachePackage;
import cn.toside.music.mobile.crypto.CryptoPackage;
import cn.toside.music.mobile.lyric.LyricPackage;
import cn.toside.music.mobile.local.TagPackage;
import cn.toside.music.mobile.userApi.UserApiPackage;
import cn.toside.music.mobile.utils.UtilsPackage;
import cn.toside.music.mobile.voice.VoicePackage;
import cn.toside.music.mobile.voice.BydVoiceBridge;
import cn.toside.music.mobile.voice.VoiceRegistrar;
import cn.toside.music.mobile.voice.VoiceWakeReceiver;
import cn.toside.music.mobile.wg.WgPackage;

public class MainApplication extends NavigationApplication {

  private final ReactNativeHost mReactNativeHost =
      new NavigationReactNativeHost(this) {
        @Override
        public boolean getUseDeveloperSupport() {
          return BuildConfig.DEBUG;
        }

        @Override
        protected List<ReactPackage> getPackages() {
          @SuppressWarnings("UnnecessaryLocalVariable")
          List<ReactPackage> packages = new PackageList(this).getPackages();
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // packages.add(new MyReactNativePackage());
          packages.add(new CachePackage());
          packages.add(new LyricPackage());
          packages.add(new UtilsPackage());
          packages.add(new CryptoPackage());
          packages.add(new UserApiPackage());
          packages.add(new VoicePackage());
          packages.add(new TagPackage());
          packages.add(new WgPackage());
          return packages;
        }

        @Override
        protected String getJSMainModuleName() {
          return "index";
        }

        @Override
        protected boolean isNewArchEnabled() {
          return BuildConfig.IS_NEW_ARCHITECTURE_ENABLED;
        }

        @Override
        protected Boolean isHermesEnabled() {
          return BuildConfig.IS_HERMES_ENABLED;
        }
      };

  @Override
  public ReactNativeHost getReactNativeHost() {
    return mReactNativeHost;
  }

  @Override
  public void onCreate() {
    super.onCreate();

    // 与参考 APK 一致：进程一启动就向车机语音注册，并在屏幕点亮/解锁时重新注册，
    // 之后每 5 分钟再注册一次（车机语音侧会清理过期注册）。
    VoiceRegistrar.register(this);
    // 车机助手的媒体接入走 AIDL：绑定 com.byd.autovoice 的 BYDMediaService 并注册自己。
    BydVoiceBridge.start(this);
    try {
      IntentFilter wakeFilter = new IntentFilter();
      wakeFilter.addAction("android.intent.action.SCREEN_ON");
      wakeFilter.addAction("android.intent.action.USER_PRESENT");
      registerReceiver(new VoiceWakeReceiver(), wakeFilter);
    } catch (Exception ignored) {
    }
    Handler handler = new Handler(Looper.getMainLooper());
    handler.postDelayed(new Runnable() {
      @Override
      public void run() {
        VoiceRegistrar.register(MainApplication.this);
        handler.postDelayed(this, 300000L);
      }
    }, 300000L);

    if (BuildConfig.IS_NEW_ARCHITECTURE_ENABLED) {
      // If you opted-in for the New Architecture, we load the native entry point for this app.
      DefaultNewArchitectureEntryPoint.load();
    }
    ReactNativeFlipper.initializeFlipper(this, getReactNativeHost().getReactInstanceManager());
  }
}
