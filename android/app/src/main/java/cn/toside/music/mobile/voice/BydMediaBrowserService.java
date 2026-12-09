package cn.toside.music.mobile.voice;

import android.content.Context;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.Intent;
import android.os.Bundle;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media.MediaBrowserServiceCompat;
import android.support.v4.media.MediaBrowserCompat;
import android.support.v4.media.MediaDescriptionCompat;
import android.support.v4.media.session.MediaSessionCompat;

import java.util.ArrayList;
import java.util.List;

/**
 * 车机媒体浏览器服务：向比亚迪媒体中心/语音助手暴露一个标准的
 * MediaBrowserService，使本应用被视为“可接管的媒体应用”。
 */
public class BydMediaBrowserService extends MediaBrowserServiceCompat {
  private static final String ROOT_ID = "lx_root";
  private static final String LOCAL_ID = "lx_local";

  private MediaSessionCompat session;

  @Override
  public void onCreate() {
    super.onCreate();
    try {
      session = new MediaSessionCompat(this, "LXMusic");
      session.setActive(true);
      setSessionToken(session.getSessionToken());
    } catch (Throwable e) {
      VoiceDiagnostics.recordAction(this, "mediaBrowserService", "session error: " + e);
    }
    VoiceDiagnostics.recordAction(this, "mediaBrowserService", "onCreate");
  }

  @Nullable
  @Override
  public BrowserRoot onGetRoot(@NonNull String clientPackageName, int clientUid,
                               @Nullable Bundle rootHints) {
    VoiceDiagnostics.recordAction(this, "mediaBrowserService", "onGetRoot:" + clientPackageName);
    return new BrowserRoot(ROOT_ID, null);
  }

  @Override
  public void onLoadChildren(@NonNull String parentId,
                             @NonNull Result<List<MediaBrowserCompat.MediaItem>> result) {
    List<MediaBrowserCompat.MediaItem> items = new ArrayList<>();
    if (ROOT_ID.equals(parentId)) {
      MediaDescriptionCompat desc = new MediaDescriptionCompat.Builder()
        .setMediaId(LOCAL_ID)
        .setTitle("本地音乐")
        .build();
      items.add(new MediaBrowserCompat.MediaItem(desc, MediaBrowserCompat.MediaItem.FLAG_BROWSABLE));
    }
    VoiceDiagnostics.recordAction(this, "mediaBrowserService", "onLoadChildren:" + parentId + " -> " + items.size());
    result.sendResult(items);
  }

  @Override
  public void onDestroy() {
    if (session != null) {
      session.release();
      session = null;
    }
    super.onDestroy();
  }

  /** 探测：系统里有多少应用声明了 MediaBrowserService，本应用是否在列。 */
  static String describeMediaBrowserServices(Context ctx) {
    try {
      Intent intent = new Intent(android.service.media.MediaBrowserService.SERVICE_INTERFACE);
      List<ResolveInfo> list = ctx.getPackageManager().queryIntentServices(intent, PackageManager.GET_META_DATA);
      List<String> names = new ArrayList<>();
      boolean self = false;
      for (ResolveInfo info : list) {
        String pkg = info.serviceInfo == null ? "?" : info.serviceInfo.packageName;
        if (ctx.getPackageName().equals(pkg)) self = true;
        if (names.size() < 12) names.add(pkg);
      }
      return "mediaBrowserSvc:" + list.size() + (self ? " (self=yes)" : " (self=no)")
        + " [" + String.join(",", names) + "]";
    } catch (Throwable e) {
      return "mediaBrowserSvc: error " + e;
    }
  }
}
