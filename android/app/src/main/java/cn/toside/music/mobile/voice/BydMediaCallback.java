package cn.toside.music.mobile.voice;

import android.os.IBinder;
import android.os.IInterface;
import android.os.Parcel;
import android.os.RemoteException;

/**
 * interface com.bydsdk.autovoice.IBydMediaCallback {
 *   void H0(String mediaApp, String result);   // transaction 1
 * }
 */
public final class BydMediaCallback implements IInterface {
  public static final String DESCRIPTOR = "com.bydsdk.autovoice.IBydMediaCallback";
  private final IBinder remote;

  public BydMediaCallback(IBinder remote) {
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

  public void reply(String mediaApp, String result) throws RemoteException {
    Parcel data = Parcel.obtain();
    Parcel reply = Parcel.obtain();
    try {
      data.writeInterfaceToken(DESCRIPTOR);
      data.writeString(mediaApp);
      data.writeString(result);
      remote.transact(1, data, reply, 0);
      reply.readException();
    } finally {
      reply.recycle();
      data.recycle();
    }
  }
}
