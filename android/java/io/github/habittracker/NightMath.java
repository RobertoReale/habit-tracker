package io.github.habittracker;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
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
        Map<String, List<Session>> bySource = new HashMap<>();
        for (Session s : sessions) {
            if (s.asleep > 0 && s.end > s.start) bySource.computeIfAbsent(s.source, k -> new ArrayList<>()).add(s);
        }
        Map<LocalDate, Double> out = new TreeMap<>();
        for (List<Session> list : bySource.values()) {
            for (List<Session> block : blocks(list)) {
                Session first = block.get(0);
                Session last = block.get(block.size() - 1);
                long asleep = 0;
                for (Session s : block) asleep += s.asleep;
                int hour = local(first.start, first.offset).getHour();
                if (asleep < SURELY_A_NIGHT && hour >= 6 && hour < 20) continue;
                out.merge(local(last.end, last.offset).toLocalDate(), Math.min(24, asleep / 3_600_000.0), Math::max);
            }
        }
        return out;
    }

    /** Sessions next to each other go together: a night with a long interruption is still one night. */
    private static List<List<Session>> blocks(List<Session> list) {
        List<Session> longest = new ArrayList<>(list);
        longest.sort(Comparator.comparingLong((Session s) -> s.asleep).reversed());
        List<Session> kept = new ArrayList<>();
        for (Session s : longest) {
            // Two sessions at the same time are the same sleep, reported twice.
            if (kept.stream().noneMatch(k -> s.end > k.start && s.start < k.end)) kept.add(s);
        }
        kept.sort(Comparator.comparingLong(s -> s.start));

        List<List<Session>> out = new ArrayList<>();
        long end = 0;
        for (Session s : kept) {
            if (out.isEmpty() || s.start - end > MAX_GAP) out.add(new ArrayList<>());
            out.get(out.size() - 1).add(s);
            end = s.end;
        }
        return out;
    }

    private static LocalDateTime local(long time, ZoneOffset offset) {
        return LocalDateTime.ofInstant(Instant.ofEpochMilli(time), offset);
    }
}
