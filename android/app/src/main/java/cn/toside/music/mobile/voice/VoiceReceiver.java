package cn.toside.music.mobile.voice;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.widget.Toast;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactContext;
import com.facebook.react.bridge.WritableMap;

import java.util.Locale;

import cn.toside.music.mobile.MainActivity;
import cn.toside.music.mobile.MainApplication;
import com.facebook.react.ReactInstanceManager;

/**
 * 接收 BYD 车机 / 酷我语音广播, 转成 JS 的 voice-command 事件。
 */
public class VoiceReceiver extends BroadcastReceiver {
  private static final String TAG = "VoiceCommand";

  // BYD 语音服务动作
  public static final String ACTION_AUTOVOICE_SEARCH = "com.byd.action.AUTOVOICE_SEARCH";
  public static final String ACTION_AUTOVOICE_SEARCH_PLUS = "com.byd.action.AUTOVOICE_SEARCH_PLUS";
  public static final String ACTION_AUTOVOICE_PLAY_RANDOM = "com.byd.action.AUTOVOICE_PLAY_RANDOM";
  public static final String ACTION_AUTOVOICE_PLAY_FAVORITE = "com.byd.action.AUTOVOICE_PLAY_FAVORITE";
  public static final String ACTION_AUTOVOICE_PLAY_LATELY = "com.byd.action.AUTOVOICE_PLAY_LATELY";
  public static final String ACTION_AUTOVOICE_PLAY_DOWNLOAD = "com.byd.action.AUTOVOICE_PLAY_DOWNLOAD";
  public static final String ACTION_AUTOVOICE_RECOMMEND = "com.byd.action.AUTOVOICE_RECOMMEND";
  public static final String ACTION_AUTOVOICE_JUMP_TO = "com.byd.action.AUTOVOICE_JUMP_TO";

  // 酷我车机动作
  public static final String ACTION_KUWO_START_APP = "cn.kuwo.kwmusicauto.action.STARTAPP";
  public static final String ACTION_KUWO_PLAY_MUSIC = "cn.kuwo.kwmusicauto.action.PLAY_MUSIC";
  public static final String ACTION_KUWO_SEARCH_MUSIC = "cn.kuwo.kwmusicauto.action.SEARCH_MUSIC";
  public static final String ACTION_KUWO_PLAY_MUSIC_BY_TYPE = "cn.kuwo.kwmusicauto.action.PLAY_MUSIC_BY_TYPE";
  public static final String ACTION_KUWO_PLAY_ALBUM = "cn.kuwo.kwmusicauto.action.PLAY_ALBUM";
  public static final String ACTION_KUWO_SEARCH_AND_PLAY_BY_SONGLIST_ID =
    "cn.kuwo.kwmusicauto.action.SEARCH_AND_PLAY_MUSIC_BY_SONGLISTID";
  public static final String ACTION_KUWO_OPEN_FAVORITE = "cn.kuwo.kwmusicauto.action.OPEN_FAVORITE_MUSIC";
  public static final String ACTION_KUWO_VIP_PLAY_ALL = "cn.kuwo.kwmusicauto.action.vip.PLAY_ALL_MUSIC";
  public static final String ACTION_KUWO_PLAY_MUSIC_INDEX = "cn.kuwo.kwmusicauto.action.PLAY_MUSIC_INDEX";
  public static final String ACTION_KUWO_JUMP = "cn.kuwo.kwmusicauto.action.JUMP";
  public static final String ACTION_KUWO_RANDOM_PLAY = "cn.kuwo.kwmusicauto.action.RANDOM_PLAY_MUSIC";
  public static final String ACTION_KUWO_PAGE_OPERATION = "cn.kuwo.kwmusicauto.action.PAGE_OPERATION";
  public static final String ACTION_COMMON_RESULT = "com.byd.action.AUTOVOICE_COMMON_RESULT";
  public static final String ACTION_KUWO_MEDIA_BUTTON = "cn.kuwo.kwmusicauto.action.MEDIA_BUTTON";
  public static final String ACTION_KUWO_CAR_ACTIONS = "cn.kuwo.music.car.actions";

