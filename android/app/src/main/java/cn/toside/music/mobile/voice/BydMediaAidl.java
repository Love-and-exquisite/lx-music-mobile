package cn.toside.music.mobile.voice;

import android.os.IBinder;
import android.os.IInterface;
import android.os.Parcel;
import android.os.RemoteException;

/**
 * 比亚迪语音助手（com.byd.autovoice）媒体注册 AIDL 客户端代理。
 *
 * interface com.bydsdk.autovoice.IBydMediaAIDL {
 *   void U4(String pkg, int[] mediaTypes, IBydMediaListener listener);          // transaction 1
 *   void P2(String targetPkg, String pkg, int[] mediaTypes, IBydMediaListener); // transaction 2
 *   void p3(int userId, String pkg, int[] mediaTypes, IBydMediaListener);       // transaction 3
 *   void i6(String mediaTypes);                                                 // transaction 4
 *   String F0(String key, String def);                                          // transaction 5
 * }
 */
public final class BydMediaAidl implements IInterface {
  public static final String DESCRIPTOR = "com.bydsdk.autovoice.IBydMediaAIDL";
  private final IBinder remote;

  public BydMediaAidl(IBinder remote) {
    this.remote = remote;
  }

  @Override
  public IBinder asBinder() {
    return remote;
  }

  @SuppressWarnings("unused")
  public String getInterfaceDescriptor() {
    return DESCRIPTOR;
  }

  /** 助手侧 BYDAtVoiceServManager 在绑定成功后调用的注册方法。 */
  public void register(String targetPkg, String pkg, int[] mediaTypes, IBinder listener) throws RemoteException {
    Parcel data = Parcel.obtain();
    Parcel reply = Parcel.obtain();
    try {
      data.writeInterfaceToken(DESCRIPTOR);
      data.writeString(targetPkg);
      data.writeString(pkg);
      data.writeIntArray(mediaTypes);
      data.writeStrongBinder(listener);
      remote.transact(2, data, reply, 0);
      reply.readException();
    } finally {
      reply.recycle();
      data.recycle();
    }
  }

  public String query(String key, String def) throws RemoteException {
    Parcel data = Parcel.obtain();
    Parcel reply = Parcel.obtain();
    try {
      data.writeInterfaceToken(DESCRIPTOR);
      data.writeString(key);
      data.writeString(def);
      remote.transact(5, data, reply, 0);
      reply.readException();
      return reply.readString();
    } finally {
      reply.recycle();
      data.recycle();
    }
  }
}
