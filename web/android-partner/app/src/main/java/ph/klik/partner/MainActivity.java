package ph.klik.partner;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(LocationIntegrityPlugin.class); // fake-GPS check (anti-spoofing)
        registerPlugin(KeepAlivePlugin.class);         // keeps updates coming while online / on a trip
        registerPlugin(WindowColorPlugin.class);       // bar colour behind the app follows light/dark
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
