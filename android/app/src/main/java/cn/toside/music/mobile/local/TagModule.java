package cn.toside.music.mobile.local;

import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.util.Log;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

/**
 * 读取音频文件的扩展标签。
 *
 * react-native-local-media-metadata 只暴露 name / singer / albumName / interval / bitrate /
 * type / ext / size，缺少作曲人、年份等字段；FileSystem.readFile 又不支持按 offset/length
 * 读取，所以这里用 MediaMetadataRetriever 在原生侧直接取。
 */
public class TagModule extends ReactContextBaseJavaModule {
    private static final String TAG = "TagModule";

    public TagModule(ReactApplicationContext reactContext) {
        super(reactContext);
    }

    @Override
    public String getName() {
        return "TagModule";
    }

    /**
     * 读取扩展标签。无论成功失败都 resolve 一个固定 6 个 key 的 map，值只可能是 String 或 null。
     */
    @ReactMethod
    public void getExtraTags(String path, Promise promise) {
        if (path == null || path.isEmpty()) {
            promise.resolve(createEmptyResult());
            return;
        }

        new Thread(() -> {
            WritableMap result = null;
            try {
                result = readTags(path);
            } catch (Exception e) {
                // 兜底：线程内任何未预期异常都不能让 JS 侧等不到结果
                Log.w(TAG, "getExtraTags failed: " + path, e);
            }
            try {
                // resolve 本身也不能抛出到线程外，否则未捕获异常会直接杀掉进程
                promise.resolve(result != null ? result : createEmptyResult());
            } catch (Exception e) {
                Log.w(TAG, "getExtraTags resolve failed: " + path, e);
            }
        }, "TagModule-getExtraTags").start();
    }

    private WritableMap readTags(String path) {
        WritableMap result = createEmptyResult();
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            setDataSource(retriever, path);
            putMetadata(result, retriever, "composer", MediaMetadataRetriever.METADATA_KEY_COMPOSER);
            putMetadata(result, retriever, "year", MediaMetadataRetriever.METADATA_KEY_YEAR);
            putMetadata(result, retriever, "genre", MediaMetadataRetriever.METADATA_KEY_GENRE);
            putMetadata(result, retriever, "track", MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER);
            putMetadata(result, retriever, "disc", MediaMetadataRetriever.METADATA_KEY_DISC_NUMBER);
            putMetadata(result, retriever, "albumArtist", MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);
        } catch (Exception e) {
            Log.w(TAG, "getExtraTags failed: " + path, e);
            result = createEmptyResult();
        } finally {
            try {
                retriever.release();
            } catch (Exception e) {
                Log.w(TAG, "getExtraTags release failed: " + path, e);
            }
        }
        return result;
    }

    /**
     * content:// 走 SAF 的 Uri 重载，普通文件路径走 String 重载。
     */
    private void setDataSource(MediaMetadataRetriever retriever, String path) {
        Uri uri = Uri.parse(path);
        String scheme = uri.getScheme();
        if ("content".equals(scheme)) {
            retriever.setDataSource(getReactApplicationContext(), uri);
        } else if ("file".equals(scheme)) {
            String filePath = uri.getPath();
            if (filePath != null && !filePath.isEmpty()) {
                retriever.setDataSource(filePath);
            } else {
                retriever.setDataSource(path);
            }
        } else {
            retriever.setDataSource(path);
        }
    }

    private void putMetadata(WritableMap map, MediaMetadataRetriever retriever, String key, int keyCode) {
        String value = retriever.extractMetadata(keyCode);
        if (value == null || value.trim().isEmpty()) {
            map.putNull(key);
        } else {
            map.putString(key, value.trim());
        }
    }

    private WritableMap createEmptyResult() {
        WritableMap map = Arguments.createMap();
        map.putNull("composer");
        map.putNull("year");
        map.putNull("genre");
        map.putNull("track");
        map.putNull("disc");
        map.putNull("albumArtist");
        return map;
    }
}
