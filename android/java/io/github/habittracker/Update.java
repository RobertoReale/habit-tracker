package io.github.habittracker;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * New versions of the app, from the page of the releases (`releases` in values.xml). Nothing about the user is
 * sent. Android installs an update only if it is signed with the same key as the app that is already there.
 */
final class Update extends BroadcastReceiver {
    /** `what` is new (with the version), none, offline, working or failed (with the reason of Android, if any). */
    interface Answer { void give(String what, String text); }

    private static final String DONE = "io.github.habittracker.INSTALLED";
    private static final String FILE = "/latest/download/habit-tracker.apk";
    private static final int TIMEOUT = 20_000;

    private final Activity activity;
    private final Answer answer;
    private final ExecutorService one = Executors.newSingleThreadExecutor();

    Update(Activity activity, Answer answer) {
        this.activity = activity;
        this.answer = answer;
        activity.registerReceiver(this, new IntentFilter(DONE), Context.RECEIVER_NOT_EXPORTED);
    }

    void close() {
        activity.unregisterReceiver(this);
        one.shutdown();
    }

    /** The version of this app. */
    static String installed(Context context) {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    void look() {
        one.execute(() -> {
            try {
                String latest = latest(activity);
                if (Version.isNewer(latest, installed(activity))) answer.give("new", latest);
                else answer.give("none", "");
            } catch (IOException e) {
                answer.give("offline", "");
            }
        });
    }

    /** Downloads the new version and gives it to Android, which asks the user the first time. */
    void install() {
        answer.give("working", "");
        one.execute(() -> {
            try {
                download();
            } catch (IOException e) {
                answer.give("offline", "");
            } catch (RuntimeException e) {
                answer.give("failed", String.valueOf(e.getMessage()));
            }
        });
    }

    /** The page of the latest release has its number in the address it leads to. */
    static String latest(Context context) throws IOException {
        HttpURLConnection http = open(context.getString(R.string.releases) + "/latest");
        try {
            http.setInstanceFollowRedirects(false);
            http.setRequestMethod("HEAD");
            http.getResponseCode();
            return Version.inAddress(http.getHeaderField("Location"));
        } finally {
            http.disconnect();
        }
    }

    private void download() throws IOException {
        PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(activity.getPackageName());
        params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        HttpURLConnection http = open(activity.getString(R.string.releases) + FILE);
        int id = -1;
        try {
            if (http.getResponseCode() != 200) throw new IOException("Status " + http.getResponseCode());
            id = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(id)) {
                try (InputStream in = http.getInputStream(); OutputStream out = session.openWrite("app", 0, -1)) {
                    in.transferTo(out);
                    session.fsync(out);
                }
                Intent done = new Intent(DONE).setPackage(activity.getPackageName());
                session.commit(PendingIntent.getBroadcast(activity, id, done, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE).getIntentSender());
                id = -1;
            }
        } finally {
            http.disconnect();
            if (id != -1) installer.abandonSession(id);
        }
    }

    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection http = (HttpURLConnection) new URL(url).openConnection();
        http.setConnectTimeout(TIMEOUT);
        http.setReadTimeout(TIMEOUT);
        http.setUseCaches(false);
        return http;
    }

    /** What Android says. When it goes well there is nobody left to hear it: the app is closed to be replaced. */
    @Override
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
            if (ask != null) activity.startActivity(ask);
        } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            answer.give("failed", "");
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            answer.give("failed", String.valueOf(intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)));
        }
    }
}
