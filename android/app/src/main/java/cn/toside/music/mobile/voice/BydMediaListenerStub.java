package cn.toside.music.mobile.voice;

import android.os.Binder;
import android.os.IBinder;
import android.os.Parcel;
import android.os.RemoteException;
import android.util.Log;

/**
 * 我们自己的 IBydMediaListener 实现（Binder），助手通过它把指令直接回调给我们。
 *
 * interface com.bydsdk.autovoice.IBydMediaListener {
 *   void setCallback(IBydMediaCallback cb);        // transaction 1
 *   void v0(String method, String param);          // transaction 2  控制类
 *   void D4(String method, String param);          // transaction 3  操作类
 *   void F0(String method, String param);          // transaction 4  查询类
 * }
 */
public class BydMediaListenerStub extends Binder {
  public static final String DESCRIPTOR = "com.bydsdk.autovoice.IBydMediaListener";
  private static final String TAG = "VoiceAidl";
  private static final int INTERFACE_TRANSACTION = 0x5f4e5446;

  public interface Handler {
    void onCallback(IBinder callback);

    void onControl(String method, String param);

    void onOperation(String method, String param);

    void onQuery(String method, String param);
  }

  private final Handler handler;

  public BydMediaListenerStub(Handler handler) {
    this.handler = handler;
  }

  @Override
  protected boolean onTransact(int code, Parcel data, Parcel reply, int flags) throws RemoteException {
    switch (code) {
      case INTERFACE_TRANSACTION:
        if (reply != null) reply.writeString(DESCRIPTOR);
        return true;
      case 1: {
        data.enforceInterface(DESCRIPTOR);
        IBinder cb = data.readStrongBinder();
        if (reply != null) reply.writeNoException();
        try {
          handler.onCallback(cb);
        } catch (Exception e) {
          Log.w(TAG, "onCallback failed", e);
        }
        return true;
      }
      case 2:
      case 3:
      case 4: {
        data.enforceInterface(DESCRIPTOR);
        String method = data.readString();
        String param = data.readString();
        if (reply != null) reply.writeNoException();
        try {
          if (code == 2) handler.onControl(method, param);
          else if (code == 3) handler.onOperation(method, param);
          else handler.onQuery(method, param);
        } catch (Exception e) {
          Log.w(TAG, "handle " + code + " failed", e);
        }
        return true;
      }
      default:
        return super.onTransact(code, data, reply, flags);
    }
  }
}
