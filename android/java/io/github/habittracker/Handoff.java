package io.github.habittracker;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;

/**
 * The values of the last days, as the page reads them. A page on Google opens in the browser, where the user is
 * already signed in, with the values after the "#" of the address: this part is not sent to the server.
 */
final class Handoff {
    private static final int DAYS = 14;

    private Handoff() {}

    static Uri address(Context context) {
        return Uri.parse(new Store(context).page() + values(context));
    }

    /**
     * "#auto=" and the values of the last days, or nothing. Reads usage and Health Connect: call it off the
     * main thread, with the app in front.
     */
    static String values(Context context) {
        LocalDate from = LocalDate.now().minusDays(DAYS - 1);
        JSONObject days = new JSONObject();
        try {
            for (Map.Entry<LocalDate, Long> e : UsageReader.update(context).entrySet()) {
                if (!e.getKey().isBefore(from)) put(days, e.getKey(), "phone", round2(e.getValue() / 3_600_000.0));
            }
            for (Map.Entry<LocalDate, Double> e : HealthReader.nights(context, from).entrySet()) {
                put(days, e.getKey(), "sleep", round2(e.getValue()));
            }
            for (Map.Entry<LocalDate, Long> e : HealthReader.steps(context, from).entrySet()) {
                put(days, e.getKey(), "steps", e.getValue());
            }
            for (Map.Entry<LocalDate, Long> e : HealthReader.restingHeart(context, from).entrySet()) {
                put(days, e.getKey(), "heart", e.getValue());
            }
            if (days.length() == 0) return "";
            String json = new JSONObject().put("v", 1).put("days", days).toString();
            String encoded = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(json.getBytes(StandardCharsets.UTF_8));
            return "#auto=" + encoded;
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A browser tab without address bar buttons, where the browser supports it; a normal tab otherwise. */
    static Intent intent(Context context, Uri address) {
        Bundle session = new Bundle();
        session.putBinder("android.support.customtabs.extra.SESSION", null);
        Bundle settings = new Bundle();
        settings.putString("android.support.customtabs.customaction.MENU_ITEM_TITLE", context.getString(R.string.app_settings));
        settings.putParcelable("android.support.customtabs.customaction.PENDING_INTENT", PendingIntent.getActivity(context, 1,
            new Intent(context, SettingsActivity.class), PendingIntent.FLAG_IMMUTABLE));
        return new Intent(Intent.ACTION_VIEW, address)
            .putExtras(session)
            .putExtra("android.support.customtabs.extra.MENU_ITEMS", new ArrayList<>(List.of(settings)))
            .putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", context.getColor(R.color.background));
    }

    private static void put(JSONObject days, LocalDate day, String name, Object value) throws JSONException {
        JSONObject values = days.optJSONObject(day.toString());
        if (values == null) days.put(day.toString(), values = new JSONObject());
        values.put(name, value);
    }

    private static double round2(double n) {
        return Math.round(n * 100) / 100.0;
    }
}
