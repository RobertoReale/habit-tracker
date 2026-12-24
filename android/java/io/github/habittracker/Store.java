package io.github.habittracker;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;

/** Settings and the totals already computed. Everything stays in the app's private storage. */
final class Store {
    private static final Pattern PAGE =
        Pattern.compile("https://script\\.google\\.com/(a/)?macros/[\\w./-]+/exec");
    private static final int KEEP_DAYS = 60;

    private final SharedPreferences prefs;

    Store(Context context) {
        prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE);
    }

    static boolean isPage(String url) {
        return PAGE.matcher(url).matches();
    }

    String page() { return prefs.getString("page", ""); }
    void setPage(String url) { prefs.edit().putString("page", url).apply(); }

    boolean reminderOn() { return prefs.getBoolean("reminder", false); }
    int hour() { return prefs.getInt("hour", 21); }
    int minute() { return prefs.getInt("minute", 30); }

    void setReminder(boolean on, int hour, int minute) {
        prefs.edit().putBoolean("reminder", on).putInt("hour", hour).putInt("minute", minute).apply();
        // A time that is already past today starts tomorrow: today's was not missed.
        if (on && !LocalTime.now().isBefore(LocalTime.of(hour, minute))) setReminded(LocalDate.now());
    }

    /** The last day the reminder was shown, to make up for one missed while the phone was off. */
    String reminded() { return prefs.getString("reminded", ""); }
    void setReminded(LocalDate day) { prefs.edit().putString("reminded", day.toString()).apply(); }

    Set<String> apps() {
        return new HashSet<>(prefs.getStringSet("apps", Collections.emptySet()));
    }

    void setApps(Set<String> apps) {
        prefs.edit().putStringSet("apps", new HashSet<>(apps)).apply();
    }

    /** Finished day → milliseconds in the chosen apps. */
    Map<LocalDate, Long> usage() {
        Map<LocalDate, Long> out = new TreeMap<>();
        try {
            JSONObject saved = new JSONObject(prefs.getString("usage", "{}"));
            for (Iterator<String> it = saved.keys(); it.hasNext(); ) {
                String day = it.next();
                out.put(LocalDate.parse(day), saved.getLong(day));
            }
        } catch (JSONException e) {
            out.clear();
        }
        return out;
    }

    /**
     * The system forgets events after a few days, so the totals are kept here. Only days that are over:
     * a partial total kept for later would look like a complete one.
     */
    synchronized void addUsage(Map<LocalDate, Long> finished) {
        Map<LocalDate, Long> all = usage();
        all.putAll(finished);
        LocalDate oldest = LocalDate.now().minusDays(KEEP_DAYS);
        JSONObject json = new JSONObject();
        try {
            for (Map.Entry<LocalDate, Long> e : all.entrySet()) {
                if (!e.getKey().isBefore(oldest)) json.put(e.getKey().toString(), e.getValue());
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        prefs.edit().putString("usage", json.toString()).apply();
    }
}
