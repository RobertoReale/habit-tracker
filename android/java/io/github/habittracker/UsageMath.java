package io.github.habittracker;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/** Time spent in the chosen apps, per local day. No Android classes, so it can be tested on a PC. */
final class UsageMath {
    // Same values as UsageEvents.Event.
    static final int RESUMED = 1;
    static final int PAUSED = 2;
    static final int SCREEN_OFF = 16;
    static final int STOPPED = 23;
    static final int SHUTDOWN = 26;
    static final int STARTUP = 27;

    static final class Event {
        final long time;
        final int type;
        final String app;
        final String screen;

        Event(long time, int type, String app, String screen) {
            this.time = time;
            this.type = type;
            this.app = app;
            this.screen = screen;
        }
    }

    private UsageMath() {}

    /**
     * Two chosen apps side by side count once. Days that began before the first event are left out:
     * the system has already dropped part of them, and a partial total would look like a real one.
     *
     * @param events every event known to the system, of any app, oldest first
     * @return day → milliseconds, 0 included
     */
    static Map<LocalDate, Long> perDay(List<Event> events, Set<String> apps, long now, ZoneId zone) {
        Map<LocalDate, Long> out = new TreeMap<>();
        if (events.isEmpty() || apps.isEmpty()) return out;

        LocalDate today = dayOf(now, zone);
        LocalDate first = dayOf(events.get(0).time, zone).plusDays(1);
        for (LocalDate d = first; !d.isAfter(today); d = d.plusDays(1)) out.put(d, 0L);

        Set<String> open = new HashSet<>();
        Map<String, Integer> paused = new HashMap<>(); // how many screens still have to say that they stopped
        long since = 0;
        for (Event e : events) {
            boolean wasOpen = !open.isEmpty();
            if (e.type == SCREEN_OFF || e.type == SHUTDOWN || e.type == STARTUP) {
                open.clear();
                paused.clear();
            } else if (apps.contains(e.app)) {
                String key = e.app + '/' + e.screen;
                if (e.type == RESUMED) {
                    open.add(key);
                } else if (e.type == PAUSED) {
                    open.remove(key);
                    paused.merge(key, 1, Integer::sum);
                } else if (e.type == STOPPED && paused.getOrDefault(key, 0) > 0) {
                    // It may be about an older screen of the same kind, under the one now open.
                    paused.merge(key, -1, Integer::sum);
                } else if (e.type == STOPPED) {
                    open.remove(key);
                }
            }
            if (!wasOpen && !open.isEmpty()) since = e.time;
            else if (wasOpen && open.isEmpty()) add(out, since, e.time, zone);
        }
        if (!open.isEmpty()) add(out, since, now, zone);
        return out;
    }

    private static void add(Map<LocalDate, Long> out, long from, long to, ZoneId zone) {
        while (from < to) {
            LocalDate day = dayOf(from, zone);
            long next = Math.min(to, day.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli());
            Long before = out.get(day);
            if (before != null) out.put(day, before + next - from);
            from = next;
        }
    }

    private static LocalDate dayOf(long time, ZoneId zone) {
        return Instant.ofEpochMilli(time).atZone(zone).toLocalDate();
    }
}
