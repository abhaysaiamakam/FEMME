package app.femme.demo;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;

/** Draws one page of a PDF she opened. The copy it draws from lives in the app's private cache and is removed before this returns. */
@CapacitorPlugin(name = "PdfPages")
public class PdfPagesPlugin extends Plugin {

    @PluginMethod
    public void draw(PluginCall call) {
        String data = call.getString("data");
        int number = call.getInt("page", 1), width = Math.min(Math.max(call.getInt("width", 1400), 200), 2000);
        if (data == null) {
            call.reject("No file");
            return;
        }
        File copy = null;
        try {
            copy = File.createTempFile("page", ".pdf", getContext().getCacheDir());
            try (FileOutputStream out = new FileOutputStream(copy)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            }
            try (
                ParcelFileDescriptor file = ParcelFileDescriptor.open(copy, ParcelFileDescriptor.MODE_READ_ONLY);
                PdfRenderer renderer = new PdfRenderer(file)
            ) {
                int count = renderer.getPageCount();
                if (number < 1 || number > count) {
                    call.reject("No such page");
                    return;
                }
                try (PdfRenderer.Page page = renderer.openPage(number - 1)) {
                    int height = Math.min(Math.round((width * (float) page.getHeight()) / page.getWidth()), 4000);
                    Bitmap picture = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                    picture.eraseColor(Color.WHITE);
                    page.render(picture, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    ByteArrayOutputStream image = new ByteArrayOutputStream();
                    picture.compress(Bitmap.CompressFormat.PNG, 100, image);
                    picture.recycle();
                    call.resolve(new JSObject().put("pages", count).put("image", Base64.encodeToString(image.toByteArray(), Base64.NO_WRAP)));
                }
            }
        } catch (Exception | OutOfMemoryError error) {
            // no detail: a file's name or content is never logged
            call.reject("This file could not be shown");
        } finally {
            if (copy != null) copy.delete();
        }
    }
}
