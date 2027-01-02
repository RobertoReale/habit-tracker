package io.github.habittracker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/**
 * The icon and the reminder come here: the tracker is the page packed in the app or, if the user has set its
 * address, the one on Google.
 *
 * The one on Google opens in a browser tab and this activity stays below: being singleTask, another tap on
 * the icon closes that tab and comes back here with a new intent, so the page always gets fresh values. Going
 * back from the tab shows here where to go from there: without it, there would be no visible way to the settings.
 */
public final class MainActivity extends Activity {
    /** From the question about yesterday: the day the page has to show. */
    static final String DAY = "day";
    private static final String OPENED = "opened";

    private boolean busy;
    private boolean opened;
    private boolean inFront;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        opened = state != null && state.getBoolean(OPENED);
        if (state == null) takeDay(getIntent());
        if (!new Store(this).page().isEmpty()) new Ui(this).text(getString(R.string.opening));
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putBoolean(OPENED, opened);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        opened = false;
        takeDay(intent);
    }

    private void takeDay(Intent intent) {
        // Opened again from the recent apps, Android gives the same intent: that day is no longer what the user wants.
        boolean isOld = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        String day = isOld ? null : intent.getStringExtra(DAY);
        new Store(this).setOpenDay(day == null ? "" : day);
    }

    /** Health Connect can only be read once the app is really in front. */
    @Override
    protected void onResume() {
        super.onResume();
        inFront = true;
        if (opened && !new Store(this).page().isEmpty()) {
            showChoices();
            return;
        }
        openTracker();
    }

    private void showChoices() {
        Ui ui = new Ui(this);
        ui.title(getString(R.string.app_name));
        ui.heading(getString(R.string.page_on_google));
        ui.text(getString(R.string.page_on_google_text));
        ui.button(getString(R.string.open), this::openTracker);
        ui.button(getString(R.string.settings), () -> startActivity(new Intent(this, SettingsActivity.class)));
        ui.button(getString(R.string.page_forget), () -> SettingsActivity.askForgetPage(this, this::openTracker));
    }

    private void openTracker() {
        if (busy) return;
        busy = true;
        if (new Store(this).page().isEmpty()) {
            startActivity(new Intent(this, TrackerActivity.class));
            finish();
            return;
        }
        Reminder.schedule(this);
        UsageJob.schedule(this);
        new Thread(() -> {
            Uri address = Handoff.address(this);
            runOnUiThread(() -> open(address));
        }).start();
    }

    @Override
    protected void onPause() {
        super.onPause();
        inFront = false;
    }

    private void open(Uri address) {
        busy = false;
        if (isDestroyed() || !inFront) return; // left in the meantime: it starts again on the way back
        try {
            startActivity(Handoff.intent(this, address));
            opened = true;
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
            finish();
        }
    }
}
