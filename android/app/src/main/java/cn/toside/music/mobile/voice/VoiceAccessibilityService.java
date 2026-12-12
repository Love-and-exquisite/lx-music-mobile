package cn.toside.music.mobile.voice;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Log;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.LinkedHashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 无障碍「抢答」：监听小迪窗口里出现的文字，抓出「播放/搜索 XXX」里的 XXX，
 * 直接交给本地搜索播放。默认关闭，需要用户在系统设置里手动开启。
 */
public class VoiceAccessibilityService extends AccessibilityService {
  private static final String TAG = "VoiceA11y";
  private static final String[] TARGET_PACKAGES = {
    "com.byd.autovoice", "com.byd.autovoice.engine", "com.byd.autovoice.tts",
  };
  private static final Pattern PLAY_PATTERN = Pattern.compile(
      "(?:播放|放一首|放首|来一首|来首|我想听|想听|搜索|搜一下|搜|点播)[\\s:：,，。.、]*([^\\s，。,.!?！？、]{1,30})");
  private static final String[] SKIP_WORDS = {
    "音乐", "网络不好", "本地音乐", "为你", "小迪", "没有找到", "暂时",
  };

  private String lastText = "";
  private long lastAt = 0L;

  @Override
  public void onAccessibilityEvent(AccessibilityEvent event) {
    if (event == null) return;
    CharSequence pkg = event.getPackageName();
    if (pkg == null || !isTarget(pkg.toString())) return;
    String text = collect(event);
    if (TextUtils.isEmpty(text)) return;
    long now = System.currentTimeMillis();
    if (text.equals(lastText) && now - lastAt < 3000) return;
    lastText = text;
    lastAt = now;
    VoiceDiagnostics.recordAction(this, "a11y", truncate(text, 160));
    String query = extractQuery(text);
    if (query != null) {
      VoiceDiagnostics.recordAction(this, "a11y-play", query);
      VoiceReceiver.dispatch(this, "searchPlay", query, null, null);
    }
  }

  @Override
  public void onInterrupt() {
  }

  private static boolean isTarget(String pkg) {
    for (String p : TARGET_PACKAGES) {
      if (pkg.equals(p) || pkg.startsWith(p + ".")) return true;
    }
    return false;
  }

  private String collect(AccessibilityEvent event) {
    Set<String> parts = new LinkedHashSet<>();
    for (CharSequence c : event.getText()) {
      if (!TextUtils.isEmpty(c)) parts.add(c.toString().trim());
    }
    AccessibilityNodeInfo root = null;
    try {
      root = getRootInActiveWindow();
    } catch (Throwable ignored) {
    }
    if (root != null) {
      try {
        walk(root, parts, 0);
      } catch (Throwable ignored) {
      } finally {
        try {
          root.recycle();
        } catch (Throwable ignored) {
        }
      }
    }
    if (parts.isEmpty()) return "";
    StringBuilder sb = new StringBuilder();
    for (String p : parts) {
      if (p.length() == 0) continue;
      if (sb.length() > 0) sb.append(' ');
      sb.append(p);
      if (sb.length() > 300) break;
    }
    return sb.toString();
  }

  private void walk(AccessibilityNodeInfo node, Set<String> out, int depth) {
    if (node == null || depth > 6 || out.size() > 40) return;
    try {
      CharSequence t = node.getText();
      if (!TextUtils.isEmpty(t)) out.add(t.toString().trim());
      CharSequence d = node.getContentDescription();
      if (!TextUtils.isEmpty(d)) out.add(d.toString().trim());
      int n = node.getChildCount();
      for (int i = 0; i < n; i++) {
        AccessibilityNodeInfo child = node.getChild(i);
        if (child == null) continue;
        try {
          walk(child, out, depth + 1);
        } finally {
          try {
            child.recycle();
          } catch (Throwable ignored) {
          }
        }
      }
    } catch (Throwable ignored) {
    }
  }

  private static String extractQuery(String text) {
    Matcher m = PLAY_PATTERN.matcher(text);
    while (m.find()) {
      String q = m.group(1);
      if (TextUtils.isEmpty(q)) continue;
      q = q.trim();
      for (String skip : SKIP_WORDS) {
        if (q.startsWith(skip) || q.equals(skip)) {
          q = null;
          break;
        }
      }
      if (q != null && q.length() >= 1) return q;
    }
    return null;
  }

  private static String truncate(String s, int max) {
    if (s == null) return "";
    return s.length() <= max ? s : s.substring(0, max) + "…";
  }

  public static boolean isEnabled(Context ctx) {
    try {
      String enabled = Settings.Secure.getString(
          ctx.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
      if (enabled == null) return false;
      return enabled.contains(ctx.getPackageName() + "/" + VoiceAccessibilityService.class.getName());
    } catch (Throwable e) {
      return false;
    }
  }

  /** 依次尝试打开无障碍设置页 / 系统设置页，返回结果用于诊断。 */
  public static String openSettings(Context ctx) {
    String last = "";
    String[] actions = new String[] {
        Settings.ACTION_ACCESSIBILITY_SETTINGS,
        Settings.ACTION_SETTINGS,
    };
    for (String action : actions) {
      try {
        Intent intent = new Intent(action);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
        return "ok:" + action;
      } catch (Throwable e) {
        last = e.getClass().getSimpleName();
        Log.w(TAG, "open settings failed: " + action, e);
      }
    }
    return "fail:" + last;
  }
}
