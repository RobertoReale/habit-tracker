package io.github.habittracker;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.TimePickerDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.health.connect.HealthConnectManager;
import android.health.connect.HealthPermissions;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** The first screen; later, long-press the icon and choose Settings. */
public final class SettingsActivity extends Activity {
    private static final int ASK_NOTIFICATIONS = 1;
    private static final int ASK_HEALTH = 2;
    private static final String[] HEALTH = {HealthPermissions.READ_SLEEP, HealthPermissions.READ_STEPS};

    private Store store;
    private EditText page;
    private Button reminder;
    private TextView usageState;
    private Button apps;
    private TextView healthState;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        store = new Store(this);
        Ui ui = new Ui(this);
        ui.title(getString(R.string.app_name));

        ui.heading(getString(R.string.page_heading));
        ui.text(getString(R.string.page_text));
        page = ui.field("https://script.google.com/macros/s/…/exec", store.page());
        page.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);

        ui.heading(getString(R.string.reminder_heading));
        reminder = ui.button("", this::changeReminder);

        ui.heading(getString(R.string.usage_heading));
        usageState = ui.text("");
        ui.button(getString(R.string.usage_allow), () -> startActivity(
            new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)));
        apps = ui.button("", this::chooseApps);

        ui.heading(getString(R.string.health_heading));
        healthState = ui.text("");
        ui.button(getString(R.string.health_allow), () -> requestPermissions(HEALTH, ASK_HEALTH));

        ui.heading(getString(R.string.done_heading));
        ui.text(getString(R.string.done_text));
        ui.button(getString(R.string.open), this::openTracker);
    }

    @Override
    protected void onResume() {
        super.onResume();
        refresh();
    }

    @Override
    protected void onPause() {
        super.onPause();
        savePage();
    }

    private void refresh() {
        reminder.setText(store.reminderOn()
            ? getString(R.string.reminder_on, time()) : getString(R.string.reminder_off));
        usageState.setText(getString(R.string.usage_text) + "\n" + state(UsageReader.allowed(this)));
        int count = store.apps().size();
        apps.setText(count == 0 ? getString(R.string.apps_none) : getString(R.string.apps_some, count));
        healthState.setText(getString(R.string.health_text)
            + "\n" + getString(R.string.health_sleep) + ": " + state(HealthReader.allowed(this, HEALTH[0]))
            + "\n" + getString(R.string.health_steps) + ": " + state(HealthReader.allowed(this, HEALTH[1])));
    }

    private String state(boolean allowed) {
        return getString(allowed ? R.string.allowed : R.string.not_allowed);
    }

    private String time() {
        return String.format(Locale.ROOT, "%02d:%02d", store.hour(), store.minute());
    }

    private boolean savePage() {
        String url = page.getText().toString().trim();
        if (!Store.isPage(url)) return false;
        store.setPage(url);
        return true;
    }

    private void openTracker() {
        if (!savePage()) {
            page.setError(getString(R.string.page_wrong));
            page.requestFocus();
            return;
        }
        startActivity(new Intent(this, MainActivity.class));
        finish();
    }

    private void changeReminder() {
        if (store.reminderOn()) {
            store.setReminder(false, store.hour(), store.minute());
            Reminder.schedule(this);
            refresh();
            return;
        }
        new TimePickerDialog(this, (view, hour, minute) -> {
            store.setReminder(true, hour, minute);
            Reminder.schedule(this);
            refresh();
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFICATIONS);
            }
        }, store.hour(), store.minute(), true).show();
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
        boolean granted = false;
        for (int r : results) granted |= r == PackageManager.PERMISSION_GRANTED;
        if (granted || results.length == 0) return;
        // After two refusals Android no longer asks: the only way left is its settings.
        Intent settings = request == ASK_HEALTH
            ? new Intent(HealthConnectManager.ACTION_MANAGE_HEALTH_PERMISSIONS)
                .putExtra(Intent.EXTRA_PACKAGE_NAME, getPackageName())
            : new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        if (shouldShowRequestPermissionRationale(names[0])) return;
        try {
            startActivity(settings);
        } catch (RuntimeException e) {
            Toast.makeText(this, R.string.open_settings, Toast.LENGTH_LONG).show();
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", getPackageName(), null)));
        }
    }
}
