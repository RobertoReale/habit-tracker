package io.github.habittracker;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.accounts.AccountManagerFuture;
import android.accounts.AuthenticatorException;
import android.accounts.OperationCanceledException;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * The copy of the days in the user's Google Drive, in the folder reserved to this app: it cannot see any other
 * file. The account and the access come from Android, with no password here; what to write is decided by the
 * page (cloud.js). Google knows the app by its package and signing key, registered in the Google Cloud console.
 */
final class DriveCopy {
    /** `code` is "" when it went well, or signin, offline, setup, error (see cloud.js). */
    interface Answer { void give(String code, String text); }

    private static final String ACCESS = "oauth2:https://www.googleapis.com/auth/drive.appdata";
    private static final String FILES = "https://www.googleapis.com/drive/v3/files";
    private static final String UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
    private static final String FILE_NAME = "habit-tracker.json";
    private static final String MARK = "md5Checksum,modifiedTime";
    private static final int TIMEOUT = 20_000;

    private final Context context;
    private final Store store;
    private final ExecutorService one = Executors.newSingleThreadExecutor();
    private String fileId = "";
    private String mark = ""; // of the content last read or written here

    DriveCopy(Context context, Store store) {
        this.context = context;
        this.store = store;
    }

    /** The accounts of the phone, to choose one. No permission is needed: the app only learns the one chosen. */
    static Intent chooseAccount() {
        return AccountManager.newChooseAccountIntent(null, null, new String[] {"com.google"}, null, null, null, null);
    }

    /** Asks the access for the chosen account; Android shows its own window the first time. */
    void connect(Activity asking, String account, Answer answer) {
        start(answer, () -> {
            token(account, asking);
            fileId = "";
            store.setAccount(account);
            return account;
        });
    }

    /** The other things the page can ask. */
    void ask(String what, String text, Answer answer) {
        if (what.equals("read")) read(answer);
        else if (what.equals("write")) write(text, answer);
        else if (what.equals("changed")) changed(answer);
        else if (what.equals("disconnect")) disconnect(answer);
        else answer.give("error", what);
    }

    private void disconnect(Answer answer) {
        start(answer, () -> {
            fileId = "";
            store.setAccount("");
            return "";
        });
    }

    private void read(Answer answer) {
        // Looked for every time, so if two devices created one each, they soon agree on the oldest.
        start(answer, () -> findFile().isEmpty() ? "" : call("GET", FILES + "/" + fileId + "?alt=media", null));
    }

    /** Answers "yes" when the file is no longer the one last read or written here, otherwise nothing. */
    private void changed(Answer answer) {
        start(answer, () -> fileId.isEmpty()
            || !markOf(new JSONObject(call("GET", FILES + "/" + fileId + "?fields=" + MARK, null))).equals(mark) ? "yes" : "");
    }

    private void write(String text, Answer answer) {
        start(answer, () -> {
            if (fileId.isEmpty() && findFile().isEmpty()) {
                JSONObject file = new JSONObject().put("name", FILE_NAME).put("parents", new JSONArray().put("appDataFolder"));
                call("POST", FILES + "?fields=id", file.toString());
                if (findFile().isEmpty()) throw new Refused(404);
            }
            mark = markOf(new JSONObject(call("PATCH", UPLOAD + "/" + fileId + "?uploadType=media&fields=" + MARK, text)));
            return "";
        });
    }

    void close() {
        one.shutdown();
    }

    private interface Work { String run() throws IOException, JSONException, AuthenticatorException, OperationCanceledException; }

    private void start(Answer answer, Work work) {
        one.execute(() -> {
            try {
                answer.give("", work.run());
            } catch (OperationCanceledException e) {
                answer.give("signin", "");
            } catch (AuthenticatorException e) {
                answer.give(reason(e, "error"), "Google: " + e.getMessage());
            } catch (Refused e) {
                // 403: the project in the Google Cloud console has no access to Drive.
                answer.give(e.status == 401 ? "signin" : e.status == 403 ? "setup" : "error", "Google: " + e.status);
            } catch (IOException e) {
                answer.give(reason(e, "offline"), "");
            } catch (JSONException | RuntimeException e) {
                answer.give("error", String.valueOf(e.getMessage()));
            }
        });
    }