  // 指令类型
  private static final String TYPE_SEARCH_PLAY = "searchPlay";
  private static final String TYPE_PLAYER = "player";
  private static final String TYPE_CONTINUE_PLAY = "continuePlay";
  private static final String TYPE_PLAY_FAVORITE = "playFavorite";
  private static final String TYPE_OPEN_APP = "openApp";

  private static final int MAX_TEXT_LENGTH = 200;

  private static final String EXTRA_KEYWORDS_SEARCH = "EXTRA_KEYWORDS_SEARCH";
  private static final String EXTRA_ARTIST_SEARCH = "EXTRA_ARTIST_SEARCH";
  private static final String EXTRA_MEDIA_COMMAND = "EXTRA";

  private static final String[] QUERY_KEYS = new String[]{
    "keyword", "query", "songname", "songName", "song", "name", "value",
    "content", "key", "search", "title", "word", "searchKey"
  };

  private static final String[] SINGER_KEYS = new String[]{
    "singer", "singerName", "singername", "singer_name", "singers",
    "artist", "artistName", "artist_name", "artists", "albumArtist", "album_artist"
  };

  private static final String[] CHINESE_PREFIXES = new String[]{
    "听听", "来听", "播放", "来一首", "来首", "放一首", "放首",
    "播放一下", "给我播放", "想听", "我想听"
  };

  private static final String[] ENGLISH_PREFIXES = new String[]{
    "play ", "play:", "song ", "search "
  };

  @Override
  public void onReceive(Context context, Intent intent) {
    if (context == null || intent == null) return;

    VoiceRegistrar.register(context);

    String action = intent.getAction();
    Log.i(TAG, "receive action=" + action);

    Bundle extras = intent.getExtras();
    if (extras != null) {
      for (String key : extras.keySet()) {
        Log.d(TAG, "extra[" + key + "] = " + extras.get(key));
      }
    }

    VoiceDiagnostics.recordAction(context, action, summarizeExtras(extras));

    if (VoiceSettings.isTipEnabled(context)) {
      String brief = summarizeExtras(extras);
      if (brief != null && brief.length() > 90) brief = brief.substring(0, 90) + "…";
      showToast(context, "语音指令已到: " + (action == null ? "(无action)" : action) + (brief == null || brief.isEmpty() ? "" : " " + brief));
    }

    if (action == null) return;

    if (ACTION_KUWO_START_APP.equals(action)) {
      dispatch(context, TYPE_OPEN_APP, null, null, null);
    } else if (ACTION_AUTOVOICE_SEARCH.equals(action) || ACTION_AUTOVOICE_SEARCH_PLUS.equals(action)) {
      String keyword = extras == null ? null : extras.getString(EXTRA_KEYWORDS_SEARCH);
      String artist = extras == null ? null : extras.getString(EXTRA_ARTIST_SEARCH);
      if (keyword == null || keyword.trim().isEmpty()) {
        // 小迪的 extras 键名可能与本应用预期不同，这里对所有 String 型 extras 做一次兜底解析
        keyword = extractQuery(extras);
      }
      if (artist == null || artist.trim().isEmpty()) {
        artist = extractSinger(extras);
      }
      String query = keyword == null ? null : stripPlayPrefix(keyword.trim());
      VoiceDiagnostics.recordAction(context, "search-parse",
        "keyword=" + (keyword == null ? "null" : keyword) + ";artist=" + (artist == null ? "null" : artist));
      if (query != null && !query.isEmpty()) {
        dispatch(context, TYPE_SEARCH_PLAY, query, trimSinger(artist), null);
      } else {
        dispatchKeywordFallback(context, artist);
      }
    } else if (ACTION_AUTOVOICE_PLAY_FAVORITE.equals(action)) {
      dispatch(context, TYPE_PLAY_FAVORITE, null, null, null);
    } else if (ACTION_AUTOVOICE_PLAY_RANDOM.equals(action)
      || ACTION_AUTOVOICE_PLAY_LATELY.equals(action)
      || ACTION_AUTOVOICE_PLAY_DOWNLOAD.equals(action)
      || ACTION_AUTOVOICE_RECOMMEND.equals(action)
      || ACTION_AUTOVOICE_JUMP_TO.equals(action)
      || ACTION_KUWO_OPEN_FAVORITE.equals(action)
      || ACTION_KUWO_VIP_PLAY_ALL.equals(action)
      || ACTION_KUWO_CAR_ACTIONS.equals(action)
      || ACTION_KUWO_RANDOM_PLAY.equals(action)) {
      dispatch(context, TYPE_CONTINUE_PLAY, null, null, null);
    } else if (ACTION_KUWO_SEARCH_MUSIC.equals(action)
      || ACTION_KUWO_PLAY_MUSIC.equals(action)
      || ACTION_KUWO_SEARCH_AND_PLAY_BY_SONGLIST_ID.equals(action)
      || ACTION_KUWO_PLAY_MUSIC_INDEX.equals(action)
      || ACTION_KUWO_PLAY_MUSIC_BY_TYPE.equals(action)
      || ACTION_KUWO_PLAY_ALBUM.equals(action)) {
      String query = extractQuery(extras);
      if (query != null && !query.isEmpty()) {
        dispatch(context, TYPE_SEARCH_PLAY, query, extractSinger(extras), null);
      } else {
        dispatchKeywordFallback(context, extractSinger(extras));
      }
    } else if (ACTION_KUWO_JUMP.equals(action)) {
      dispatch(context, TYPE_OPEN_APP, null, null, null);
    } else if (ACTION_KUWO_PAGE_OPERATION.equals(action)) {
      dispatch(context, TYPE_OPEN_APP, null, null, null);
    } else if (ACTION_KUWO_MEDIA_BUTTON.equals(action)) {
      String command = intent.getStringExtra(EXTRA_MEDIA_COMMAND);
      Log.i(TAG, "MEDIA_BUTTON cmd=" + command);
      if (command != null && !command.trim().isEmpty()) {
        dispatch(context, TYPE_PLAYER, command.trim(), null, null);
      }
    }
  }

