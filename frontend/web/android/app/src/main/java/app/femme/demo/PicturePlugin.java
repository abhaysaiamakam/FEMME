package app.femme.demo;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** A picture she chose to show: to her photos, or to the phone's own share choices. */
@CapacitorPlugin(name = "Picture")
public class PicturePlugin extends Plugin {

    private static String nameOf(PluginCall call) {
        return call.getString("name", "femme.png").replaceAll("[^A-Za-z0-9.-]", "_");
    }

    @PluginMethod
    public void share(PluginCall call) {
        try {
            File file = new File(getContext().getCacheDir(), nameOf(call));
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            }
            Uri shared = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, shared).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(null, shared));
            getActivity().startActivity(Intent.createChooser(send, null));
            call.resolve();
        } catch (Exception error) {
            call.reject("The picture could not be shared");
        }
    }

    @PluginMethod
    public void save(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            share(call); // older phones would need a permission for all her photos
            return;
        }
        ContentResolver photos = getContext().getContentResolver();
        Uri at = null;
        try {
            ContentValues about = new ContentValues();
            about.put(MediaStore.Images.Media.DISPLAY_NAME, nameOf(call));
            about.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            about.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/FEMME");
            at = photos.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, about);
            try (OutputStream out = photos.openOutputStream(at)) {
                out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            }
            call.resolve();
        } catch (Exception error) {
            if (at != null) photos.delete(at, null, null);
            call.reject("The picture could not be saved");
        }
    }
}
