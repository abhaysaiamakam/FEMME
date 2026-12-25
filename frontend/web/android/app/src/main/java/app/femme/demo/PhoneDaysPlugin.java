package app.femme.demo;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.Map;

/**
 * Turns what the phone already keeps about its own use into one number a day. App names are looked up only to find their kind and are never
 * passed on; nothing is stored or logged here. Only days that are over and wholly covered are given: a missing day is left out, never zero.
 */
@CapacitorPlugin(name = "PhoneDays")
public class PhoneDaysPlugin extends Plugin {

    private static final int MOST_DAYS = 14;

    private boolean allowed() {
        AppOpsManager ops = (AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
        return ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), getContext().getPackageName()) == AppOpsManager.MODE_ALLOWED;
    }

    /** Whether this phone can tell, and whether she has allowed it in the phone's own settings. */
    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(new JSObject().put("supported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P).put("allowed", allowed()));
    }

    /** Opens the phone's own page for this; only she can switch it on there. */
    @PluginMethod
    public void ask(PluginCall call) {
        Intent page = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
        try {
            getActivity().startActivity(new Intent(page).setData(Uri.fromParts("package", getContext().getPackageName(), null)));
        } catch (Exception first) {
            try {
                getActivity().startActivity(page);
            } catch (Exception second) {
                call.reject("This phone has no page for it");
                return;
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void read(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P || !allowed()) {
            call.reject("Not allowed");
            return;
        }
        try {
            call.resolve(new JSObject().put("days", days()));
        } catch (Exception error) {
            // no detail: what is on her phone is never logged
            call.reject("The phone could not be read");
        }
    }

    private JSArray days() {
        ZoneId zone = ZoneId.systemDefault();
        LocalDate today = LocalDate.now(zone);
        long now = System.currentTimeMillis(), from = today.minusDays(MOST_DAYS + 1L).atStartOfDay(zone).toInstant().toEpochMilli();
        UsageEvents events = ((UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE)).queryEvents(from, now);
        PhoneDayCounter counter = new PhoneDayCounter();
        Map<String, String> known = new HashMap<>();
        UsageEvents.Event event = new UsageEvents.Event();
        while (events != null && events.getNextEvent(event)) {
            long time = event.getTimeStamp();
            counter.seen(time);
            switch (event.getEventType()) {
                case UsageEvents.Event.SCREEN_INTERACTIVE:
                    counter.screenOn(time);
                    break;
                case UsageEvents.Event.SCREEN_NON_INTERACTIVE:
                case UsageEvents.Event.DEVICE_SHUTDOWN:
                    counter.screenOff(time);
                    break;
                case UsageEvents.Event.KEYGUARD_HIDDEN:
                    counter.unlocked(time);
                    break;
                case UsageEvents.Event.ACTIVITY_RESUMED:
                    counter.opened(event.getPackageName(), kindOf(event.getPackageName(), known), time);
                    break;
                case UsageEvents.Event.ACTIVITY_PAUSED:
                    counter.closed(event.getPackageName(), time);
                    break;
                default:
                    break;
            }
        }
        JSArray out = new JSArray();
        for (PhoneDayCounter.Total total : counter.days(today, MOST_DAYS, zone, now)) {
            JSObject row = new JSObject().put("day", total.day).put("signal", total.signal).put("value", total.value);
            if (total.kind != null) row.put("category", total.kind);
            out.put(row);
        }
        return out;
    }

    /** The kind an app says it is. One that does not say is "other"; nothing is guessed from its name. */
    private String kindOf(String name, Map<String, String> known) {
        return known.computeIfAbsent(name, (key) -> {
            if (key.equals(getContext().getPackageName())) return "HEALTH";
            try {
                switch (getContext().getPackageManager().getApplicationInfo(key, 0).category) {
                    case ApplicationInfo.CATEGORY_SOCIAL:
                        return "SOCIAL";
                    case ApplicationInfo.CATEGORY_GAME:
                    case ApplicationInfo.CATEGORY_AUDIO:
                    case ApplicationInfo.CATEGORY_VIDEO:
                    case ApplicationInfo.CATEGORY_IMAGE:
                    case ApplicationInfo.CATEGORY_NEWS:
                        return "ENTERTAINMENT";
                    case ApplicationInfo.CATEGORY_PRODUCTIVITY:
                    case ApplicationInfo.CATEGORY_MAPS:
                        return "PRODUCTIVITY";
                    default:
                        return "OTHER";
                }
            } catch (PackageManager.NameNotFoundException gone) {
                return "OTHER";
            }
        });
    }
}
