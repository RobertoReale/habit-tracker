package io.github.habittracker;

import android.app.LocaleManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.res.Configuration;
import android.health.connect.HealthPermissions;
import android.os.LocaleList;
import android.util.AtomicFile;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalTime;
import java.util.Locale;

/**
 * What the page can ask to the app, also when it runs without being shown ({@link AnswersJob}). These methods do not
 * run on the main thread.
 */
class PageBridge {
    private final Context context;
    private final Store store;

    PageBridge(Context context, Store store) {
        this.context = context;
        this.store = store;
    }

    private static File fileOf(Context context, String key) {
        return new File(context.getDir("days", Context.MODE_PRIVATE), key + ".json");
    }

    /** Whether the page of the app has already been used. The names are LOCAL_DB_KEY and OLD_DB_KEY of storage-adapter.js. */
    static boolean hasDays(Context context) {
        return fileOf(context, "tracker_local_db_v3").exists() || fileOf(context, "tracker_local_db_v2").exists();
    }

    private AtomicFile file(String key) {
        if (!key.matches("tracker_[a-z0-9_]+")) throw new IllegalArgumentException(key);
        return new AtomicFile(fileOf(context, key));
    }

    @JavascriptInterface
    public String read(String key) {
        try {
            return new String(file(key).readFully(), StandardCharsets.UTF_8);
        } catch (FileNotFoundException e) {
            return "";
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    /** An empty value deletes. Returns false if the phone could not save: the old value is still there. */
    @JavascriptInterface
    public boolean write(String key, String value) {
        AtomicFile file = file(key);
        if (value.isEmpty()) {
            file.delete();
            return true;
        }
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            out.write(value.getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out);
            return true;
        } catch (IOException e) {
            file.failWrite(out);
            return false;
        }
    }

    @JavascriptInterface
    public String info() throws JSONException {
        LocaleManager locales = context.getSystemService(LocaleManager.class);
        JSONArray languages = new JSONArray();
        LocaleList system = locales.getSystemLocales();
        for (int i = 0; i < system.size(); i++) languages.put(system.get(i).toLanguageTag());
        int night = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return new JSONObject()
            .put("languages", languages)
            .put("language", locales.getApplicationLocales().toLanguageTags()) // "" when it is the one of the phone
            .put("dark", night == Configuration.UI_MODE_NIGHT_YES)
            .put("reminder", new JSONObject()
                .put("on", store.reminderOn())
                .put("time", store.time())
                .put("blocked", !context.getSystemService(NotificationManager.class).areNotificationsEnabled()))
            .put("yesterday", new JSONObject()
                .put("on", store.yesterdayOn())
                .put("time", store.yesterdayTime().toString()))
            .put("updates", new JSONObject()
                .put("on", store.updatesOn())
                .put("blocked", !context.getSystemService(NotificationManager.class).areNotificationsEnabled()))
            .put("health", new JSONObject()
                .put("sleep", HealthReader.allowed(context, HealthPermissions.READ_SLEEP))
                .put("steps", HealthReader.allowed(context, HealthPermissions.READ_STEPS))
                .put("heart", HealthReader.allowed(context, HealthPermissions.READ_RESTING_HEART_RATE)))
            .put("widget", new JSONObject()
                .put("can", Widget.canAdd(context))
                .put("there", Widget.isThere(context)))
            .put("lock", new JSONObject()
                .put("can", AppLock.isPossible(context))
                .put("on", store.lockOn()))
            .put("usage", UsageReader.allowed(context) && !store.apps().isEmpty())
            .toString();
    }

    /** @param time HH:mm */
    @JavascriptInterface
    public void setReminder(boolean on, String time) {
        LocalTime at = LocalTime.parse(time);
        store.setReminder(on, at.getHour(), at.getMinute());
        Reminder.schedule(context);
    }

    /**
     * The question about a day left unfinished, on the day after.
     *
     * @param time HH:mm
     */
    @JavascriptInterface
    public void setYesterday(boolean on, String time) {
        store.setYesterday(on, LocalTime.parse(time));
        Reminder.schedule(context);
    }

    /** The day to show, when the page was opened from that question. Only once. */
    @JavascriptInterface
    public String openDay() {
        return "";
    }

    /** The day already filled in, or "": its reminder is not needed. */
    @JavascriptInterface
    public void logged(String day) {
        store.setLogged(day);
    }

    /** What the reminder can ask, for {@link Questions} and {@link Widget}. */
    @JavascriptInterface
    public void ask(String questions) {
        store.setAsk(questions);
        Widget.update(context);
    }

    /** Android asks whether to put the widget on the home screen. */
    @JavascriptInterface
    public void addWidget() {
        Widget.add(context);
    }

    /** The answers given in the reminder and in the widget. They stay until tookAnswers(). */
    @JavascriptInterface
    public String answers() {
        return store.answers();
    }

    /** The first ones are now among the days. */
    @JavascriptInterface
    public void tookAnswers(int count) {
        store.dropAnswers(count);
    }

    /** The values of Health Connect, which can only be read while the app is in front. */
    @JavascriptInterface
    public String values() {
        return "";
    }

    /** How the last reading of Health Connect went, as Handoff.values() reports it, or "" before the first. */
    @JavascriptInterface
    public String report() {
        return "";
    }

    /** The language chosen in the page, for the screens and the notification of the app. Empty: like the phone. */
    @JavascriptInterface
    public void language(String tag) {
        context.getSystemService(LocaleManager.class).setApplicationLocales(
            tag.isEmpty() ? LocaleList.getEmptyLocaleList() : new LocaleList(Locale.forLanguageTag(tag)));
    }

    @JavascriptInterface
    public void look(String theme) {
        // only for the page that is shown
    }
}
