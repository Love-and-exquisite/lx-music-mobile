package cn.toside.music.mobile.voice;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 车机语音链路探测：看某个广播到底有谁在监听、车机上哪些包像语音助手/音乐应用。
 *
 * 只做只读查询，用于在设置页判断「注册广播没人收」还是「指令没发给我们」。
 */
public final class VoiceProbe {
  private static final String[] ACTIONS = {
    "com.byd.action.FUNCTION_UPDATE",
    "com.byd.action.NOTIFY_AUTOVOICE_CURRENT_STATE",
    "com.byd.action.AUTOVOICE_SEARCH",
    "com.byd.action.AUTOVOICE_JUMP_TO",
    "com.byd.action.AUTOVOICE_RECOMMEND",
    "cn.kuwo.kwmusicauto.action.STARTAPP",
    "android.intent.action.MEDIA_BUTTON",
    "android.media.action.MEDIA_PLAY_FROM_SEARCH",
  };

  private static final String[] ACTION_LABELS = {
    "FUNCTION_UPDATE",
    "NOTIFY_STATE",
    "AUTOVOICE_SEARCH",
    "AUTOVOICE_JUMP_TO",
    "AUTOVOICE_RECOMMEND",
    "KUWO_STARTAPP",
    "MEDIA_BUTTON",
    "PLAY_FROM_SEARCH",
  };

  private static final String[] VOICE_KEYWORDS = {
    "voice", "assist", "asr", "speech", "autovoice", "speak", "xiao", "didi",
  };

  private VoiceProbe() {
  }

  /** 探测结果，多行文本，失败时返回空串（不抛异常）。 */
  public static String describe(Context ctx) {
    if (ctx == null) return "";
    try {
      StringBuilder sb = new StringBuilder();
      PackageManager pm = ctx.getPackageManager();
      for (int i = 0; i < ACTIONS.length; i++) {
        sb.append(ACTION_LABELS[i]).append(": ");
        sb.append(describeReceivers(pm, ACTIONS[i]));
        sb.append('\n');
      }
      sb.append("voice pkgs: ").append(describeVoicePackages(pm));
      sb.append("\nmedia browse svc: ").append(describeMediaBrowsers(pm));
      sb.append("\nmusic apps: ").append(describeAppMusicApps(pm));
      sb.append("\nmedia svc decl: ").append(BydMediaBrowserService.describeDeclaration(ctx));
      sb.append("\na11y: ").append(VoiceAccessibilityService.isEnabled(ctx) ? "enabled" : "disabled");
      return sb.toString();
    } catch (Exception e) {
      return "";
    }
  }

  private static String describeReceivers(PackageManager pm, String action) {
    try {
      Intent intent = new Intent(action);
      List<ResolveInfo> list;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        list = pm.queryBroadcastReceivers(intent, PackageManager.MATCH_ALL);
      } else {
        list = pm.queryBroadcastReceivers(intent, 0);
      }
      if (list == null || list.isEmpty()) return "0";
      Set<String> names = new LinkedHashSet<>();
      for (ResolveInfo info : list) {
        if (info == null) continue;
        String pkg = null;
        if (info.activityInfo != null) pkg = info.activityInfo.packageName;
        else if (info.serviceInfo != null) pkg = info.serviceInfo.packageName;
        if (pkg != null) names.add(pkg);
        if (names.size() >= 4) break;
      }
      return list.size() + " (" + join(names) + ")";
    } catch (Exception e) {
      return "err";
    }
  }

  private static String describeVoicePackages(PackageManager pm) {
    try {
      List<PackageInfo> packages = pm.getInstalledPackages(0);
      List<String> voices = new ArrayList<>();
      List<String> players = new ArrayList<>();
      for (PackageInfo info : packages) {
        if (info == null || info.packageName == null) continue;
        String name = info.packageName.toLowerCase(Locale.US);
        if (matchesAny(name, VOICE_KEYWORDS)) {
          if (voices.size() < 8) voices.add(info.packageName + "(" + info.versionName + ")");
        } else if ((name.contains("music") || name.contains("media")) && players.size() < 6) {
          players.add(info.packageName);
        }
      }
      if (voices.isEmpty() && players.isEmpty()) return "(none)";
      StringBuilder sb = new StringBuilder();
      sb.append(join(voices));
      if (!players.isEmpty()) sb.append(" | music: ").append(join(players));
      return sb.toString();
    } catch (Exception e) {
      return "err";
    }
  }

  /** 车机上提供 MediaBrowserService 的应用（语音助手通常通过它发现/控制播放器）。 */
  private static String describeAppMusicApps(PackageManager pm) {
    try {
      Intent intent = new Intent(Intent.ACTION_MAIN);
      intent.addCategory("android.intent.category.APP_MUSIC");
      List<ResolveInfo> list = pm.queryIntentActivities(intent, 0);
      if (list == null || list.isEmpty()) return "0 (self=no)";
      Set<String> names = new LinkedHashSet<>();
      boolean self = false;
      for (ResolveInfo info : list) {
        if (info == null || info.activityInfo == null) continue;
        String pkg = info.activityInfo.packageName;
        names.add(pkg);
        if ("com.netease.cloudmusic.iot".equals(pkg)) self = true;
      }
      return list.size() + (self ? " (self=yes)" : " (self=no)") + " (" + join(names) + ")";
    } catch (Throwable e) {
      return "err " + e;
    }
  }

  private static String describeMediaBrowsers(PackageManager pm) {
    try {
      Intent intent = new Intent("android.media.browse.MediaBrowserService");
      List<ResolveInfo> list;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        list = pm.queryIntentServices(intent, PackageManager.MATCH_ALL);
      } else {
        list = pm.queryIntentServices(intent, 0);
      }
      if (list == null || list.isEmpty()) return "0";
      Set<String> names = new LinkedHashSet<>();
      boolean selfBrowser = false;
      String selfPkg = "com.netease.cloudmusic.iot";
      for (ResolveInfo info : list) {
        if (info == null || info.serviceInfo == null) continue;
        String pkg = info.serviceInfo.packageName;
        if (pkg != null && pkg.equals(selfPkg)) selfBrowser = true;
        if (names.size() < 6) names.add(pkg);
      }
      if (selfBrowser) names.add(selfPkg + "(self)");
      return list.size() + (selfBrowser ? " (self=yes)" : " (self=no)") + " (" + join(names) + ")";
    } catch (Exception e) {
      return "err";
    }
  }

  private static boolean matchesAny(String name, String[] keywords) {    for (String keyword : keywords) {
      if (name.contains(keyword)) return true;
    }
    return false;
  }

  private static String join(Iterable<String> values) {
    StringBuilder sb = new StringBuilder();
    for (String value : values) {
      if (sb.length() > 0) sb.append(", ");
      sb.append(value);
    }
    return sb.toString();
  }
}
