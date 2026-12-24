package io.github.habittracker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

/** The icon and the reminder open the tracker straight away; the first time, the settings. */
public final class MainActivity extends Activity {
    private boolean busy;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        new Ui(this).text(getString(R.string.opening));
    }

    /** Health Connect can only be read once the app is really in front. */
    @Override
    protected void onResume() {
        super.onResume();
        if (busy) return;
        busy = true;
        if (new Store(this).page().isEmpty()) {
            startActivity(new Intent(this, SettingsActivity.class));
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

    private void open(Uri address) {
        if (isDestroyed()) return;
        try {
            startActivity(Handoff.intent(address));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
