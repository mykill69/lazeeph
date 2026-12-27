package ph.klik.partner;

import android.content.Context;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * Anti-spoofing, free and on the phone (the same kind of checks bank apps use). Reports:
 * - mock: Android marked a recent location as coming from a fake-GPS ("mock location") app;
 * - mismatch: the GPS says one place but the cell-tower / Wi-Fi location says another, far away (fake-GPS apps
 *   usually fake only the GPS, so the network location still shows where the phone really is);
 * - rooted: the phone is rooted (a "su" binary exists), which lets tools hide fake GPS from Android.
 * The server decides what to do with these (LocationGuard, PassengerReliability).
 */
@CapacitorPlugin(name = "LocationIntegrity")
public class LocationIntegrityPlugin extends Plugin {

    private static final long RECENT_MS = 5 * 60_000;
    private static final float MIN_MISMATCH_M = 5_000;
    private static final String[] SU_PATHS = {"/system/bin/su", "/system/xbin/su", "/sbin/su", "/system/su", "/su/bin/su",
        "/data/local/xbin/su", "/data/local/bin/su", "/system/sd/xbin/su", "/system/bin/failsafe/su", "/vendor/bin/su"};

    @PluginMethod
    public void check(PluginCall call) {
        boolean mock = false;
        boolean mismatch = false;
        try {
            LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            long now = System.currentTimeMillis();
            Location gps = null;
            Location net = null;
            for (String provider : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(provider);
                if (l == null || now - l.getTime() > RECENT_MS) continue;
                if (isMock(l)) { mock = true; continue; }
                if (LocationManager.GPS_PROVIDER.equals(provider)) gps = l;
                if (LocationManager.NETWORK_PROVIDER.equals(provider)) net = l;
            }
            if (!mock && gps != null && net != null) {
                float limit = Math.max(MIN_MISMATCH_M, 3 * net.getAccuracy());
                mismatch = gps.distanceTo(net) > limit;
            }
        } catch (SecurityException ignored) {
            // No location permission yet: nothing to check.
        }
        JSObject r = new JSObject();
        r.put("mock", mock);
        r.put("mismatch", mismatch);
        r.put("rooted", isRooted());
        call.resolve(r);
    }

    @SuppressWarnings("deprecation")
    private static boolean isMock(Location l) {
        return Build.VERSION.SDK_INT >= 31 ? l.isMock() : l.isFromMockProvider();
    }

    private static boolean isRooted() {
        for (String p : SU_PATHS) {
            if (new File(p).exists()) return true;
        }
        return false;
    }
}
