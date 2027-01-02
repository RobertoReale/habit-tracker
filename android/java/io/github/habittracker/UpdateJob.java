package io.github.habittracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;

import java.io.IOException;

/** Looks for a new version a few times a day, also when the app is closed, and tells of each one only once. */
public final class UpdateJob extends JobService {
    private static final int ID = 3;
    private static final int NOTIFICATION = 2;
    private static final String CHANNEL = "updates";
    private static final long EVERY = 6 * 3_600_000L;

    static void schedule(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs.getPendingJob(ID) != null) return;
        jobs.schedule(new JobInfo.Builder(ID, new ComponentName(context, UpdateJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(EVERY).setPersisted(true).build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            String latest;
            try {
                latest = Update.latest(this);
            } catch (IOException e) {
                latest = ""; // in a few hours it looks again
            }
            String found = latest;
            new Handler(Looper.getMainLooper()).post(() -> {
                if (Version.isNewer(found, Update.installed(this))) tell(this, found);
                jobFinished(params, false);
            });
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    /** With the app in front its page says it, and that is enough. */
    static void tell(Context context, String version) {
        Store store = new Store(context);
        boolean isSeen = TrackerActivity.tellUpdate(version);
        if (store.toldVersion().equals(version)) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!isSeen) {
            if (!store.updatesOn() || !manager.areNotificationsEnabled()) return; // if they are allowed later, it is told then
            manager.createNotificationChannel(
                new NotificationChannel(CHANNEL, context.getString(R.string.channel_updates), NotificationManager.IMPORTANCE_LOW));
            PendingIntent open = PendingIntent.getActivity(context, 0,
                new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
            manager.notify(NOTIFICATION, new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_check)
                .setContentTitle(context.getString(R.string.update_title, version))
                .setContentText(context.getString(R.string.update_text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build());
        }
        store.setToldVersion(version);
    }

    static void clear(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION);
    }
}
