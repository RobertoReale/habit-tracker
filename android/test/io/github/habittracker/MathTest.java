package io.github.habittracker;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Run by scripts/build-apk.js. */
final class MathTest {
    private static final ZoneId ROME = ZoneId.of("Europe/Rome");
    private static final ZoneOffset PLUS1 = ZoneOffset.ofHours(1);
    private static int count;

    public static void main(String[] args) {
        usage();
        nights();
        versions();
        questions();
        days();
        System.out.println(count + " checks passed");
    }

    private static void versions() {
        check("release", "1.5.0", Version.inAddress("https://example.com/releases/tag/v1.5.0"));
        check("no release", "", Version.inAddress("https://example.com/releases"));
        check("no address", "", Version.inAddress(null));
        check("newer", true, Version.isNewer("1.10.0", "1.9.3"));
        check("same", false, Version.isNewer("1.5.0", "1.5.0"));
        check("older", false, Version.isNewer("1.4.9", "1.5"));
        check("nothing found", false, Version.isNewer("", "1.5.0"));
    }

    private static void days() {
        LocalDate the28 = LocalDate.parse("2026-12-28");
        check("in the evening", the28, Days.of(LocalDateTime.parse("2026-12-28T23:50:00"), 3));
        check("after midnight", the28, Days.of(LocalDateTime.parse("2026-12-29T02:59:59"), 3));
        check("the day is over", the28.plusDays(1), Days.of(LocalDateTime.parse("2026-12-29T03:00:00"), 3));
        check("ends at midnight", the28.plusDays(1), Days.of(LocalDateTime.parse("2026-12-29T00:00:00"), 0));
        check("next, in the evening", LocalDateTime.parse("2026-12-29T03:00:00"), Days.next(LocalDateTime.parse("2026-12-28T23:50:00"), 3));
        check("next, after midnight", LocalDateTime.parse("2026-12-29T03:00:00"), Days.next(LocalDateTime.parse("2026-12-29T00:20:00"), 3));
        check("not an hour", 3, Days.hour(25));

        LocalTime late = LocalTime.of(23, 58);
        check("reminder on time", the28, Days.rang(LocalDateTime.parse("2026-12-28T23:58:01"), late));
        check("a moment early", the28, Days.rang(LocalDateTime.parse("2026-12-28T23:57:30"), late));
        check("delivered after midnight", the28, Days.rang(LocalDateTime.parse("2026-12-29T00:03:00"), late));
        check("it asks of that day", the28, Days.asked(the28, late, 3));
        check("a reminder at half past midnight asks of the day before", the28, Days.asked(the28.plusDays(1), LocalTime.of(0, 30), 3));
        LocalTime ten = LocalTime.of(10, 0);
        LocalTime evening = LocalTime.of(21, 30);
        LocalDateTime noon = LocalDateTime.parse("2026-12-28T12:00:00");
        check("the phone was off at ten", true, Days.missedYesterday(noon, ten, "2026-12-27", evening));
        check("already asked today", false, Days.missedYesterday(noon, ten, "2026-12-28", evening));
        check("never asked: nothing was missed", false, Days.missedYesterday(noon, ten, "", evening));
        check("not yet time", false, Days.missedYesterday(noon.withHour(9), ten, "2026-12-27", evening));
        check("in the evening it is the turn of today", false, Days.missedYesterday(noon.withHour(22), ten, "2026-12-27", evening));
        check("unless today has no reminder", true, Days.missedYesterday(noon.withHour(22), ten, "2026-12-27", null));
        check("or had it before", true, Days.missedYesterday(noon, ten, "2026-12-27", LocalTime.of(8, 0)));
        check("unless the day ends at midnight", the28.plusDays(1), Days.asked(the28.plusDays(1), LocalTime.of(0, 30), 0));
    }

    private static void questions() {
        List<String> all = List.of("mood", "a", "b", "c");
        check("first", 0, NextQuestion.after(all, Set.of(), ""));
        check("already answered", 2, NextQuestion.after(all, Set.of("mood", "a"), ""));
        check("the next one", 2, NextQuestion.after(all, Set.of("mood", "a"), "a"));
        check("what was skipped does not come back", 3, NextQuestion.after(all, Set.of("mood"), "b"));
        check("the end", -1, NextQuestion.after(all, Set.of(), "c"));
        check("all answered", -1, NextQuestion.after(all, Set.of("mood", "a", "b", "c"), ""));
        check("the last one was deleted", 1, NextQuestion.after(all, Set.of("mood"), "gone"));
    }

