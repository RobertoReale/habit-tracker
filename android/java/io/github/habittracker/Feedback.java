package io.github.habittracker;

import android.content.Context;

import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Sends voluntary in-app feedback and periodic check-ins (`feedback_url` in values.xml).
 * Only what the user explicitly writes in the feedback box is sent; days stay on the phone.
 */
final class Feedback {
    /** `code` is "" when sent, or "offline", "rate", "setup", "invalid", "error". */
    interface Answer { void give(String code); }

    private static final int TIMEOUT = 15_000;

    private final Context context;
    private final ExecutorService one = Executors.newSingleThreadExecutor();

    Feedback(Context context) {
        this.context = context;
    }

    void close() {
        one.shutdown();
    }

    void send(String payload, Answer answer) {
        one.execute(() -> {
            HttpURLConnection http = null;
            try {
                byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
                http = (HttpURLConnection) new URL(context.getString(R.string.feedback_url)).openConnection();
                http.setConnectTimeout(TIMEOUT);
                http.setReadTimeout(TIMEOUT);
                http.setUseCaches(false);
                http.setRequestMethod("POST");
                http.setDoOutput(true);
                http.setFixedLengthStreamingMode(bytes.length);
                http.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                http.setRequestProperty("X-Tracker-Client", "android-app");
                try (OutputStream out = http.getOutputStream()) {
                    out.write(bytes);
                }
                int status = http.getResponseCode();
                if (status >= 200 && status < 300) answer.give("");
                else if (status == 429) answer.give("rate");
                else if (status == 503) answer.give("setup");
                else if (status >= 400 && status < 500) answer.give("invalid");
                else answer.give("error");
            } catch (IOException e) {
                answer.give("offline");
            } catch (RuntimeException e) {
                answer.give("error");
            } finally {
                if (http != null) http.disconnect();
            }
        });
    }
}
