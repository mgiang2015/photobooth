package app.photobooth.kiosk;

import android.app.admin.DeviceAdminReceiver;

/** Lets the app become "device owner", which Android requires for a real kiosk lock. */
public class AdminReceiver extends DeviceAdminReceiver {}
