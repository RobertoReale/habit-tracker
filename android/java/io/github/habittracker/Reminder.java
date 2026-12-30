package io.github.habittracker;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;

/** The daily notification. Alarms are lost at every restart, so the system events set them again. */
public final class Reminder extends BroadcastReceiver {
    private static final String CHANNEL = "daily";
    private static final String SHOW = "io.github.habittracker.SHOW_REMINDER";
    private static final String SHOW_LATER = "io.github.habittracker.SHOW_LATER";
    private static final long HOUR = 3_600_000;

    @Override
    public void onReceive(Context context, Intent intent) {
        if (SHOW.equals(intent.getAction())) show(context);
        if (SHOW_LATER.equals(intent.getAction())) showLater(context);
        schedule(context, missedToday(new Store(context)));
        scheduleLater(context);
        Widget.update(context);
        UsageJob.schedule(context);
        UpdateJob.schedule(context);
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) UpdateJob.clear(context); // it is the new version
    }

    /** The phone was off, or its clock jumped, at the time of the reminder. */
    private static boolean missedToday(Store store) {
        ZonedDateTime now = ZonedDateTime.now();
        return store.reminderOn() && !now.toLocalTime().isBefore(LocalTime.of(store.hour(), store.minute()))
            && !store.reminded().equals(now.toLocalDate().toString());
    }

    static void schedule(Context context) {
        schedule(context, false);
    }

    /** A missed reminder waits two minutes: Android can lose a notification sent while it is still starting. */
    private static void schedule(Context context, boolean missed) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent alarm = PendingIntent.getBroadcast(context, 0,
            new Intent(context, Reminder.class).setAction(SHOW),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Store store = new Store(context);
        if (!store.reminderOn()) {
            alarms.cancel(alarm);
            return;
        }
        ZonedDateTime now = ZonedDateTime.now();
        ZonedDateTime next = at(store, now.toLocalDate());
        if (missed) next = now.plusMinutes(2);
        // Android may deliver it a moment early: what was shown today comes back tomorrow.
        else if (!next.isAfter(now) || store.reminded().equals(now.toLocalDate().toString())) next = at(store, now.toLocalDate().plusDays(1));
        wake(alarms, next.toInstant().toEpochMilli(), alarm);
    }

    private static void wake(AlarmManager alarms, long time, PendingIntent alarm) {
        if (alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, alarm);
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, alarm);
    }

    /** Puts the reminder of that day off by an hour. */
    static void later(Context context, String day) {
        new Store(context).setLater(day, System.currentTimeMillis() + HOUR);
        clear(context);
        scheduleLater(context);
    }

    private static void scheduleLater(Context context) {
        Store store = new Store(context);
        if (store.laterDay().isEmpty()) return;
        // Never more than an hour from now, even if the clock was moved back; if the phone was off, in a moment.
        long now = System.currentTimeMillis();
        long time = Math.max(now + 120_000, Math.min(store.laterTime(), now + HOUR));
        wake(context.getSystemService(AlarmManager.class), time, PendingIntent.getBroadcast(context, 0,
            new Intent(context, Reminder.class).setAction(SHOW_LATER),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    }

    private static void showLater(Context context) {
        Store store = new Store(context);
        String day = store.laterDay();
        store.setLater("", 0);
        // After a night with the phone off it would ask of a day that is gone.
        if (day.isEmpty() || !store.reminderOn() || LocalDate.parse(day).isBefore(LocalDate.now().minusDays(1))) return;
        show(context, store, day);
    }

    private static ZonedDateTime at(Store store, LocalDate day) {
        return day.atTime(store.hour(), store.minute()).atZone(ZoneId.systemDefault());
    }

    private static void show(Context context) {
        Store store = new Store(context);
        LocalTime time = LocalTime.of(store.hour(), store.minute());
        LocalDate rang = Days.rang(LocalDateTime.now(), time);
        store.setReminded(rang);
        store.setLater("", 0);
        show(context, store, Days.asked(rang, time, store.dayEnd()).toString());
    }

    private static void show(Context received, Store store, String day) {
        Context context = Language.of(received);
        Today today = store.page().isEmpty() ? Today.read(store, day) : null;
        if (store.page().isEmpty() && (today != null ? Questions.allAnswered(today) : store.logged().equals(day))) return;
        clear(context); // one left there from the day before would only be changed, without ringing
        if (store.page().isEmpty() && Questions.ask(context, store, day, "")) return;
        notify(context, builder(context)
            .setContentTitle(context.getString(R.string.reminder_title))
            .setContentText(context.getString(R.string.reminder_text)));
    }

    static void clear(Context context) {
        context.getSystemService(NotificationManager.class).cancel(1);
    }

    /** What all the notifications of the reminder have in common: they take each other's place, and only the first rings. */
    static Notification.Builder builder(Context context) {
        PendingIntent open = PendingIntent.getActivity(context, 0,
            new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_check)
            .setContentIntent(open)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            // On a lock screen set to hide what is private: no names of habits.
            .setPublicVersion(new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_check)
                .setContentTitle(context.getString(R.string.reminder_title))
                .setContentText(context.getString(R.string.reminder_text))
                .build());
    }

    static void notify(Context context, Notification.Builder what) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel(CHANNEL, context.getString(R.string.channel), NotificationManager.IMPORTANCE_DEFAULT));
        manager.notify(1, what.build());
    }
}
