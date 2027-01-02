package io.github.habittracker;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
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

    /** The address of the tracker on Google, or "" when the days are on this phone. */
    String page() { return prefs.getString("page", ""); }
    void setPage(String url) { prefs.edit().putString("page", url).apply(); }

    /** The Google account whose Drive has the copy of the days, or "". */
    String account() { return prefs.getString("account", ""); }
    void setAccount(String name) { prefs.edit().putString("account", name).apply(); }

    boolean reminderOn() { return prefs.getBoolean("reminder", false); }
    int hour() { return prefs.getInt("hour", 21); }
    int minute() { return prefs.getInt("minute", 30); }

    String time() { return String.format(Locale.ROOT, "%02d:%02d", hour(), minute()); }

    void setReminder(boolean on, int hour, int minute) {
        prefs.edit().putBoolean("reminder", on).putInt("hour", hour).putInt("minute", minute).apply();
        // A time that is already past today starts tomorrow: today's was not missed.
        if (!on) return;
        if (!LocalTime.now().isBefore(LocalTime.of(hour, minute))) setReminded(LocalDate.now());
        else prefs.edit().remove("reminded").apply(); // later today: it still has to come
    }

    /**
     * The question about yesterday, for the days left unfinished. Until the user decides, it is there when the reminder is:
     * who wants one wants whole days.
     */
    boolean yesterdayOn() { return prefs.getBoolean("yesterday", reminderOn()); }
    LocalTime yesterdayTime() { return LocalTime.of(prefs.getInt("yesterdayHour", 10), prefs.getInt("yesterdayMinute", 0)); }

    void setYesterday(boolean on, LocalTime time) {
        prefs.edit().putBoolean("yesterday", on).putInt("yesterdayHour", time.getHour()).putInt("yesterdayMinute", time.getMinute()).apply();
        // As above: a time already past today starts tomorrow.
        setAskedYesterday(LocalTime.now().isBefore(time) ? LocalDate.now().minusDays(1) : LocalDate.now());
    }

    /** The last date on which its time came, or "". */
    String askedYesterday() { return prefs.getString("askedYesterday", ""); }
    void setAskedYesterday(LocalDate date) { prefs.edit().putString("askedYesterday", date.toString()).apply(); }

    /** The day to show when the page opens from that question, or "". */
    String openDay() { return prefs.getString("openDay", ""); }
    void setOpenDay(String day) { prefs.edit().putString("openDay", day).apply(); }

    /** Whether to tell of new versions with a notification, and the last one told. */
    boolean updatesOn() { return prefs.getBoolean("updates", true); }
    void setUpdatesOn(boolean on) { prefs.edit().putBoolean("updates", on).apply(); }
    String toldVersion() { return prefs.getString("told", ""); }
    void setToldVersion(String version) { prefs.edit().putString("told", version).apply(); }

    /** Whether the page opens only for the owner of the phone ({@link AppLock}). */
    boolean lockOn() { return prefs.getBoolean("lock", false); }
    void setLock(boolean on) { prefs.edit().putBoolean("lock", on).apply(); }

    /** The last day the reminder was shown, to make up for one missed while the phone was off. */
    String reminded() { return prefs.getString("reminded", ""); }
    void setReminded(LocalDate day) { prefs.edit().putString("reminded", day.toString()).apply(); }

    /** The day of a reminder put off, and when it comes back. No day: there is none. */
    String laterDay() { return prefs.getString("laterDay", ""); }
    long laterTime() { return prefs.getLong("laterTime", 0); }
    void setLater(String day, long time) { prefs.edit().putString("laterDay", day).putLong("laterTime", time).commit(); }

    /** The last day filled in by hand in the page of the app. */
    String logged() { return prefs.getString("logged", ""); }
    void setLogged(String day) { prefs.edit().putString("logged", day).apply(); }

    /**
     * What the reminder can ask, as the page said the last time: { day, dayEnd, done: [id], values: { id: number },
     * habits: [{ id, name, avoid, rests }], scales: [id], before: the same five of the day before, logged: [the last days
     * with something logged by hand], usesMood, leave: a day not to ask about any more }.
     */
    String ask() { return prefs.getString("ask", ""); }
    void setAsk(String questions) { prefs.edit().putString("ask", questions).apply(); }

    /** The day it is for the user: see {@link Days}. */
    LocalDate today() { return Days.of(LocalDateTime.now(), dayEnd()); }

    /** Whether that day has ended, so a question about it is about yesterday. */
    boolean isOver(String day) { return LocalDate.parse(day).isBefore(today()); }

    int dayEnd() {
        try {
            return Days.hour(new JSONObject(ask()).getInt("dayEnd"));
        } catch (JSONException e) {
            return Days.END; // the page has not said it yet
        }
    }

    /** The answers not yet among the days: [{ day, what, value, time }]. */
    String answers() { return prefs.getString("answers", "[]"); }

    void addAnswer(String day, String what, int value) {
        synchronized (Store.class) {
            try {
                JSONArray all = new JSONArray(answers());
                all.put(new JSONObject().put("day", day).put("what", what).put("value", value).put("time", System.currentTimeMillis()));
                prefs.edit().putString("answers", all.toString()).commit(); // at once: Android may close the app right after
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    /** Drops the oldest ones. */
    void dropAnswers(int count) {
        synchronized (Store.class) {
            try {
                JSONArray all = new JSONArray(answers());
                JSONArray left = new JSONArray();
                for (int i = count; i < all.length(); i++) left.put(all.get(i));
                prefs.edit().putString("answers", left.toString()).commit();
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    Set<String> apps() {
        return new HashSet<>(prefs.getStringSet("apps", Collections.emptySet()));
    }

    void setApps(Set<String> apps) {
        if (!apps.equals(apps())) prefs.edit().remove("usage").apply(); // the totals were of the other apps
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
