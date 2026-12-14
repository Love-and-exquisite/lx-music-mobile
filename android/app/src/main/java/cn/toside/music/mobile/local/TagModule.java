package cn.toside.music.mobile.local;

import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.util.Log;

import androidx.documentfile.provider.DocumentFile;

import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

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
     * 把本地文件写入 SAF 目录（本地曲库目录），用于"缓存到本地"。
     * treeUri 是 openDocumentTree 返回的 content://.../tree/... URI。
     * 返回写入后的 document URI；失败 reject。
     */
    @ReactMethod
    public void saveToTree(String treeUri, String fileName, String srcPath, Promise promise) {
        if (treeUri == null || treeUri.isEmpty() || fileName == null || fileName.isEmpty() || srcPath == null || srcPath.isEmpty()) {
            promise.reject("E_ARGS", "参数为空");
            return;
        }
        new Thread(() -> {
            try {
                DocumentFile root = DocumentFile.fromTreeUri(getReactApplicationContext(), Uri.parse(treeUri));
                if (root == null || !root.exists() || !root.canWrite()) {
                    promise.reject("E_TREE", "目录不可写");
                    return;
                }
                DocumentFile existing = root.findFile(fileName);
                if (existing != null) existing.delete();
                DocumentFile target = root.createFile(guessMime(fileName), fileName);
                if (target == null) {
                    promise.reject("E_CREATE", "创建文件失败");
                    return;
                }
                InputStream in = new FileInputStream(srcPath);
                OutputStream out = getReactApplicationContext().getContentResolver().openOutputStream(target.getUri());
                if (out == null) throw new IOException("openOutputStream 返回 null");
                try {
                    byte[] buffer = new byte[64 * 1024];
                    int len;
                    while ((len = in.read(buffer)) > 0) out.write(buffer, 0, len);
                } finally {
                    try { in.close(); } catch (Exception ignored) { }
                    try { out.close(); } catch (Exception ignored) { }
                }
                promise.resolve(target.getUri().toString());
            } catch (Exception e) {
                Log.w(TAG, "saveToTree failed: " + srcPath, e);
                try {
                    promise.reject("E_SAVE", e.getMessage() == null ? String.valueOf(e) : e.getMessage());
                } catch (Exception ignored) { }
            }
        }, "TagModule-saveToTree").start();
    }

    private static String guessMime(String fileName) {
        String lower = fileName.toLowerCase();
        if (lower.endsWith(".flac")) return "audio/flac";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".ogg") || lower.endsWith(".opus")) return "audio/ogg";
        return "audio/*";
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
     * 一次性读取「基础信息 + 扩展标签」。
     *
     * 扫描本地音乐时每首歌原来要建两个 MediaMetadataRetriever（readMetadata 一个、getExtraTags 一个），
     * 而每建一次都要重新打开文件、解析容器，在车机上非常慢。这里合并成一次读取，
     * JS 侧优先用它，拿不到再退化成「基础信息 + 扩展标签」两次调用。
     */
    @ReactMethod
    public void getAllTags(String path, Promise promise) {
        if (path == null || path.isEmpty()) {
            promise.resolve(createEmptyFullResult());
            return;
        }

        new Thread(() -> {
            WritableMap result = null;
            try {
                result = readAllTags(path);
            } catch (Exception e) {
                Log.w(TAG, "getAllTags failed: " + path, e);
            }
            try {
                promise.resolve(result != null ? result : createEmptyFullResult());
            } catch (Exception e) {
                Log.w(TAG, "getAllTags resolve failed: " + path, e);
            }
        }, "TagModule-getAllTags").start();
    }

    private WritableMap readAllTags(String path) {
        WritableMap result = createEmptyFullResult();
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            setDataSource(retriever, path);
            putMetadata(result, retriever, "name", MediaMetadataRetriever.METADATA_KEY_TITLE);
            putMetadata(result, retriever, "singer", MediaMetadataRetriever.METADATA_KEY_ARTIST);
            putMetadata(result, retriever, "albumName", MediaMetadataRetriever.METADATA_KEY_ALBUM);
            putMetadata(result, retriever, "bitrate", MediaMetadataRetriever.METADATA_KEY_BITRATE);
            putMetadata(result, retriever, "composer", MediaMetadataRetriever.METADATA_KEY_COMPOSER);
            putMetadata(result, retriever, "year", MediaMetadataRetriever.METADATA_KEY_YEAR);
            putMetadata(result, retriever, "genre", MediaMetadataRetriever.METADATA_KEY_GENRE);
            putMetadata(result, retriever, "track", MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER);
            putMetadata(result, retriever, "disc", MediaMetadataRetriever.METADATA_KEY_DISC_NUMBER);
            putMetadata(result, retriever, "albumArtist", MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST);

            String duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (duration != null && !duration.trim().isEmpty()) {
                try {
                    // MediaMetadataRetriever 返回的是毫秒，JS 侧 interval 用秒
                    double seconds = Double.parseDouble(duration.trim()) / 1000d;
                    result.putDouble("interval", seconds);
                } catch (NumberFormatException e) {
                    result.putNull("interval");
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "readAllTags failed: " + path, e);
            result = createEmptyFullResult();
        } finally {
            try {
                retriever.release();
            } catch (Exception e) {
                Log.w(TAG, "getAllTags release failed: " + path, e);
            }
        }
        return result;
    }

    private WritableMap createEmptyFullResult() {
        WritableMap map = createEmptyResult();
        map.putNull("name");
        map.putNull("singer");
        map.putNull("albumName");
        map.putNull("bitrate");
        map.putNull("interval");
        return map;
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

    /**
     * 生成封面缩略图：把内嵌封面解码成最大边 maxSize 的 JPEG，供列表/播放页快速解码。
     * 任何失败都 resolve 空字符串，不抛异常。
     */
    @ReactMethod
    public void makeThumb(String srcPath, int maxSize, String outPath, Promise promise) {
        new Thread(() -> {
            android.graphics.Bitmap bitmap = null;
            java.io.FileOutputStream fos = null;
            try {
                android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                android.graphics.BitmapFactory.decodeFile(srcPath, bounds);
                int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                int sample = 1;
                if (maxDim > 0) {
                    while (maxDim / (sample * 2) >= maxSize) sample *= 2;
                }
                android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
                opts.inSampleSize = sample;
                opts.inPreferredConfig = android.graphics.Bitmap.Config.RGB_565;
                bitmap = android.graphics.BitmapFactory.decodeFile(srcPath, opts);
                if (bitmap == null) {
                    promise.resolve("");
                    return;
                }
                int w = bitmap.getWidth();
                int h = bitmap.getHeight();
                int big = Math.max(w, h);
                if (big > maxSize) {
                    float scale = maxSize / (float) big;
                    android.graphics.Bitmap scaled = android.graphics.Bitmap.createScaledBitmap(
                            bitmap,
                            Math.max(1, Math.round(w * scale)),
                            Math.max(1, Math.round(h * scale)),
                            true);
                    if (scaled != bitmap) {
                        bitmap.recycle();
                        bitmap = scaled;
                    }
                }
                fos = new java.io.FileOutputStream(outPath);
                bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 85, fos);
                fos.flush();
                promise.resolve(outPath);
            } catch (Throwable e) {
                promise.resolve("");
            } finally {
                if (fos != null) {
                    try { fos.close(); } catch (Throwable ignored) {}
                }
                if (bitmap != null) bitmap.recycle();
            }
        }).start();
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
