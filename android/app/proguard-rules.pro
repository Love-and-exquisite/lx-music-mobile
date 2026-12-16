# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Add any project specific keep options here:

-keep class com.reactnativenavigation.views.element.animators.** { *; }
# -keepclassmembers class com.reactnativenavigation.views.element.animators.** { *; }


-keep class org.jaudiotagger.tag.** { *; }


-keep public class com.dylanvann.fastimage.* {*;}
-keep public class com.dylanvann.fastimage.** {*;}
-keep public class * implements com.bumptech.glide.module.GlideModule
-keep public class * extends com.bumptech.glide.module.AppGlideModule
-keep public enum com.bumptech.glide.load.ImageHeaderParser$** {
  **[] $VALUES;
  public *;
}

# WireGuard tunnel AAR 未自带 proguard 规则，GoBackend 通过反射/JNI 加载，需整包保留
-keep class com.wireguard.** { *; }
-keepclassmembers class com.wireguard.** { *; }
-dontwarn com.wireguard.**

# wireguard-go 用 GetMethodID("getName") 反射调用 Tunnel 实现，
# 名字被混淆后隧道会永远拿不到状态；同时 NativeModule 也需要按类名反射注册
-keep class cn.toside.music.mobile.wg.** { *; }
-keepclassmembers class cn.toside.music.mobile.wg.** {
  <methods>;
  <fields>;
}

