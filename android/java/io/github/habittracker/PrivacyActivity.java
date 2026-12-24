package io.github.habittracker;

import android.app.Activity;
import android.os.Bundle;

/** Opened by Health Connect when the user asks how the app uses the data. */
public final class PrivacyActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Ui ui = new Ui(this);
        ui.title(getString(R.string.privacy_title));
        ui.text(getString(R.string.privacy_text));
    }
}
