package io.github.habittracker;

import android.app.LocaleManager;
import android.content.Context;
import android.content.res.Configuration;
import android.os.LocaleList;

final class Language {
    private Language() {}

    /** The same context, in the language chosen for the app: outside the screens Android may still use the one of the phone. */
    static Context of(Context context) {
        LocaleList chosen = context.getSystemService(LocaleManager.class).getApplicationLocales();
        if (chosen.isEmpty()) return context;
        Configuration configuration = new Configuration(context.getResources().getConfiguration());
        configuration.setLocales(chosen);
        return context.createConfigurationContext(configuration);
    }
}