  private static void dispatchKeywordFallback(Context context, String text) {
    String value = trimSinger(text);
    if (value != null && !value.isEmpty()) {
      dispatch(context, TYPE_SEARCH_PLAY, stripPlayPrefix(value), null, null);
    } else {
      dispatch(context, TYPE_OPEN_APP, null, null, null);
    }
  }

  public static void dispatch(Context context, String type, String keyword, String artist,
                               String playerAction) {
    Log.i(TAG, "dispatch: type=" + type + ", keyword=" + keyword + ", artist=" + artist
      + ", cmd=" + playerAction);

    keyword = keyword == null ? null : truncate(keyword, MAX_TEXT_LENGTH);
    artist = artist == null ? null : truncate(artist, MAX_TEXT_LENGTH);

    if (TYPE_SEARCH_PLAY.equals(type) || TYPE_PLAYER.equals(type)
      || TYPE_CONTINUE_PLAY.equals(type) || TYPE_PLAY_FAVORITE.equals(type)) {
      // 「语音输入」模式下由监听者拿走文字，不再落盘、不再转发给 JS，避免同时触发播放
      if (VoicePendingStore.offer(context, type, keyword, artist, playerAction)) {
        Log.i(TAG, "dispatch captured as voice input: " + keyword);
        return;
      }
    }

    ReactContext reactContext = getReactContext(context);
    if (reactContext == null || !reactContext.hasActiveReactInstance()) {
      launchApp(context);
      return;
    }

    try {
      WritableMap map = Arguments.createMap();
      map.putString("type", type);
      if (keyword != null) map.putString("keyword", keyword);
      if (artist != null) map.putString("artist", artist);
      if (playerAction != null) map.putString("playerAction", playerAction);
      VoiceEvent.send(reactContext, map);
    } catch (Exception e) {
      Log.w(TAG, "dispatch event failed", e);
    }
  }

  private static ReactContext getReactContext(Context context) {
    try {
      Context applicationContext = context.getApplicationContext();
      if (!(applicationContext instanceof MainApplication)) return null;
      MainApplication application = (MainApplication) applicationContext;
      ReactInstanceManager manager = application.getReactNativeHost().getReactInstanceManager();
      if (manager == null) return null;
      return manager.getCurrentReactContext();
    } catch (Exception e) {
      Log.w(TAG, "getReactContext failed", e);
      return null;
    }
  }

