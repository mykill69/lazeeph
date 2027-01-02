package ph.klik.partner;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(LocationIntegrityPlugin.class); // fake-GPS check (anti-spoofing)
        registerPlugin(KeepAlivePlugin.class);         // keeps updates coming while online / on a trip
        registerPlugin(WindowColorPlugin.class);       // bar colour behind the app follows light/dark
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Back goes to the previous screen in the app. On the first screen it only sends the app
        // to the background (like Home), so trips and live updates keep running.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge() == null ? null : getBridge().getWebView();
                if (web != null && web.canGoBack()) web.goBack();
                else moveTaskToBack(true);
            }
        });
    }
}