    private static void check(String what, Object expected, Object actual) {
        if (!expected.equals(actual)) throw new AssertionError(what + ": expected " + expected + ", got " + actual);
        count++;
    }

    private static long at(String time) {
        return LocalDateTime.parse(time).atZone(ROME).toInstant().toEpochMilli();
    }

    private static UsageMath.Event event(String time, int type, String app, String screen) {
        return new UsageMath.Event(at(time), type, app, screen);
    }

    /** Minutes per day, with an event of another app the day before so that the 10th is complete. */
    private static String minutes(String now, UsageMath.Event... events) {
        List<UsageMath.Event> all = new ArrayList<>();
        all.add(event("2026-12-09T12:00", UsageMath.RESUMED, "other", "x"));
        all.addAll(List.of(events));
        StringBuilder out = new StringBuilder();
        for (Map.Entry<LocalDate, Long> e : UsageMath.perDay(all, Set.of("a", "b"), at(now), ROME).entrySet()) {
            out.append(e.getKey().getDayOfMonth()).append('=').append(e.getValue() / 60000).append(' ');
        }
        return out.toString().trim();
    }

    private static void usage() {
        int on = UsageMath.RESUMED;
        int off = UsageMath.PAUSED;
        check("simple", "10=30", minutes("2026-12-10T20:00",
            event("2026-12-10T10:00", on, "a", "1"), event("2026-12-10T10:30", off, "a", "1")));
        check("no use is a real zero", "10=0 11=0", minutes("2026-12-11T20:00"));
        check("across midnight", "10=10 11=20", minutes("2026-12-11T20:00",
            event("2026-12-10T23:50", on, "a", "1"), event("2026-12-11T00:20", off, "a", "1")));
        check("still open", "10=15", minutes("2026-12-10T10:15", event("2026-12-10T10:00", on, "a", "1")));
        check("from one screen to another of the same app", "10=30", minutes("2026-12-10T20:00",
            event("2026-12-10T10:00", on, "a", "1"), event("2026-12-10T10:10", off, "a", "1"),
            event("2026-12-10T10:10", on, "a", "2"), event("2026-12-10T10:11", UsageMath.STOPPED, "a", "1"),
            event("2026-12-10T10:30", off, "a", "2")));
        check("one screen over another of the same kind, and back", "10=31", minutes("2026-12-10T20:00",
            event("2026-12-10T10:00", on, "a", "1"), event("2026-12-10T10:01", off, "a", "1"),
            event("2026-12-10T10:01", on, "a", "1"), event("2026-12-10T10:02", UsageMath.STOPPED, "a", "1"),
            event("2026-12-10T10:20", off, "a", "1"), event("2026-12-10T10:20", on, "a", "1"),
            event("2026-12-10T10:21", UsageMath.STOPPED, "a", "1"), event("2026-12-10T10:31", off, "a", "1")));
        check("closed without a pause", "10=5", minutes("2026-12-10T20:00",
            event("2026-12-10T10:00", on, "a", "1"), event("2026-12-10T10:05", UsageMath.STOPPED, "a", "1")));
        check("opened again, then closed without a pause", "10=15", minutes("2026-12-10T20:00",
            event("2026-12-10T10:00", on, "a", "1"), event("2026-12-10T10:10", off, "a", "1"), event("2026-12-10T10:11", UsageMath.STOPPED, "a", "1"),
            event("2026-12-10T10:20", on, "a", "1"), event("2026-12-10T10:25", UsageMath.STOPPED, "a", "1")));
        check("two chosen apps side by side count once", "10=40", minutes("2026-12-10T20:00",
            event("2026-12-10T10:00", on, "a", "1"), event("2026-12-10T10:10", on, "b", "1"),
            event("2026-12-10T10:30", off, "a", "1"), event("2026-12-10T10:40", off, "b", "1")));
        check("a missing pause ends when the screen goes off", "10=5", minutes("2026-12-10T20:00",
            event("2026-12-10T10:00", on, "a", "1"), event("2026-12-10T10:05", UsageMath.SCREEN_OFF, "android", "")));
        check("the phone turned off", "10=5", minutes("2026-12-10T20:00",
            event("2026-12-10T10:00", on, "a", "1"), event("2026-12-10T10:05", UsageMath.SHUTDOWN, "android", "")));
        check("other apps do not count", "10=0", minutes("2026-12-10T20:00",
            event("2026-12-10T10:00", on, "c", "1"), event("2026-12-10T10:30", off, "c", "1")));
        check("a day already partly forgotten is left out", "{}", UsageMath.perDay(
            List.of(event("2026-12-10T10:00", on, "a", "1"), event("2026-12-10T10:30", off, "a", "1")),
            Set.of("a"), at("2026-12-10T20:00"), ROME).toString());
        check("nothing known", "{}", UsageMath.perDay(List.of(), Set.of("a"), at("2026-12-10T20:00"), ROME).toString());

        // Clocks go forward on 29 March 2026: the night has one hour less.
        List<UsageMath.Event> spring = List.of(event("2026-03-28T10:00", on, "c", "1"),
            event("2026-03-29T00:00", on, "a", "1"), event("2026-03-29T04:00", off, "a", "1"));
        check("clock change", 180L, UsageMath.perDay(spring, Set.of("a"), at("2026-03-29T20:00"), ROME)
            .get(LocalDate.parse("2026-03-29")) / 60000);
    }

