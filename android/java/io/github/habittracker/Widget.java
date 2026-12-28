package io.github.habittracker;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.text.format.DateFormat;
import android.view.View;
import android.widget.RemoteViews;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/**
 * The habits of today on the home screen, ticked with one tap. Like the reminder it only collects answers in
 * {@link Store}: the page puts them among the days.
 */
public final class Widget extends AppWidgetProvider {
    private static final String TAP = "io.github.habittracker.WIDGET_TAP";
    private static final String NEW_DAY = "io.github.habittracker.NEW_DAY";
    private static final int CHOSEN = 255;
    private static final int NOT_CHOSEN = 90;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (TAP.equals(intent.getAction())) tap(context, intent);
        super.onReceive(context, intent);
        update(context);
    }

    private static void tap(Context context, Intent intent) {
        String day = intent.getStringExtra("day");
        String what = intent.getStringExtra("what");
        // Still showing yesterday: it was not what the user meant. The update that follows shows today.
        Store store = new Store(context);
        if (what == null || !store.today().toString().equals(day)) return;
        Today today = Today.read(store, day);
        if (today == null) return;
        int before = today.values.getOrDefault(what, 0);
        int value = intent.getIntExtra("value", 0);
        if (what.equals(Questions.MOOD)) {
            if (value == before) return;
        } else {
            if (!today.ids.contains(what)) return;
            value = before == today.good(what) ? 0 : today.good(what); // what is there now, not what was there when it was drawn: two quick taps
        }
        store.addAnswer(day, what, value);
        AnswersJob.start(context, store);
    }

    private static ComponentName name(Context context) {
        return new ComponentName(context, Widget.class);
    }

    static boolean isThere(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(name(context)).length > 0;
    }

    static boolean canAdd(Context context) {
        return AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported();
    }

    static void add(Context context) {
        AppWidgetManager.getInstance(context).requestPinAppWidget(name(context), null, null);
    }

    static void update(Context context) {
        if (!isThere(context)) return;
        AppWidgetManager.getInstance(context).updateAppWidget(name(context), draw(Language.of(context)));
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        long next = Days.next(LocalDateTime.now(), new Store(context).dayEnd()).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli() + 1000;
        PendingIntent alarm = PendingIntent.getBroadcast(context, 0,
            new Intent(context, Widget.class).setAction(NEW_DAY), PendingIntent.FLAG_IMMUTABLE);
        // RTC does not wake the phone: at night nobody is looking.
        if (alarms.canScheduleExactAlarms()) alarms.setExact(AlarmManager.RTC, next, alarm);
        else alarms.set(AlarmManager.RTC, next, alarm);
    }

    private static RemoteViews draw(Context context) {
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.widget);
        Store store = new Store(context);
        LocalDate now = store.today();
        String day = now.toString();
        Locale locale = context.getResources().getConfiguration().getLocales().get(0);
        String date = DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, "EEEEdMMM"), locale).format(now);
        view.setTextViewText(R.id.widget_date, date.substring(0, 1).toUpperCase(locale) + date.substring(1));
        PendingIntent open = PendingIntent.getActivity(context, 0,
            new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        view.setOnClickPendingIntent(R.id.widget_head, open);
        view.setOnClickPendingIntent(R.id.widget_text, open);

        boolean onGoogle = !store.page().isEmpty();
        Today today = onGoogle ? null : Today.read(store, day);
        boolean hasHabits = today != null && !today.ids.isEmpty();
        view.setViewVisibility(R.id.widget_mood, today == null ? View.GONE : View.VISIBLE);
        view.setViewVisibility(R.id.widget_list, hasHabits ? View.VISIBLE : View.GONE);
        view.setViewVisibility(R.id.widget_text, hasHabits ? View.GONE : View.VISIBLE);
        view.setTextViewText(R.id.widget_text, context.getString(
            onGoogle ? R.string.widget_google : today == null ? R.string.widget_empty : R.string.widget_none));
        view.setTextViewText(R.id.widget_count, "");
        if (today == null) return view;

        int mood = today.values.getOrDefault(Questions.MOOD, 0);
        for (int i = 0; i < Questions.FACES.length; i++) {
            view.setInt(Questions.FACES[i], "setImageAlpha", mood == 0 || mood == i + 1 ? CHOSEN : NOT_CHOSEN);
            view.setInt(Questions.FACES[i], "setBackgroundResource", mood == i + 1 ? R.drawable.mood_chosen : 0);
            view.setOnClickPendingIntent(Questions.FACES[i], PendingIntent.getBroadcast(context, 0,
                answer(context, day, Questions.MOOD, i + 1), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        if (!hasHabits) return view;

        RemoteViews.RemoteCollectionItems.Builder rows = new RemoteViews.RemoteCollectionItems.Builder()
            .setHasStableIds(true).setViewTypeCount(1);
        int done = 0;
        int wanted = today.ids.size();
        for (int i = 0; i < today.ids.size(); i++) {
            String id = today.ids.get(i);
            int value = today.values.getOrDefault(id, 0);
            boolean avoid = today.toAvoid.contains(id);
            if (value == today.good(id)) done++;
            else if (value == -1 && today.rests.contains(id)) wanted--; // a day off, as in the page
            RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
            row.setImageViewResource(R.id.widget_tick, value == 0 ? R.drawable.tick_empty
                : value == 1 ? (avoid ? R.drawable.tick_happened : R.drawable.tick_yes)
                : avoid ? R.drawable.tick_avoided : R.drawable.tick_no);
            row.setTextViewText(R.id.widget_habit, today.names.get(i));
            row.setContentDescription(R.id.widget_row, today.names.get(i) + ", " + context.getString(
                value == 0 ? (avoid ? R.string.widget_to_avoid : R.string.widget_to_do)
                : value == 1 ? (avoid ? R.string.widget_happened : R.string.widget_done)
                : avoid ? R.string.widget_avoided : R.string.widget_not_done));
            row.setOnClickFillInIntent(R.id.widget_row, new Intent().putExtra("day", day).putExtra("what", id));
            rows.addItem(i, row);
        }
        view.setTextViewText(R.id.widget_count, done + "/" + wanted);
        // Mutable because each row adds its habit. It is addressed to this class, so nobody can send it elsewhere.
        view.setPendingIntentTemplate(R.id.widget_list, PendingIntent.getBroadcast(context, 1,
            new Intent(context, Widget.class).setAction(TAP).addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
            PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        view.setRemoteAdapter(R.id.widget_list, rows.build());
        return view;
    }

    /** The address makes each of them different for Android, which would otherwise keep only one. */
    private static Intent answer(Context context, String day, String what, int value) {
        return new Intent(context, Widget.class).setAction(TAP)
            .setData(new Uri.Builder().scheme("widget").appendPath(what).appendPath(String.valueOf(value)).build())
            .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
            .putExtra("day", day).putExtra("what", what).putExtra("value", value);
    }
}
