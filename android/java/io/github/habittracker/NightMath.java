package io.github.habittracker;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Hours slept per night, on the day of waking up. No Android classes, so it can be tested on a PC. */
final class NightMath {
    private static final long MAX_GAP = 90 * 60_000L;
    private static final long SURELY_A_NIGHT = 3 * 3_600_000L;

    static final class Session {
        final long start;
        final long end;
        final long asleep;
        final ZoneOffset offset;
        final String source;

        /** @param asleep milliseconds asleep, without the time awake in bed */
        Session(long start, long end, long asleep, ZoneOffset offset, String source) {
            this.start = start;
            this.end = end;
            this.asleep = asleep;
            this.offset = offset;
            this.source = source;
        }
    }

    private NightMath() {}

    /** Naps are left out, and when several apps report the same night only one is used. */
    static Map<LocalDate, Double> perDay(List<Session> sessions) {
        Map<LocalDate, Map<String, List<Session>>> byDay = new TreeMap<>();
        for (Session s : sessions) {
            if (s.asleep <= 0 || s.end <= s.start) continue;
            byDay.computeIfAbsent(local(s.end, s.offset).toLocalDate(), d -> new HashMap<>())
                .computeIfAbsent(s.source, k -> new ArrayList<>()).add(s);
        }
        Map<LocalDate, Double> out = new TreeMap<>();
        for (Map.Entry<LocalDate, Map<String, List<Session>>> day : byDay.entrySet()) {
            long best = 0;
            for (List<Session> list : day.getValue().values()) best = Math.max(best, night(list));
            if (best > 0) out.put(day.getKey(), Math.min(24, best / 3_600_000.0));
        }
        return out;
    }

    /** The longest session, plus those next to it: a night with a long interruption is still one night. */
    private static long night(List<Session> list) {
        List<Session> rest = new ArrayList<>(list);
        Session main = rest.get(0);
        for (Session s : rest) if (s.asleep > main.asleep) main = s;
        int hour = local(main.start, main.offset).getHour();
        if (main.asleep < SURELY_A_NIGHT && hour >= 6 && hour < 20) return 0;

        rest.remove(main);
        long start = main.start;
        long end = main.end;
        long total = main.asleep;
        for (boolean grew = true; grew; ) {
            grew = false;
            for (Session s : new ArrayList<>(rest)) {
                if (s.end > start && s.start < end) {
                    rest.remove(s); // the same sleep, reported twice
                } else if (s.start - end <= MAX_GAP && start - s.end <= MAX_GAP) {
                    rest.remove(s);
                    start = Math.min(start, s.start);
                    end = Math.max(end, s.end);
                    total += s.asleep;
                    grew = true;
                }
            }
        }
        return total;
    }

    private static LocalDateTime local(long time, ZoneOffset offset) {
        return LocalDateTime.ofInstant(Instant.ofEpochMilli(time), offset);
    }
}
