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
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import java.util.ArrayList;
import java.util.List;

/**
 * 车机媒体浏览器服务：向比亚迪媒体中心/语音助手暴露一个标准的
 * MediaBrowserService，使本应用被视为“可接管的媒体应用”。
 */
public class BydMediaBrowserService extends MediaBrowserServiceCompat {
  private static final String ROOT_ID = "lx_root";
  private static final String LOCAL_ID = "lx_local";

  /** 静态引用：车机侧查询播放状态时，MediaSession 必须报告真实状态。 */
  private static MediaSessionCompat sSession;

  private MediaSessionCompat session;

  @Override
  public void onCreate() {
    super.onCreate();
    try {
      session = new MediaSessionCompat(this, "LXMusic");
      session.setActive(true);
      setSessionToken(session.getSessionToken());
      sSession = session;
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
      if (sSession == session) sSession = null;
      session = null;
    }
    super.onDestroy();
  }

  /** 由播放状态上报驱动：让车机通过 MediaSession 读到真实的播放状态/曲目。 */
  static void updatePlaybackState(boolean playing, String title, String artist) {
    MediaSessionCompat s = sSession;
    if (s == null) return;
    try {
      long actions = PlaybackStateCompat.ACTION_PLAY
        | PlaybackStateCompat.ACTION_PAUSE
        | PlaybackStateCompat.ACTION_PLAY_PAUSE
        | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
        | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
        | PlaybackStateCompat.ACTION_STOP;
      PlaybackStateCompat state = new PlaybackStateCompat.Builder()
        .setActions(actions)
        .setState(playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
          PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, playing ? 1.0f : 0.0f)
        .build();
      s.setPlaybackState(state);

      MediaMetadataCompat.Builder md = new MediaMetadataCompat.Builder()
        .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title == null ? "" : title)
        .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist == null ? "" : artist);
      s.setMetadata(md.build());
    } catch (Throwable e) {
      VoiceDiagnostics.recordAction(null, "mediaBrowserService", "state error: " + e);
    }
  }

  /** 探测：本应用是否声明了 MediaBrowserService（不依赖包可见性）。 */
  static String describeDeclaration(Context ctx) {
    try {
      android.content.ComponentName cn = new android.content.ComponentName(ctx, BydMediaBrowserService.class);
      android.content.pm.ServiceInfo info = ctx.getPackageManager().getServiceInfo(cn, 0);
      return "decl=yes exported=" + info.exported;
    } catch (Throwable e) {
      return "decl=no (" + e.getClass().getSimpleName() + ")";
    }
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
