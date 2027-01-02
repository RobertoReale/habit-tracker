package io.github.habittracker;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.app.TimePickerDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.health.connect.HealthPermissions;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * What only Android can do: reminder, permissions, language and the address of a page on Google. It opens from the
 * settings of the page, or by holding the icon.
 */
public final class SettingsActivity extends Activity {
    /** From the page, which already has the reminder and the language: only what fills in by itself. */
    static final String ONLY_VALUES = "only_values";
    private static final int ASK_NOTIFICATIONS = 1;
    private static final int ASK_HEALTH = 2;
    private static final String[] HEALTH = {
        HealthPermissions.READ_SLEEP, HealthPermissions.READ_STEPS, HealthPermissions.READ_RESTING_HEART_RATE};
    private static final int[] HEALTH_NAMES = {R.string.health_sleep, R.string.health_steps, R.string.health_heart};
    private static final String ASKED_USAGE = "asked_usage";

    private Store store;
    private EditText page;
    private Button havePage;
    private Button usePage;
    private Switch reminder;
    private Button time;
    private TextView blocked;
    private Button unblock;
    private TextView healthState;
    private TextView usageState;
    private TextView usageHelp;
    private Button usageInfo;
    private Button apps;
    private Button forget;
    private boolean askedUsage;
    private boolean onlyValues;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        askedUsage = state != null && state.getBoolean(ASKED_USAGE);
        store = new Store(this);
        onlyValues = getIntent().getBooleanExtra(ONLY_VALUES, false);
        Ui ui = new Ui(this);
        ui.title(getString(onlyValues ? R.string.values_title : R.string.settings));
        if (!onlyValues) addReminder(ui);
        addValues(ui);
        if (!onlyValues) addLanguageAndPage(ui);
        ui.endCard();
        if (onlyValues) ui.button(getString(R.string.values_done), this::finish);
        else ui.button(getString(R.string.open), this::openTracker);
    }

    private void addReminder(Ui ui) {
        ui.heading(getString(R.string.reminder_heading));
        reminder = ui.toggle(getString(R.string.reminder_switch), on -> {
            if (on != store.reminderOn()) setReminder(on, store.hour(), store.minute()); // not when refresh() sets it
        });
        time = ui.button("", this::chooseTime);
        blocked = ui.text(getString(R.string.reminder_blocked));
        unblock = ui.button(getString(R.string.reminder_unblock), () -> openSettings(ASK_NOTIFICATIONS));
    }

    private void addValues(Ui ui) {
        ui.heading(getString(R.string.health_heading));
        ui.text(getString(R.string.health_text));
        healthState = ui.state("");
        ui.button(getString(R.string.health_allow), this::askHealth);

        ui.heading(getString(R.string.usage_heading));
        ui.text(getString(R.string.usage_text));
        usageState = ui.state("");
        ui.button(getString(R.string.usage_allow), () -> {
            askedUsage = true;
            startActivity(new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS));
        });
        usageHelp = ui.text(getString(R.string.usage_help));
        usageInfo = ui.button(getString(R.string.usage_info), this::openAppInfo);
        apps = ui.button("", this::chooseApps);
    }

    private void addLanguageAndPage(Ui ui) {
        ui.heading(getString(R.string.language_heading));
        ui.button(getString(R.string.language_choose), () -> startActivity(new Intent(Settings.ACTION_APP_LOCALE_SETTINGS,
            Uri.fromParts("package", getPackageName(), null))));

        ui.heading(getString(R.string.page_heading));
        ui.text(getString(R.string.page_text));
        // Few have one: the field appears only for those who ask for it.
        havePage = ui.button(getString(R.string.page_have), () -> showPageField(true));
        page = ui.field("https://script.google.com/macros/s/…/exec", store.page());
        page.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        usePage = ui.button(getString(R.string.page_use), this::usePage);
        forget = ui.button(getString(R.string.page_forget), this::forgetPage);
        showPageField(!store.page().isEmpty());
    }

    private void showPageField(boolean on) {
        havePage.setVisibility(on ? View.GONE : View.VISIBLE);
        page.setVisibility(on ? View.VISIBLE : View.GONE);
        usePage.setVisibility(on ? View.VISIBLE : View.GONE);
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putBoolean(ASKED_USAGE, askedUsage);
    }

    @Override
    protected void onResume() {
        super.onResume();
        refresh();
    }

    private void refresh() {
        if (!onlyValues) {
            reminder.setChecked(store.reminderOn());
            time.setText(getString(R.string.reminder_time, store.time()));
            boolean silent = store.reminderOn() && !getSystemService(NotificationManager.class).areNotificationsEnabled();
            blocked.setVisibility(silent ? View.VISIBLE : View.GONE);
            unblock.setVisibility(silent ? View.VISIBLE : View.GONE);
            forget.setVisibility(store.page().isEmpty() ? View.GONE : View.VISIBLE);
        }
        StringBuilder health = new StringBuilder();
        for (int i = 0; i < HEALTH.length; i++) {
            if (i > 0) health.append('\n');
            health.append(getString(HEALTH_NAMES[i])).append(": ").append(state(HealthReader.allowed(this, HEALTH[i])));
        }
        healthState.setText(health);
        boolean usage = UsageReader.allowed(this);
        usageState.setText(state(usage));
        int help = askedUsage && !usage ? View.VISIBLE : View.GONE;
        usageHelp.setVisibility(help);
        usageInfo.setVisibility(help);
        int count = store.apps().size();
        apps.setText(count == 0 ? getString(R.string.apps_none) : getString(R.string.apps_some, count));
    }

    /** Asks only for what is still missing; with nothing missing, opens the place where it can be taken back. */
    private void askHealth() {
        String[] missing = Arrays.stream(HEALTH).filter(p -> !HealthReader.allowed(this, p)).toArray(String[]::new);
        if (missing.length == 0) openSettings(ASK_HEALTH);
        else requestPermissions(missing, ASK_HEALTH);
    }

    private String state(boolean allowed) {
        return getString(allowed ? R.string.allowed : R.string.not_allowed);
    }

    private void usePage() {
        String url = page.getText().toString().trim();
        if (!Store.isPage(url)) {
            page.setError(getString(R.string.page_wrong));
            page.requestFocus();
            return;
        }
        if (!store.page().isEmpty() || !PageBridge.hasDays(this)) {
            startUsing(url);
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle(R.string.page_use_title)
            .setMessage(R.string.page_use_sure)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(R.string.page_use, (dialog, button) -> startUsing(url))
            .show();
    }

    private void startUsing(String url) {
        store.setPage(url);
        Widget.update(this);
        openTracker();
    }

    private void forgetPage() {
        askForgetPage(this, this::openTracker);
    }

    static void askForgetPage(Activity activity, Runnable done) {
        new AlertDialog.Builder(activity)
            .setMessage(R.string.page_forget_sure)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(android.R.string.ok, (dialog, button) -> {
                new Store(activity).setPage("");
                Widget.update(activity);
                done.run();
            })
            .show();
    }

    /** From scratch: the page used before must not stay below, where going back would show it again. */
    private void openTracker() {
        startActivity(new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        finish();
    }

    private void openAppInfo() {
        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
    }

    private void setReminder(boolean on, int hour, int minute) {
        store.setReminder(on, hour, minute);
        Reminder.schedule(this);
        refresh();
        if (on && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFICATIONS);
        }
    }

    /** Choosing a time also turns the reminder on: nobody picks one for a reminder they do not want. */
    private void chooseTime() {
        new TimePickerDialog(this, (view, hour, minute) -> setReminder(true, hour, minute),
            store.hour(), store.minute(), true).show();
    }

    private void chooseApps() {
        PackageManager packages = getPackageManager();
        Map<String, String> names = new HashMap<>();
        for (ResolveInfo app : packages.queryIntentActivities(
                new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
            if (!app.activityInfo.packageName.equals(getPackageName())) {
                names.put(app.activityInfo.packageName, app.loadLabel(packages).toString());
            }
        }
        List<String> ids = new ArrayList<>(names.keySet());
        ids.sort((a, b) -> names.get(a).compareToIgnoreCase(names.get(b)));
        Set<String> chosen = store.apps();
        CharSequence[] labels = new CharSequence[ids.size()];
        boolean[] checked = new boolean[ids.size()];
        for (int i = 0; i < ids.size(); i++) {
            labels[i] = names.get(ids.get(i));
            checked[i] = chosen.contains(ids.get(i));
        }
        new AlertDialog.Builder(this)
            .setTitle(R.string.apps_title)
            .setMultiChoiceItems(labels, checked, (dialog, i, on) -> checked[i] = on)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(android.R.string.ok, (dialog, button) -> {
                Set<String> picked = new HashSet<>();
                for (int i = 0; i < checked.length; i++) if (checked[i]) picked.add(ids.get(i));
                store.setApps(picked);
                refresh();
            })
            .show();
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] names, int[] results) {
        refresh();
        if (results.length == 0) return;
        for (int i = 0; i < results.length; i++) {
            if (results[i] == PackageManager.PERMISSION_GRANTED || shouldShowRequestPermissionRationale(names[i])) return;
        }
        openSettings(request); // after two refusals Android no longer asks: the only way left is its settings
    }

    private void openSettings(int request) {
        Intent settings = request == ASK_HEALTH
            ? new Intent("android.health.connect.action.HEALTH_HOME_SETTINGS") // no constant in the SDK
            : new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());

        try {
            startActivity(settings);
        } catch (RuntimeException e) {
            Toast.makeText(this, R.string.open_settings, Toast.LENGTH_LONG).show();
            openAppInfo();
        }
    }
}
