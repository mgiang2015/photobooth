package app.photobooth.kiosk;

import android.Manifest;
import android.app.ActivityManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.StatFs;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Locks the tablet to this app, and reports the tablet's condition. */
@CapacitorPlugin(name = "Kiosk")
public class KioskPlugin extends Plugin {

    private DevicePolicyManager policy() {
        return (DevicePolicyManager) getContext().getSystemService(Context.DEVICE_POLICY_SERVICE);
    }

    private ComponentName admin() {
        return new ComponentName(getContext(), AdminReceiver.class);
    }

    private ComponentName home() {
        return new ComponentName(getContext(), getContext().getPackageName() + ".HomeAlias");
    }

    private boolean isOwner() {
        return policy().isDeviceOwnerApp(getContext().getPackageName());
    }

    @PluginMethod
    public void info(PluginCall call) {
        Context c = getContext();
        ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        Intent battery = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        int level = battery == null ? 0 : battery.getIntExtra(BatteryManager.EXTRA_LEVEL, 0);
        int scale = battery == null ? 100 : battery.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        JSObject r = new JSObject();
        r.put("device", Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE);
        r.put("kiosk", am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE);
        r.put("deviceOwner", isOwner());
        r.put("storageFreeMb", new StatFs(c.getFilesDir().getPath()).getAvailableBytes() / 1_000_000);
        r.put("battery", scale == 0 ? 0 : level * 100 / scale);
        r.put("charging", battery != null && battery.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0);
        call.resolve(r);
    }

    /** Does nothing until the app is device owner, so a tablet that is not set up yet stays usable. */
    @PluginMethod
    public void enter(PluginCall call) {
        if (!isOwner()) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                String app = getContext().getPackageName();
                DevicePolicyManager p = policy();
                p.setLockTaskPackages(admin(), new String[] { app });
                p.setPermissionGrantState(admin(), app, Manifest.permission.CAMERA, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED);
                p.setKeyguardDisabled(admin(), true);
                // Being the home app brings the booth back by itself after a restart.
                getContext().getPackageManager().setComponentEnabledSetting(home(),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
                IntentFilter f = new IntentFilter(Intent.ACTION_MAIN);
                f.addCategory(Intent.CATEGORY_HOME);
                f.addCategory(Intent.CATEGORY_DEFAULT);
                p.addPersistentPreferredActivity(admin(), f, home());
                getActivity().startLockTask();
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not lock the tablet: " + e.getMessage(), e);
            }
        });
    }

    private void unlock() {
        if (isOwner()) {
            policy().clearPackagePersistentPreferredActivities(admin(), getContext().getPackageName());
            policy().setKeyguardDisabled(admin(), false);
            getContext().getPackageManager().setComponentEnabledSetting(home(),
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
        }
        ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
        if (am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE) getActivity().stopLockTask();
    }

    /** Unlocks until the app starts again. */
    @PluginMethod
    public void exit(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                unlock();
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not unlock the tablet: " + e.getMessage(), e);
            }
        });
    }

    /** Gives up device ownership, so the app can be uninstalled without a factory reset. */
    @PluginMethod
    @SuppressWarnings("deprecation")
    public void release(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                unlock();
                if (isOwner()) policy().clearDeviceOwnerApp(getContext().getPackageName());
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not remove the lock: " + e.getMessage(), e);
            }
        });
    }
}
