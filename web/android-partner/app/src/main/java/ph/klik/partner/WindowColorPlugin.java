package ph.klik.partner;

import android.graphics.Color;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Paints the window behind the app in the theme's colour. On phones whose WebView is older than 140, Android pads
 * the app below the status bar and above the navigation bar, and that padding shows this colour (white by default),
 * so a dark theme would otherwise get white bars.
 */
@CapacitorPlugin(name = "WindowColor")
public class WindowColorPlugin extends Plugin {

    @PluginMethod
    public void set(PluginCall call) {
        String color = call.getString("color", "#FFFFFF");
        int c;
        try { c = Color.parseColor(color); } catch (IllegalArgumentException e) { call.reject("bad_color"); return; }
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().getDecorView().setBackgroundColor(c);
            call.resolve();
        });
    }
}
