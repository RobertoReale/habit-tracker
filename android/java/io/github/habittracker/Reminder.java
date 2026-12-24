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
import java.time.LocalTime;
import java.time.ZonedDateTime;

/** The daily notification. Alarms are lost at every restart, so the system events set them again. */
public final class Reminder extends BroadcastReceiver {
    private static final String CHANNEL = "daily";
    private static final String SHOW = "io.github.habittracker.SHOW_REMINDER";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (SHOW.equals(intent.getAction())
            || Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()) && missedToday(new Store(context))) show(context);
        schedule(context);
        UsageJob.schedule(context);
    }

    /** The phone was off at the time of the reminder. */
    private static boolean missedToday(Store store) {
        ZonedDateTime now = ZonedDateTime.now();
        return store.reminderOn() && !now.toLocalTime().isBefore(LocalTime.of(store.hour(), store.minute()))
            && !store.reminded().equals(now.toLocalDate().toString());
    }

    static void schedule(Context context) {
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
        ZonedDateTime next = now.withHour(store.hour()).withMinute(store.minute()).withSecond(0).withNano(0);
        if (!next.isAfter(now)) next = next.plusDays(1);
        long time = next.toInstant().toEpochMilli();
        if (alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, alarm);
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, alarm);
    }

    private static void show(Context context) {
        new Store(context).setReminded(LocalDate.now());
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel(CHANNEL, context.getString(R.string.channel), NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open = PendingIntent.getActivity(context, 0,
            new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        manager.notify(1, new Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_check)
            .setContentTitle(context.getString(R.string.reminder_title))
            .setContentText(context.getString(R.string.reminder_text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build());
    }
}
