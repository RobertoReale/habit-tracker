package io.github.habittracker;

import android.Manifest;
import android.accounts.AccountManager;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.LocaleManager;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.health.connect.HealthPermissions;
import android.net.Uri;
import android.os.Bundle;
import android.os.LocaleList;
import android.print.PrintManager;
import android.provider.DocumentsContract;
import android.provider.Settings;
import android.util.AtomicFile;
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

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalTime;
import java.util.Locale;

/**
 * The tracker itself: the page packed in the app, whose days are saved in the app's private files. The page
 * has no network, and talks with the app through {@link Bridge}; only {@link DriveCopy} reaches Google, and only
 * {@link Update} the page of the releases.
 */
public final class TrackerActivity extends Activity {
    private static final String PAGE = "file:///android_asset/tracker.html";
    private static final int ASK_NOTIFICATIONS = 1;
    private static final int PICK_FILE = 2;
    private static final int SAVE_FILE = 3;
    private static final int CHOOSE_ACCOUNT = 4;

    private Store store;
    private DriveCopy drive;
    private Update update;
    private String accountFor;
    private FrameLayout frame;
    private WebView web;
    private ValueCallback<Uri[]> picked;
    private String fileName;
    private String fileContent;
    private volatile String values = "";
    private boolean reading;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        store = new Store(this);
        drive = new DriveCopy(this, store);
        update = new Update(this, (what, text) -> runOnUiThread(() ->
            tell("update(" + JSONObject.quote(what) + "," + JSONObject.quote(text) + ")")));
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
        setContentView(frame);
        web.loadUrl(PAGE);
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    }

    @Override
    protected void onResume() {
        super.onResume();
        Reminder.schedule(this);
        UsageJob.schedule(this);
        readValues();
        tell("resume()"); // the permissions may have changed in the meantime
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        web = null;
        drive.close();
        update.close();
        super.onDestroy();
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
            String found = Handoff.values(this);
            runOnUiThread(() -> {
                reading = false;
                values = found;
                if (!found.isEmpty()) tell("resume()");
            });
        }).start();
    }

    /** Calls the page, if it is there. */
    private void tell(String call) {
        if (web != null) web.evaluateJavascript("window.TrackerPage && TrackerPage." + call, null);
    }

    private void back() {
        if (web == null) return;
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
        } else if (request == SAVE_FILE && result == RESULT_OK && data != null) {
            saveTo(data.getData());
        } else if (request == CHOOSE_ACCOUNT && accountFor != null) {
            DriveCopy.Answer answer = answerTo(accountFor);
            accountFor = null;
            String account = result == RESULT_OK && data != null ? data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME) : null;
            if (account == null) answer.give("signin", "");
            else drive.connect(account, answer);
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
                out.write(fileContent.getBytes(StandardCharsets.UTF_8));
                saved = true;
            } catch (IOException | RuntimeException e) {
                saved = false;
            }
        }
        Toast.makeText(this, saved ? R.string.file_saved : R.string.file_not_saved, Toast.LENGTH_LONG).show();
        if (saved) tell("saved(" + JSONObject.quote(fileName) + ")");
        else deleteEmpty(target);
        fileContent = null;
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

    private static File fileOf(Context context, String key) {
        return new File(context.getDir("days", MODE_PRIVATE), key + ".json");
    }

    /** Whether the page of the app has already been used. The name is LOCAL_DB_KEY of storage-adapter.js. */
    static boolean hasDays(Context context) {
        return fileOf(context, "tracker_local_db_v2").exists();
    }

    /** What the page can ask to the app. These methods do not run on the main thread. */
    private final class Bridge {
        private AtomicFile file(String key) {
            if (!key.matches("tracker_[a-z0-9_]+")) throw new IllegalArgumentException(key);
            return new AtomicFile(fileOf(TrackerActivity.this, key));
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
            LocaleManager locales = getSystemService(LocaleManager.class);
            JSONArray languages = new JSONArray();
            LocaleList system = locales.getSystemLocales();
            for (int i = 0; i < system.size(); i++) languages.put(system.get(i).toLanguageTag());
            int night = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
            return new JSONObject()
                .put("languages", languages)
                .put("language", locales.getApplicationLocales().toLanguageTags()) // "" when it is the one of the phone
                .put("dark", night == Configuration.UI_MODE_NIGHT_YES)
                .put("reminder", new JSONObject()
                    .put("on", store.reminderOn())
                    .put("time", store.time())
                    .put("blocked", !getSystemService(NotificationManager.class).areNotificationsEnabled()))
                .put("health", new JSONObject()
                    .put("sleep", HealthReader.allowed(TrackerActivity.this, HealthPermissions.READ_SLEEP))
                    .put("steps", HealthReader.allowed(TrackerActivity.this, HealthPermissions.READ_STEPS))
                    .put("heart", HealthReader.allowed(TrackerActivity.this, HealthPermissions.READ_RESTING_HEART_RATE)))
                .put("usage", UsageReader.allowed(TrackerActivity.this) && !store.apps().isEmpty())
                .toString();
        }

        /** @param time HH:mm */
        @JavascriptInterface
        public void setReminder(boolean on, String time) {
            LocalTime at = LocalTime.parse(time);
            store.setReminder(on, at.getHour(), at.getMinute());
            Reminder.schedule(TrackerActivity.this);
            if (on && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFICATIONS));
            }
        }

        /** The day already filled in, or "": its reminder is not needed. */
        @JavascriptInterface
        public void logged(String day) {
            store.setLogged(day);
        }

        @JavascriptInterface
        public String values() {
            return values;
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

        /** Reads sleep, steps and the rest again; when there is something the page is told with resume(). */
        @JavascriptInterface
        public void refresh() {
            runOnUiThread(TrackerActivity.this::readValues);
        }

        /** The copy in Google Drive. The answer comes later, with the same id, to TrackerPage.cloud(). */
        @JavascriptInterface
        public void cloud(String id, String what, String text) {
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                if (what.equals("read")) drive.read(answerTo(id));
                else if (what.equals("write")) drive.write(text, answerTo(id));
                else if (what.equals("changed")) drive.changed(answerTo(id));
                else if (what.equals("disconnect")) drive.disconnect(answerTo(id));
                else if (what.equals("connect")) {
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
            startActivity(new Intent(TrackerActivity.this, SettingsActivity.class));
        }

        /** The language chosen in the page, for the screens and the notification of the app. Empty: like the phone. */
        @JavascriptInterface
        public void language(String tag) {
            getSystemService(LocaleManager.class).setApplicationLocales(
                tag.isEmpty() ? LocaleList.getEmptyLocaleList() : new LocaleList(Locale.forLanguageTag(tag)));
        }

        /** The bars of the system take the colors of the page. */
        @JavascriptInterface
        public void look(String theme) {
            boolean light = theme.equals("light");
            runOnUiThread(() -> {
                frame.setBackgroundColor(light ? 0xfff3f5f9 : 0xff1b202b);
                int bars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                getWindow().getInsetsController().setSystemBarsAppearance(light ? bars : 0, bars);
            });
        }

        @JavascriptInterface
        public void saveFile(String name, String type, String content) {
            runOnUiThread(() -> {
                fileName = name;
                fileContent = content;
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(type.split(";")[0]).putExtra(Intent.EXTRA_TITLE, name), SAVE_FILE);
            });
        }

        @JavascriptInterface
        public void print() {
            runOnUiThread(() -> {
                String title = getString(R.string.app_name);
                getSystemService(PrintManager.class).print(title, web.createPrintDocumentAdapter(title), null);
            });
        }
    }
}