    /** What the phone answers when the package and the signing key are not in the Google Cloud console. */
    private static String reason(Exception e, String otherwise) {
        return String.valueOf(e.getMessage()).contains("UNREGISTERED") ? "setup" : otherwise;
    }

    private static final class Refused extends IOException {
        private static final long serialVersionUID = 1;
        final int status;

        Refused(int status) {
            super("Status " + status);
            this.status = status;
        }
    }

    /** The oldest one, if two devices created it at the same moment: so all of them choose the same. */
    private String findFile() throws IOException, JSONException, AuthenticatorException, OperationCanceledException {
        String query = Uri.encode("name='" + FILE_NAME + "' and trashed=false");
        JSONArray found = new JSONObject(call("GET",
            FILES + "?spaces=appDataFolder&orderBy=createdTime&pageSize=1&fields=files(id," + MARK + ")&q=" + query, null)).getJSONArray("files");
        fileId = found.length() > 0 ? found.getJSONObject(0).getString("id") : "";
        // Taken before the content: a change in between is seen at the next look.
        mark = found.length() > 0 ? markOf(found.getJSONObject(0)) : "";
        return fileId;
    }

    private static String markOf(JSONObject file) {
        return file.optString("md5Checksum", file.optString("modifiedTime"));
    }

    /** @param asking where Android may show its window; null when a missing access is an error */
    private String token(String account, Activity asking) throws IOException, AuthenticatorException, OperationCanceledException {
        AccountManager accounts = AccountManager.get(context);
        Account who = new Account(account, "com.google");
        AccountManagerFuture<Bundle> asked = asking != null
            ? accounts.getAuthToken(who, ACCESS, null, asking, null, null)
            : accounts.getAuthToken(who, ACCESS, null, false, null, null);
        long start = System.nanoTime();
        String token;
        try {
            token = (asking != null ? asked.getResult() : asked.getResult(TIMEOUT, TimeUnit.MILLISECONDS)).getString(AccountManager.KEY_AUTHTOKEN);
        } catch (OperationCanceledException e) {
            // Android gives the same error when the time is up: then it is the network, not the user who has to sign in.
            if (asking == null && System.nanoTime() - start > TimeUnit.MILLISECONDS.toNanos(TIMEOUT - 500)) throw new IOException(e);
            throw e;
        }
        if (token == null) throw new OperationCanceledException();
        return token;
    }

    private String call(String method, String url, String body) throws IOException, AuthenticatorException, OperationCanceledException {
        if (store.account().isEmpty()) throw new OperationCanceledException();
        String token = token(store.account(), null);
        try {
            return send(method, url, body, token);
        } catch (Refused e) {
            if (e.status == 404) fileId = "";
            if (e.status != 401) throw e;
            // It lasts one hour, and Android may still give the old one.
            AccountManager.get(context).invalidateAuthToken("com.google", token);
            return send(method, url, body, token(store.account(), null));
        }
    }

    private static String send(String method, String url, String body, String token) throws IOException {
        HttpURLConnection http = (HttpURLConnection) new URL(url).openConnection();
        try {
            http.setConnectTimeout(TIMEOUT);
            http.setReadTimeout(TIMEOUT);
            http.setUseCaches(false);
            http.setRequestProperty("Authorization", "Bearer " + token);
            http.setRequestMethod(method);
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                http.setDoOutput(true);
                http.setFixedLengthStreamingMode(bytes.length);
                http.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                try (OutputStream out = http.getOutputStream()) {
                    out.write(bytes);
                }
            }
            int status = http.getResponseCode();
            if (status < 200 || status > 299) throw new Refused(status);
            try (InputStream in = http.getInputStream()) {
                return new String(in.readAllBytes(), StandardCharsets.UTF_8);
            }
        } finally {
            http.disconnect();
        }
    }
}
