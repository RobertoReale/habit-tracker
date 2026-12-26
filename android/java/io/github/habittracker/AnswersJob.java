package io.github.habittracker;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

/**
 * Takes the answers of the reminder to Google, so they reach the other devices without opening the app. How the days
 * are put together is known only by the page: here it runs without being shown, and never together with the one of
 * {@link TrackerActivity}. If it does not succeed nothing is lost: the answers wait for the app to be opened.
 */
public final class AnswersJob extends JobService {
    private static final int ID = 2;
    private static final long LIMIT = 90_000;

    /** Used only on the main thread. */
    private static AnswersJob running;

    private final Handler main = new Handler(Looper.getMainLooper());
    private JobParameters params;
    private WebView web;
    private DriveCopy drive;

    /** After an answer: to the page if it is open, otherwise in a moment, when there may be more of them. */
    static void start(Context context, Store store) {
        TrackerActivity.tellAnswers();
        if (running != null) running.tell("answers()");
        else if (!store.account().isEmpty()) {
            context.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(ID, new ComponentName(context, AnswersJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(10_000).setPersisted(true).build());
        }
    }

    /** The page is about to be shown: it does the same, and two of them would write over each other. */
    static void stop() {
        if (running != null) running.end(false);
    }

    @Override
    public boolean onStartJob(JobParameters job) {
        params = job;
        running = this;
        main.postDelayed(() -> end(true), this, LIMIT);
        if (TrackerActivity.tellAnswers()) {
            main.postDelayed(() -> end(false), this, 20_000); // it is behind other apps: the time to reach Google
            return true;
        }
        drive = new DriveCopy(this, new Store(this));
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                end(true);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                result.cancel();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                result.cancel();
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "TrackerApp");
        web.layout(0, 0, 1080, 1920);
        web.loadUrl(TrackerActivity.PAGE);
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters job) {
        close();
        return true;
    }

    private void end(boolean again) {
        JobParameters job = params;
        close();
        if (job != null) jobFinished(job, again);
    }

    private void close() {
        main.removeCallbacksAndMessages(null);
        if (running == this) running = null;
        params = null;
        if (web != null) web.destroy();
        web = null;
        if (drive != null) drive.close();
        drive = null;
    }

    private void tell(String call) {
        if (web != null) web.evaluateJavascript("window.TrackerPage && TrackerPage." + call, null);
    }

    private final class Bridge extends PageBridge {
        Bridge() {
            super(AnswersJob.this, new Store(AnswersJob.this));
        }

        /** Nobody has seen the day in this page: the reminder can still ask what is left. */
        @Override
        @JavascriptInterface
        public void logged(String day) {}

        @JavascriptInterface
        public void cloud(String id, String what, String text) {
            main.post(() -> {
                if (drive == null) return;
                drive.ask(what, text, (code, found) -> main.post(() ->
                    tell("cloud(" + JSONObject.quote(id) + "," + JSONObject.quote(code) + "," + JSONObject.quote(found) + ")")));
            });
        }

        /** The page is reaching Google, or has finished. */
        @JavascriptInterface
        public void syncing(boolean isRunning, boolean isWell) {
            main.post(() -> {
                if (web == null) return;
                main.removeCallbacksAndMessages("done");
                if (!isRunning) main.postDelayed(() -> end(!isWell), "done", 2000); // unless it starts again at once
            });
        }
    }
}
