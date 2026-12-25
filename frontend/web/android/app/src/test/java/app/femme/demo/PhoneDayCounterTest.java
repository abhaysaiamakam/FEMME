package app.femme.demo;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import org.junit.Test;

public class PhoneDayCounterTest {

    private static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 25);

    private static long at(String time) {
        return LocalDateTime.parse(time).atZone(ZONE).toInstant().toEpochMilli();
    }

    private static List<PhoneDayCounter.Total> days(PhoneDayCounter counter) {
        return counter.days(TODAY, 14, ZONE, at("2026-12-25T10:00"));
    }

    private static long value(List<PhoneDayCounter.Total> all, String day, String signal, String kind) {
        return all.stream().filter((t) -> t.day.equals(day) && t.signal.equals(signal) && (kind == null ? t.kind == null : kind.equals(t.kind))).mapToLong((t) -> t.value).sum();
    }

    @Test
    public void splitsAtMidnightAndGivesTheNightToTheMorning() {
        PhoneDayCounter c = new PhoneDayCounter();
        c.seen(at("2026-12-22T09:00"));
        c.screenOn(at("2026-12-23T22:30"));
        c.unlocked(at("2026-12-23T22:30"));
        c.opened("one", "SOCIAL", at("2026-12-23T22:30"));
        c.opened("two", "OTHER", at("2026-12-24T00:10"));
        c.screenOff(at("2026-12-24T00:40"));
        c.closed("two", at("2026-12-24T00:40"));
        List<PhoneDayCounter.Total> all = days(c);
        assertEquals(90, value(all, "2026-12-23", "SCREEN_MINUTES", null));
        assertEquals(0, value(all, "2026-12-23", "NIGHT_MINUTES", null));
        assertEquals(40, value(all, "2026-12-24", "SCREEN_MINUTES", null));
        assertEquals(100, value(all, "2026-12-24", "NIGHT_MINUTES", null));
        assertEquals(90, value(all, "2026-12-23", "APP_CATEGORY_MINUTES", "SOCIAL"));
        assertEquals(10, value(all, "2026-12-24", "APP_CATEGORY_MINUTES", "SOCIAL"));
        assertEquals(30, value(all, "2026-12-24", "APP_CATEGORY_MINUTES", "OTHER"));
        assertEquals(1, value(all, "2026-12-23", "PICKUPS", null));
        assertEquals(0, value(all, "2026-12-24", "PICKUPS", null));
    }

    @Test
    public void leavesOutDaysThatAreNotWholeOrNotOver() {
        PhoneDayCounter c = new PhoneDayCounter();
        c.seen(at("2026-12-22T23:30"));
        c.screenOn(at("2026-12-23T09:00"));
        c.screenOff(at("2026-12-23T10:00"));
        c.screenOn(at("2026-12-25T09:00"));
        // the 23rd began before the phone remembers its night, the 24th had no use, and today is not over
        assertTrue(days(c).isEmpty());
    }

    @Test
    public void countsTheScreenComingOnWhenThePhoneHasNoLock() {
        PhoneDayCounter c = new PhoneDayCounter();
        c.seen(at("2026-12-22T09:00"));
        for (int hour = 10; hour < 13; hour++) {
            c.screenOn(at("2026-12-24T" + hour + ":00"));
            c.screenOff(at("2026-12-24T" + hour + ":20"));
        }
        assertEquals(3, value(days(c), "2026-12-24", "PICKUPS", null));
        assertEquals(60, value(days(c), "2026-12-24", "SCREEN_MINUTES", null));
    }
}
