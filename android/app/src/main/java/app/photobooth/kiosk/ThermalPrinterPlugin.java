package app.photobooth.kiosk;

import android.Manifest;
import android.app.PendingIntent;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Carries bytes to a receipt printer and back, over USB, Bluetooth or the network.
 * It knows nothing about pictures: src/shared/escpos.ts builds the print data.
 */
@CapacitorPlugin(
    name = "ThermalPrinter",
    permissions = {
        @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "localNetwork", strings = { ThermalPrinterPlugin.LOCAL_NETWORK })
    }
)
public class ThermalPrinterPlugin extends Plugin {

    static final String LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK";
    private static final UUID SERIAL_PORT = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final String USB_ANSWER = "app.photobooth.kiosk.USB_PERMISSION";
    private static final int CHUNK = 4096;
    /** A chunk can wait this long while the printer works through its buffer. */
    private static final int WRITE_MS = 15_000;

    /** One thread, because a printer serves one connection at a time. */
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }

    // ---- Calls from the app ------------------------------------------------

    @PluginMethod
    public void list(PluginCall call) {
        withPermission(call);
    }

    @PluginMethod
    public void write(PluginCall call) {
        withPermission(call);
    }

    private void withPermission(PluginCall call) {
        String type = call.getString("type", "");
        String alias = null;
        if ("bluetooth".equals(type) && Build.VERSION.SDK_INT >= 31) alias = "bluetooth";
        if ("network".equals(type) && Build.VERSION.SDK_INT >= 37) alias = "localNetwork";
        if (alias != null && getPermissionState(alias) != PermissionState.GRANTED) requestPermissionForAlias(alias, call, "permissionAnswered");
        else run(call);
    }

    @PermissionCallback
    private void permissionAnswered(PluginCall call) {
        boolean bluetooth = "bluetooth".equals(call.getString("type"));
        if (getPermissionState(bluetooth ? "bluetooth" : "localNetwork") == PermissionState.GRANTED) run(call);
        else call.reject((bluetooth ? "Bluetooth" : "Local network") + " access was refused. Allow it in Android Settings > Apps > Photobooth > Permissions.");
    }

    private void run(PluginCall call) {
        worker.execute(() -> {
            try {
                if ("list".equals(call.getMethodName())) call.resolve(find(call.getString("type", "")));
                else {
                    byte[] data = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
                    byte[] reply = send(call.getString("type", ""), call.getString("address", ""), data, call.getInt("replyMs", 0));
                    call.resolve(new JSObject().put("reply", Base64.encodeToString(reply, Base64.NO_WRAP)));
                }
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage(), e);
            }
        });
    }

    private byte[] send(String type, String address, byte[] data, int replyMs) throws Exception {
        if (address.isEmpty()) throw new IOException("No printer is chosen. Open the staff panel and pick one.");
        switch (type) {
            case "usb": return usb(address, data, replyMs);
            case "bluetooth": return bluetooth(address, data, replyMs);
            case "network": return network(address, data, replyMs);
            default: throw new IOException("Unknown connection type: " + type);
        }
    }

    private JSObject find(String type) throws IOException {
        JSArray out = new JSArray();
        if ("usb".equals(type)) {
            for (UsbDevice d : usbManager().getDeviceList().values()) {
                if (printerInterface(d) == null) continue;
                String name = d.getProductName() == null ? "USB printer" : d.getProductName();
                out.put(new JSObject().put("address", usbAddress(d)).put("name", name + " (" + usbAddress(d) + ")"));
            }
        } else {
            for (BluetoothDevice d : bluetoothAdapter().getBondedDevices())
                out.put(new JSObject().put("address", d.getAddress()).put("name", d.getName() == null ? d.getAddress() : d.getName()));
        }
        return new JSObject().put("devices", out);
    }

    // ---- USB ---------------------------------------------------------------

    private UsbManager usbManager() {
        return (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
    }

    private static String usbAddress(UsbDevice d) {
        return String.format("%04x:%04x", d.getVendorId(), d.getProductId());
    }

    private static UsbEndpoint endpoint(UsbInterface i, int direction) {
        for (int n = 0; n < i.getEndpointCount(); n++) {
            UsbEndpoint e = i.getEndpoint(n);
            if (e.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK && e.getDirection() == direction) return e;
        }
        return null;
    }

    /** The printer-class interface, or a vendor-specific one with a bulk output, which some cheap printers use. */
    private static UsbInterface printerInterface(UsbDevice d) {
        UsbInterface other = null;
        for (int n = 0; n < d.getInterfaceCount(); n++) {
            UsbInterface i = d.getInterface(n);
            if (endpoint(i, UsbConstants.USB_DIR_OUT) == null) continue;
            if (i.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) return i;
            if (i.getInterfaceClass() == UsbConstants.USB_CLASS_VENDOR_SPEC) other = i;
        }
        return other;
    }

    private void askForUsb(UsbDevice d) throws Exception {
        UsbManager m = usbManager();
        if (m.hasPermission(d)) return;
        CountDownLatch answered = new CountDownLatch(1);
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                answered.countDown();
            }
        };
        ContextCompat.registerReceiver(getContext(), receiver, new IntentFilter(USB_ANSWER), ContextCompat.RECEIVER_NOT_EXPORTED);
        try {
            int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
            Intent intent = new Intent(USB_ANSWER).setPackage(getContext().getPackageName());
            m.requestPermission(d, PendingIntent.getBroadcast(getContext(), 0, intent, flags));
            answered.await(30, TimeUnit.SECONDS);
        } finally {
            getContext().unregisterReceiver(receiver);
        }
        if (!m.hasPermission(d)) throw new IOException("Android has not allowed the app to use the USB printer. Unlock the tablet, unplug the printer, plug it in again and tap OK.");
    }

    private byte[] usb(String address, byte[] data, int replyMs) throws Exception {
        UsbDevice device = null;
        for (UsbDevice d : usbManager().getDeviceList().values()) if (usbAddress(d).equals(address)) device = d;
        if (device == null) throw new IOException("The USB printer is not connected. Check its power and cable.");
        askForUsb(device);
        UsbInterface face = printerInterface(device);
        if (face == null) throw new IOException("This USB device does not look like a printer.");
        UsbDeviceConnection c = usbManager().openDevice(device);
        if (c == null) throw new IOException("The USB printer could not be opened. Unplug it and plug it in again.");
        try {
            if (!c.claimInterface(face, true)) throw new IOException("Another app is using the USB printer.");
            UsbEndpoint out = endpoint(face, UsbConstants.USB_DIR_OUT);
            for (int at = 0; at < data.length; ) {
                int n = c.bulkTransfer(out, data, at, Math.min(CHUNK, data.length - at), WRITE_MS);
                if (n <= 0) throw new IOException("The printer stopped accepting data. Check the paper, the cover and the cable.");
                at += n;
            }
            UsbEndpoint in = endpoint(face, UsbConstants.USB_DIR_IN);
            ByteArrayOutputStream reply = new ByteArrayOutputStream();
            if (replyMs > 0 && in != null) {
                byte[] buf = new byte[Math.max(64, in.getMaxPacketSize())];
                long end = System.currentTimeMillis() + replyMs;
                while (System.currentTimeMillis() < end && reply.size() < 2) {
                    int n = c.bulkTransfer(in, buf, buf.length, 100);
                    if (n > 0) reply.write(buf, 0, n);
                }
            }
            c.releaseInterface(face);
            return reply.toByteArray();
        } finally {
            c.close();
        }
    }

    // ---- Bluetooth ---------------------------------------------------------

    private BluetoothAdapter bluetoothAdapter() throws IOException {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter a = m == null ? null : m.getAdapter();
        if (a == null) throw new IOException("This tablet has no Bluetooth.");
        if (!a.isEnabled()) throw new IOException("Bluetooth is off. Switch it on in Android Settings.");
        return a;
    }

    private byte[] bluetooth(String address, byte[] data, int replyMs) throws Exception {
        BluetoothDevice d = bluetoothAdapter().getRemoteDevice(address);
        try (BluetoothSocket s = d.createRfcommSocketToServiceRecord(SERIAL_PORT)) {
            try {
                s.connect();
            } catch (IOException e) {
                throw new IOException("The Bluetooth printer did not answer. Check that it is on, close by and not connected to another device.", e);
            }
            OutputStream out = s.getOutputStream();
            for (int at = 0; at < data.length; at += CHUNK) out.write(data, at, Math.min(CHUNK, data.length - at));
            out.flush();
            ByteArrayOutputStream reply = new ByteArrayOutputStream();
            InputStream in = s.getInputStream();
            long end = System.currentTimeMillis() + replyMs;
            while (System.currentTimeMillis() < end && reply.size() < 2) {
                if (in.available() > 0) reply.write(in.read());
                else Thread.sleep(20);
            }
            // Closing drops whatever Android has not sent yet.
            if (replyMs == 0) Thread.sleep(1500);
            return reply.toByteArray();
        }
    }

    // ---- Network -----------------------------------------------------------

    private byte[] network(String address, byte[] data, int replyMs) throws Exception {
        String[] parts = address.split(":");
        int port = 9100;
        try {
            if (parts.length > 1) port = Integer.parseInt(parts[1]);
        } catch (NumberFormatException e) {
            throw new IOException("The printer address is not valid: " + address);
        }
        try (Socket s = new Socket()) {
            try {
                s.connect(new InetSocketAddress(parts[0], port), 4000);
            } catch (IOException e) {
                throw new IOException("No printer answered at " + address + ". Check that it is on and on the same network as the tablet.", e);
            }
            OutputStream out = s.getOutputStream();
            out.write(data);
            out.flush();
            byte[] buf = new byte[16];
            int got = 0;
            if (replyMs > 0) {
                s.setSoTimeout(replyMs);
                try {
                    int n;
                    while (got < 2 && (n = s.getInputStream().read(buf, got, buf.length - got)) > 0) got += n;
                } catch (SocketTimeoutException e) {
                    // Many printers never answer.
                }
            } else {
                s.shutdownOutput();
            }
            return Arrays.copyOf(buf, got);
        }
    }
}
