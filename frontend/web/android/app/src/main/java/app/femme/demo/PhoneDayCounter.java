package app.femme.demo;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Turns the phone's own events, given in the order they happened, into one number a day. Only days that are over and wholly covered are given;
 * a missing day is left out, never zero. It knows kinds of apps only, never names.
 */
final class PhoneDayCounter {

    /** A night runs from this hour to {@link #NIGHT_ENDS} and belongs to the day it ends on. */
    private static final int NIGHT_STARTS = 23;
    private static final int NIGHT_ENDS = 5;

    static final class Total {
        final String day, signal, kind;
        final long value;

        Total(LocalDate day, String signal, String kind, long value) {
            this.day = day.toString();
            this.signal = signal;
            this.kind = kind;
            this.value = value;
        }
    }

    private final List<long[]> screen = new ArrayList<>();
    private final List<Long> unlocks = new ArrayList<>(), lights = new ArrayList<>();
    private final Map<String, List<long[]>> kinds = new HashMap<>();
    private long first = Long.MAX_VALUE, lit = 0, opened = 0;
    private String front = null, frontKind = null;

    /** The time of every event, whatever it is: it tells how far back the phone remembers. */
    void seen(long time) {
        first = Math.min(first, time);
    }

    void screenOn(long time) {
        if (lit == 0) lit = time;
        lights.add(time);
    }

    void screenOff(long time) {
        if (lit > 0) screen.add(new long[] { lit, time });
        lit = 0;
        leave(time);
    }

    void unlocked(long time) {
        unlocks.add(time);
    }

    void opened(String app, String kind, long time) {
        leave(time);
        front = app;
        frontKind = kind;
        opened = time;
    }

    void closed(String app, long time) {
        if (app.equals(front)) leave(time);
    }

    private void leave(long time) {
        if (front != null) kinds.computeIfAbsent(frontKind, (key) -> new ArrayList<>()).add(new long[] { opened, time });
        front = null;
    }

    List<Total> days(LocalDate today, int most, ZoneId zone, long now) {
        List<long[]> on = new ArrayList<>(screen);
        if (lit > 0) on.add(new long[] { lit, now });
        List<Total> out = new ArrayList<>();
        for (LocalDate day = today.minusDays(most); day.isBefore(today); day = day.plusDays(1)) {
            long start = at(day, 0, zone), end = at(day.plusDays(1), 0, zone), night = at(day.minusDays(1), NIGHT_STARTS, zone);
            if (first > night) continue; // the phone no longer keeps the whole of this day
            long used = within(on, start, end);
            if (used == 0) continue; // off all day, or not kept
            out.add(new Total(day, "SCREEN_MINUTES", null, minutes(used)));
            out.add(new Total(day, "NIGHT_MINUTES", null, minutes(within(on, night, at(day, NIGHT_ENDS, zone)))));
            // a phone without a lock never says it was unlocked, so its screen coming on is counted instead
            long picked = (unlocks.isEmpty() ? lights : unlocks).stream().filter((time) -> time >= start && time < end).count();
            out.add(new Total(day, "PICKUPS", null, Math.min(picked, 2000)));
            for (Map.Entry<String, List<long[]>> kind : kinds.entrySet()) {
                long spent = within(kind.getValue(), start, end);
                if (spent > 0) out.add(new Total(day, "APP_CATEGORY_MINUTES", kind.getKey(), minutes(spent)));
            }
        }
        return out;
    }

    private static long at(LocalDate day, int hour, ZoneId zone) {
        return day.atTime(hour, 0).atZone(zone).toInstant().toEpochMilli();
    }

    private static long minutes(long millis) {
        return Math.min(Math.round(millis / 60000.0), 1440);
    }

    private static long within(List<long[]> spans, long from, long to) {
        long total = 0;
        for (long[] span : spans) total += Math.max(0, Math.min(span[1], to) - Math.max(span[0], from));
        return total;
    }
}
