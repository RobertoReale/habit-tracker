package io.github.habittracker;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.os.Process;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

final class UsageReader {
    private static final long WINDOW = 10 * 86_400_000L;

    private UsageReader() {}

    static boolean allowed(Context context) {
        AppOpsManager ops = context.getSystemService(AppOpsManager.class);
        return ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName())
            == AppOpsManager.MODE_ALLOWED;
    }

    /**
     * Reads what the system still remembers and saves the totals of the finished days.
     *
     * @return the saved totals, plus the one of today so far
     */
    static Map<LocalDate, Long> update(Context context) {
        Store store = new Store(context);
        Set<String> apps = store.apps();
        if (apps.isEmpty() || !allowed(context)) return Map.of();

        ZoneId zone = ZoneId.systemDefault();
        long now = System.currentTimeMillis();
        UsageEvents found = context.getSystemService(UsageStatsManager.class).queryEvents(now - WINDOW, now);
        if (found == null) return store.usage(); // phone not unlocked yet since it was turned on

        List<UsageMath.Event> events = new ArrayList<>();
        UsageEvents.Event e = new UsageEvents.Event();
        while (found.getNextEvent(e)) {
            events.add(new UsageMath.Event(e.getTimeStamp(), e.getEventType(), e.getPackageName(), e.getClassName()));
        }
        Map<LocalDate, Long> fresh = UsageMath.perDay(events, apps, now, zone);
        LocalDate today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate();
        Long soFar = fresh.remove(today);
        store.addUsage(fresh);
        Map<LocalDate, Long> all = store.usage();
        if (soFar != null) all.put(today, soFar);
        return all;
    }
}