  private static void launchApp(Context context) {
    try {
      Intent intent = new Intent(context, MainActivity.class);
      // FLAG_ACTIVITY_NEW_TASK(0x10000000) | FLAG_ACTIVITY_CLEAR_TOP(0x04000000)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
      context.startActivity(intent);
    } catch (Exception e) {
      Log.w(TAG, "launchApp failed", e);
    }
  }

  private static String extractQuery(Bundle extras) {
    if (extras == null) return null;
    try {
      for (String key : QUERY_KEYS) {
        if (!extras.containsKey(key)) continue;
        String value = extras.getString(key);
        if (value == null) continue;
        value = value.trim();
        if (value.isEmpty()) continue;
        return stripPlayPrefix(value);
      }
      for (String key : extras.keySet()) {
        if (isSystemExtra(key)) continue;
        Object raw = extras.get(key);
        if (!(raw instanceof String)) continue;
        String value = ((String) raw).trim();
        if (value.isEmpty()) continue;
        if (isSystemValue(value)) continue;
        return stripPlayPrefix(value);
      }
    } catch (Exception e) {
      Log.w(TAG, "extractQuery failed", e);
    }
    return null;
  }

  private static String extractSinger(Bundle extras) {
    if (extras == null) return null;
    try {
      for (String key : SINGER_KEYS) {
        if (!extras.containsKey(key)) continue;
        String value = extras.getString(key);
        if (value == null) continue;
        value = value.trim();
        if (!value.isEmpty()) return value;
      }
    } catch (Exception e) {
      Log.w(TAG, "extractSinger failed", e);
    }
    return null;
  }

  private static boolean isSystemExtra(String key) {
    return key == null || key.equals("android.intent.extra.TEXT") || key.startsWith("android.");
  }

  private static boolean isSystemValue(String value) {
    if (value == null) return true;
    String v = value.trim();
    if (v.isEmpty()) return true;
    if (v.equals("true") || v.equals("false")) return true;
    if (v.matches("[0-9]+")) return true;
    if (v.startsWith("cn.") || v.startsWith("com.") || v.startsWith("http")) return true;
    if (v.contains("/") && v.contains(".")) return true;
    return false;
  }

  private static String stripPlayPrefix(String input) {
    if (input == null) return null;
    String text = input.trim();
    for (String prefix : CHINESE_PREFIXES) {
      if (text.startsWith(prefix)) return text.substring(prefix.length()).trim();
    }
    String lower = text.toLowerCase(Locale.ROOT);
    for (String prefix : ENGLISH_PREFIXES) {
      if (lower.startsWith(prefix)) return text.substring(prefix.length()).trim();
    }
    return text;
  }

  private static String trimSinger(String value) {
    if (value == null) return null;
    String text = value.trim();
    return text.isEmpty() ? null : text;
  }

  private static String truncate(String value, int maxLength) {
    if (value.length() <= maxLength) return value;
    return value.substring(0, maxLength);
  }

  /** 把 extras 拼成一行诊断文本（跳过系统键，最多 300 字）。 */
  private static String summarizeExtras(Bundle extras) {
    if (extras == null) return "";
    StringBuilder builder = new StringBuilder();
    try {
      for (String key : extras.keySet()) {
        if (isSystemExtra(key)) continue;
        Object raw = extras.get(key);
        if (raw == null) continue;
        if (builder.length() > 0) builder.append(", ");
        builder.append(key).append('=').append(raw);
        if (builder.length() > 300) break;
      }
    } catch (Exception e) {
      Log.w(TAG, "summarizeExtras failed", e);
      return "";
    }
    return truncate(builder.toString(), 300);
  }

  private static void showToast(final Context context, final String message) {
    try {
      new Handler(Looper.getMainLooper()).post(new Runnable() {
        @Override
        public void run() {
          try {
            Toast.makeText(context.getApplicationContext(), message, Toast.LENGTH_SHORT).show();
          } catch (Exception e) {
            Log.w(TAG, "toast failed", e);
          }
        }
      });
    } catch (Exception e) {
      Log.w(TAG, "toast failed", e);
    }
  }
}
