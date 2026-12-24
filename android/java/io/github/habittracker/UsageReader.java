package io.github.habittracker;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.os.Process;

import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

final class UsageReader {
    private static final long WINDOW = 10 * 86_400_000L;

    private UsageReader() {}

    static boolean allowed(Context context) {
        AppOpsManager ops = context.getSystemService(AppOpsManager.class);
        return ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName())
            == AppOpsManager.MODE_ALLOWED;
    }

    /** Reads what the system still remembers and saves the totals of the complete days, and of today. */
    static void update(Context context) {
        Store store = new Store(context);
        Set<String> apps = store.apps();
        if (apps.isEmpty() || !allowed(context)) return;

        long now = System.currentTimeMillis();
        UsageEvents found = context.getSystemService(UsageStatsManager.class).queryEvents(now - WINDOW, now);
        if (found == null) return; // phone not unlocked yet since it was turned on

        List<UsageMath.Event> events = new ArrayList<>();
        UsageEvents.Event e = new UsageEvents.Event();
        while (found.getNextEvent(e)) {
            events.add(new UsageMath.Event(e.getTimeStamp(), e.getEventType(), e.getPackageName(), e.getClassName()));
        }
        store.addUsage(UsageMath.perDay(events, apps, now, ZoneId.systemDefault()));
    }
}
