package app.femme.demo;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PdfPagesPlugin.class);
        registerPlugin(PhoneDaysPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // The page knows its own screens. When it has none to go back to, the app steps aside and stays signed in.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                bridge.getWebView().evaluateJavascript("!!(window.femmeBack && window.femmeBack())", (done) -> {
                    if (!"true".equals(done)) moveTaskToBack(true);
                });
            }
        });
    }
}