    private static NightMath.Session slept(String from, String to, double hours, String source) {
        return new NightMath.Session(LocalDateTime.parse(from).toInstant(PLUS1).toEpochMilli(),
            LocalDateTime.parse(to).toInstant(PLUS1).toEpochMilli(), Math.round(hours * 3_600_000), PLUS1, source);
    }

    private static void nights() {
        check("on the day of waking up", "{2026-12-10=7.5}",
            NightMath.perDay(List.of(slept("2026-12-09T23:00", "2026-12-10T07:00", 7.5, "w"))).toString());
        check("a nap does not count", "{2026-12-10=7.0}", NightMath.perDay(List.of(
            slept("2026-12-10T00:00", "2026-12-10T07:30", 7, "w"),
            slept("2026-12-10T15:00", "2026-12-10T16:00", 1, "w"))).toString());
        check("a nap alone is not a night", "{}",
            NightMath.perDay(List.of(slept("2026-12-10T15:00", "2026-12-10T16:30", 1.5, "w"))).toString());
        check("a very short night is one", "{2026-12-10=2.0}",
            NightMath.perDay(List.of(slept("2026-12-10T04:00", "2026-12-10T06:00", 2, "w"))).toString());
        check("an interrupted night", "{2026-12-10=7.0}", NightMath.perDay(List.of(
            slept("2026-12-10T00:00", "2026-12-10T03:00", 3, "w"),
            slept("2026-12-10T04:00", "2026-12-10T08:00", 4, "w"))).toString());
        check("interrupted around midnight", "{2026-12-10=7.75}", NightMath.perDay(List.of(
            slept("2026-12-10T00:30", "2026-12-10T07:00", 6.5, "w"),
            slept("2026-12-09T22:30", "2026-12-09T23:45", 1.25, "w"))).toString());
        check("a long nap after a night in pieces", "{2026-12-10=5.0}", NightMath.perDay(List.of(
            slept("2026-12-10T00:00", "2026-12-10T02:30", 2.5, "w"),
            slept("2026-12-10T03:00", "2026-12-10T05:30", 2.5, "w"),
            slept("2026-12-10T14:00", "2026-12-10T16:45", 2.75, "w"))).toString());
        check("two apps with the same night", "{2026-12-10=7.0}", NightMath.perDay(List.of(
            slept("2026-12-09T23:00", "2026-12-10T06:30", 7, "w"),
            slept("2026-12-09T23:05", "2026-12-10T06:30", 6.8, "p"))).toString());
        check("the same night twice", "{2026-12-10=7.0}", NightMath.perDay(List.of(
            slept("2026-12-09T23:00", "2026-12-10T06:30", 7, "w"),
            slept("2026-12-09T23:00", "2026-12-10T06:30", 7, "w"))).toString());
    }
}
