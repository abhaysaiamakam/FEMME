package app.femme.demo;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Fetches a newer FEMME and hands it to Android, which asks her before it installs and refuses one signed by anyone else.
 * What arrives is used only when it is whole, is FEMME, and is newer than this one.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    private static final long MOST = 100L * 1024 * 1024;
    private boolean working = false;

    @PluginMethod
    public void version(PluginCall call) {
        try {
            PackageInfo mine = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            call.resolve(new JSObject().put("code", mine.getLongVersionCode()).put("name", mine.versionName));
        } catch (PackageManager.NameNotFoundException error) {
            call.reject("Unknown version");
        }
    }

    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url", ""), sum = call.getString("sha256", "");
        int code = call.getInt("code", 0);
        if (!url.startsWith("https://") || sum.length() != 64) {
            call.reject("No update");
            return;
        }
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())));
            call.resolve(new JSObject().put("allowed", false));
            return;
        }
        synchronized (this) {
            if (working) {
                call.reject("Already on its way");
                return;
            }
            working = true;
        }
        new Thread(() -> {
            File file = new File(getContext().getCacheDir(), "FEMME-update.apk");
            try {
                fetch(url, sum, file);
                PackageInfo next = getContext().getPackageManager().getPackageArchiveInfo(file.getPath(), 0);
                PackageInfo mine = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
                if (next == null || !mine.packageName.equals(next.packageName) || next.getLongVersionCode() != code || code <= mine.getLongVersionCode()) throw new Exception();
                Uri shared = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                Intent ask = new Intent(Intent.ACTION_VIEW).setDataAndType(shared, "application/vnd.android.package-archive");
                getActivity().startActivity(ask.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                call.resolve(new JSObject().put("allowed", true));
            } catch (Exception error) {
                file.delete();
                call.reject("The update did not arrive");
            } finally {
                synchronized (this) {
                    working = false;
                }
            }
        }).start();
    }

    private void fetch(String url, String sum, File file) throws Exception {
        HttpURLConnection line = (HttpURLConnection) new URL(url).openConnection();
        line.setConnectTimeout(15000);
        line.setReadTimeout(30000);
        try {
            if (line.getResponseCode() != 200) throw new Exception();
            long all = line.getContentLengthLong(), got = 0;
            int told = -1;
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = line.getInputStream(); OutputStream out = new FileOutputStream(file)) {
                byte[] piece = new byte[65536];
                for (int n; (n = in.read(piece)) > 0; ) {
                    if ((got += n) > MOST) throw new Exception();
                    out.write(piece, 0, n);
                    digest.update(piece, 0, n);
                    int percent = all > 0 ? (int) Math.min(100, (got * 100) / all) : 0;
                    if (percent != told) notifyListeners("progress", new JSObject().put("percent", told = percent));
                }
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format("%02x", b));
            if (!hex.toString().equals(sum)) throw new Exception();
        } finally {
            line.disconnect();
        }
    }
}
