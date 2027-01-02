package io.github.habittracker;

import android.Manifest;
import android.accounts.AccountManager;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintManager;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * The tracker itself: the page packed in the app, whose days are saved in the app's private files. The page
 * has no network, and talks with the app through {@link Bridge}; only {@link DriveCopy} reaches Google, and only
 * {@link Update} the page of the releases.
 */
public final class TrackerActivity extends Activity {
    static final String PAGE = "file:///android_asset/tracker.html";
    private static final int ASK_NOTIFICATIONS = 1;
    private static final int PICK_FILE = 2;
    private static final int SAVE_FILE = 3;
    private static final int CHOOSE_ACCOUNT = 4;

    /** The page that is open, if any. Used only on the main thread. */
    private static TrackerActivity open;

    private Store store;
    private DriveCopy drive;
    private Update update;
    private Feedback feedback;
    private String accountFor;
    private FrameLayout frame;
    private WebView web;
    private AppLock lock;
    private ValueCallback<Uri[]> picked;
    private String fileName;
    private byte[] fileContent;
    private volatile String values = "";
    private volatile String report = "";
    private boolean reading;
    private boolean isInFront;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        AnswersJob.stop();
        open = this;
        store = new Store(this);
        drive = new DriveCopy(this, store);
        update = new Update(this, (what, text) -> runOnUiThread(() ->
            tell("update(" + JSONObject.quote(what) + "," + JSONObject.quote(text) + ")")));
        feedback = new Feedback(this);
        frame = new FrameLayout(this);
        frame.setOnApplyWindowInsetsListener((v, all) -> {
            Insets in = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(in.left, in.top, in.right, in.bottom);
            return WindowInsets.CONSUMED;
        });
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.background));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setBlockNetworkLoads(true);
        web.setWebViewClient(new OnlyThisPage());
        web.setWebChromeClient(new Dialogs());
        web.addJavascriptInterface(new Bridge(), "TrackerApp");
        frame.addView(web);
        lock = new AppLock(this, store, frame, web);
        setContentView(frame);
        web.loadUrl(PAGE);
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    }

    @Override
    protected void onStart() {
        super.onStart();
        lock.started();
    }

    @Override
    protected void onStop() {
        super.onStop();
        lock.stopped();
    }

    @Override
    protected void onResume() {
        super.onResume();
        lock.resumed();
        Reminder.clear(this); // the questions are here too
        Reminder.schedule(this);
        UsageJob.schedule(this);
        UpdateJob.schedule(this);
        UpdateJob.clear(this); // the page says it
        isInFront = true;
        readValues();
        tell("resume()"); // the permissions may have changed in the meantime
    }

    @Override
    protected void onPause() {
        super.onPause();
        isInFront = false;
    }

    @Override
    protected void onDestroy() {
        if (open == this) open = null;
        if (web != null) web.destroy();
        web = null;
        drive.close();
        update.close();
        feedback.close();
        super.onDestroy();
    }

    /**
     * The reminder was answered.
     *
     * @return false when there is no page to take the answers
     */
    static boolean tellAnswers() {
        if (open == null) return false;
        open.tell("answers()");
        return true;
    }

    /**
     * There is a new version.
     *
     * @return whether the user is looking at the page that says it
     */
    static boolean tellUpdate(String version) {
        if (open == null) return false;
        open.tell("update('new'," + JSONObject.quote(version) + ")");
        return open.isInFront;
    }

    /** Dark or light, or another language: the page asks for them again. */
    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        tell("resume()");
    }

    /** Health Connect can only be read once the app is really in front. */
    private void readValues() {
        if (reading) return;
        reading = true;
        new Thread(() -> {
            JSONObject how = new JSONObject();
            String found = Handoff.values(this, how);
            runOnUiThread(() -> {
                reading = false;
                values = found;
                report = how.toString();
                if (!found.isEmpty()) tell("resume()");
                tell("checked()");
            });
        }).start();
    }

    /** Calls the page, if it is there. */
    private void tell(String call) {
        if (web != null) web.evaluateJavascript("window.TrackerPage && TrackerPage." + call, null);
    }

    private void back() {
        if (web == null) return;
        if (lock.isLocked()) {
            moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript("Boolean(window.TrackerPage && TrackerPage.back())", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        tell("resume()");
        if (results.length == 0 || results[0] == PackageManager.PERMISSION_GRANTED) return;
        // After two refusals Android no longer asks: the only way left is its settings.
        if (!shouldShowRequestPermissionRationale(names[0])) {
            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_FILE && picked != null) {
            picked.onReceiveValue(result == RESULT_OK && data != null ? chosen(data) : null);
            picked = null;
        } else if (request == SAVE_FILE) {
            if (result == RESULT_OK && data != null) saveTo(data.getData());
            else {
                fileContent = null;
                fileName = null;
            }
        } else if (request == CHOOSE_ACCOUNT && accountFor != null) {
            DriveCopy.Answer answer = answerTo(accountFor);
            accountFor = null;
            String account = result == RESULT_OK && data != null ? data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME) : null;
            if (account == null) answer.give("signin", "");
            else drive.connect(this, account, answer);
        }
    }

    private DriveCopy.Answer answerTo(String id) {
        return (code, text) -> runOnUiThread(() ->
            tell("cloud(" + JSONObject.quote(id) + "," + JSONObject.quote(code) + "," + JSONObject.quote(text) + ")"));
    }

    private static Uri[] chosen(Intent data) {
        ClipData many = data.getClipData();
        if (many == null) return new Uri[] {data.getData()};
        Uri[] out = new Uri[many.getItemCount()];
        for (int i = 0; i < out.length; i++) out[i] = many.getItemAt(i).getUri();
        return out;
    }

    private void saveTo(Uri target) {
        boolean saved = false;
        if (fileContent != null) {
            try (OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
                out.write(fileContent);
                saved = true;
            } catch (IOException | RuntimeException e) {
                saved = false;
            }
        }
        Toast.makeText(this, saved ? R.string.file_saved : R.string.file_not_saved, Toast.LENGTH_LONG).show();
        if (saved) tell("saved(" + JSONObject.quote(fileName) + ")");
        else deleteEmpty(target);
        fileContent = null;
        fileName = null;
    }

    /** A file that was created but not written looks like a backup, and is not. */
    private void deleteEmpty(Uri file) {
        try {
            DocumentsContract.deleteDocument(getContentResolver(), file);
        } catch (FileNotFoundException | RuntimeException e) {
            Log.w("HabitTracker", "Not deleted", e);
        }
    }

    /** Links open in the browser; nothing else can take the place of the page, which can use the bridge. */
    private final class OnlyThisPage extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String scheme = String.valueOf(request.getUrl().getScheme());
            if (scheme.equals("https") || scheme.equals("tel")) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl()));
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(TrackerActivity.this, R.string.no_browser, Toast.LENGTH_LONG).show();
                }
            }
            return true;
        }

        /** Android may stop the page to free memory: the days are in the files, so it just starts again. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            frame.removeView(view);
            view.destroy();
            web = null;
            recreate();
            return true;
        }
    }

    private final class Dialogs extends WebChromeClient {
        @Override
        public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
            new AlertDialog.Builder(TrackerActivity.this).setMessage(message)
                .setPositiveButton(android.R.string.ok, null)
                .setOnDismissListener(dialog -> result.confirm()).show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
            boolean[] yes = {false};
            new AlertDialog.Builder(TrackerActivity.this).setMessage(message)
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(android.R.string.ok, (dialog, button) -> yes[0] = true)
                .setOnDismissListener(dialog -> {
                    if (yes[0]) result.confirm();
                    else result.cancel();
                }).show();
            return true;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (picked != null) picked.onReceiveValue(null);
            picked = callback;
            // Any type: file managers do not agree on what a .json file is, and the page checks the content.
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE), PICK_FILE);
            return true;
        }
    }

    /** What only the page that is shown can ask. */
    private final class Bridge extends PageBridge {
        Bridge() {
            super(TrackerActivity.this, store);
        }

        /** @param time HH:mm */
        @Override
        @JavascriptInterface
        public void setReminder(boolean on, String time) {
            super.setReminder(on, time);
            if (on) askForNotifications();
        }

        /** @param time HH:mm */
        @Override
        @JavascriptInterface
        public void setYesterday(boolean on, String time) {
            super.setYesterday(on, time);
            if (on) askForNotifications();
        }

        @Override
        @JavascriptInterface
        public String openDay() {
            String day = store.openDay();
            if (!day.isEmpty()) store.setOpenDay("");
            return day;
        }

        /** Whether to tell of new versions also when the app is closed. */
        @JavascriptInterface
        public void tellUpdates(boolean on) {
            store.setUpdatesOn(on);
            if (on) askForNotifications();
        }

        private void askForNotifications() {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
            runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFICATIONS));
        }

        /** Whether to ask for the fingerprint or the PIN before showing the days. The page is told how it went. */
        @JavascriptInterface
        public void setLock(boolean on) {
            runOnUiThread(() -> {
                if (!isDestroyed()) lock.change(on, () -> tell("resume()"));
            });
        }

        @Override
        @JavascriptInterface
        public String values() {
            return values;
        }

        @Override
        @JavascriptInterface
        public String report() {
            return report;
        }

        /** Looks for a new version, or installs it. The answer comes later, to TrackerPage.update(). */
        @JavascriptInterface
        public void update(boolean install) {
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                if (install) update.install();
                else update.look();
            });
        }

        /** Reads sleep, steps and the rest again; when there is something the page is told with resume(), and in any case with checked(). */
        @JavascriptInterface
        public void refresh() {
            runOnUiThread(TrackerActivity.this::readValues);
        }

        /** The copy in Google Drive. The answer comes later, with the same id, to TrackerPage.cloud(). */
        @JavascriptInterface
        public void cloud(String id, String what, String text) {
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                if (!what.equals("connect")) drive.ask(what, text, answerTo(id));
                else {
                    if (accountFor != null) answerTo(accountFor).give("signin", ""); // tapped twice
                    accountFor = id;
                    try {
                        startActivityForResult(DriveCopy.chooseAccount(), CHOOSE_ACCOUNT);
                    } catch (ActivityNotFoundException e) {
                        accountFor = null;
                        answerTo(id).give("error", String.valueOf(e.getMessage()));
                    }
                }
            });
        }

        @JavascriptInterface
        public void openSettings() {
            startActivity(new Intent(TrackerActivity.this, SettingsActivity.class).putExtra(SettingsActivity.ONLY_VALUES, true));
        }

        /** The colors chosen in the page, for the screens of Android too. Android remembers them. */
        @JavascriptInterface
        public void theme(String chosen) {
            getSystemService(UiModeManager.class).setApplicationNightMode(chosen.equals("dark") ? UiModeManager.MODE_NIGHT_YES
                : chosen.equals("light") ? UiModeManager.MODE_NIGHT_NO : UiModeManager.MODE_NIGHT_AUTO); // as the phone
        }

        /** The bars of the system take the colors of the page. */
        @Override
        @JavascriptInterface
        public void look(String theme) {
            boolean light = theme.equals("light");
            runOnUiThread(() -> {
                frame.setBackgroundColor(light ? 0xfff3f5f9 : 0xff1b202b);
                int bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                getWindow().getInsetsController().setSystemBarsAppearance(light ? bars : 0, bars);
            });
        }

        /** The user chooses where. `isCoded`: the content is in base64, because it is not a text. */
        @JavascriptInterface
        public void saveFile(String name, String type, String content, boolean isCoded) {
            byte[] bytes = isCoded ? Base64.decode(content, Base64.DEFAULT) : content.getBytes(StandardCharsets.UTF_8);
            runOnUiThread(() -> {
                fileName = name;
                fileContent = bytes;
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(type.split(";")[0]).putExtra(Intent.EXTRA_TITLE, name), SAVE_FILE);
            });
        }

        /** The user chooses the app that receives it. The content is in base64. */
        @JavascriptInterface
        public void shareFile(String name, String type, String content) {
            byte[] bytes = Base64.decode(content, Base64.DEFAULT);
            runOnUiThread(() -> {
                try {
                    startActivity(SharedFiles.send(TrackerActivity.this, name, type, bytes));
                } catch (IOException e) {
                    Log.w("HabitTracker", "Not sent", e);
                    Toast.makeText(TrackerActivity.this, R.string.file_not_saved, Toast.LENGTH_LONG).show();
                }
            });
        }

        /** @param name of the file, if it is saved as a PDF */
        @JavascriptInterface
        public void print(String name) {
            runOnUiThread(() -> {
                if (web != null) getSystemService(PrintManager.class).print(name, web.createPrintDocumentAdapter(name), null);
            });
        }

        /** Sends voluntary in-app feedback or check-in. The answer arrives at TrackerPage.feedback(). */
        @JavascriptInterface
        public void sendFeedback(String id, String payload) {
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                feedback.send(payload, code -> runOnUiThread(() ->
                    tell("feedback(" + JSONObject.quote(id) + "," + JSONObject.quote(code) + ")")));
            });
        }

        /** Sends optional anonymous daily active-user ping. The result arrives at TrackerPage.ping(). */
        @JavascriptInterface
        public void sendPing(String payload) {
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                feedback.sendPing(payload, code -> runOnUiThread(() -> tell("ping(" + code.isEmpty() + ")")));
            });
        }
    }
}
