package app.femme.demo;

import android.os.Bundle;
import android.webkit.CookieManager;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(PdfPagesPlugin.class);
        registerPlugin(PhoneDaysPlugin.class);
        registerPlugin(PicturePlugin.class);
        registerPlugin(SpeakerPlugin.class);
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

    /** Android keeps a new sign-in in memory for a while. Written down at once, it outlives an update or a closed app. */
    @Override
    public void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }
}
