package io.github.habittracker;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Base64;
import java.util.Map;

/**
 * Opens the user's private page in the browser, where they are already signed in, with the values of the
 * last days after the "#" of the address. This part of an address is not sent to the server.
 */
final class Handoff {
    private static final int DAYS = 14;

    private Handoff() {}

    /** Reads usage and Health Connect: call it off the main thread, with the app in front. */
    static Uri address(Context context) {
        Store store = new Store(context);
        LocalDate from = LocalDate.now().minusDays(DAYS - 1);
        JSONObject days = new JSONObject();
        try {
            UsageReader.update(context);
            if (UsageReader.allowed(context) && !store.apps().isEmpty()) {
                for (Map.Entry<LocalDate, Long> e : store.usage().entrySet()) {
                    if (!e.getKey().isBefore(from)) put(days, e.getKey(), "phone", round2(e.getValue() / 3_600_000.0));
                }
            }
            for (Map.Entry<LocalDate, Double> e : HealthReader.nights(context, from).entrySet()) {
                put(days, e.getKey(), "sleep", round2(e.getValue()));
            }
            for (Map.Entry<LocalDate, Long> e : HealthReader.steps(context, from).entrySet()) {
                put(days, e.getKey(), "steps", e.getValue());
            }
            if (days.length() == 0) return Uri.parse(store.page());
            String json = new JSONObject().put("v", 1).put("days", days).toString();
            String encoded = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(json.getBytes(StandardCharsets.UTF_8));
            return Uri.parse(store.page() + "#auto=" + encoded);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A browser tab without address bar buttons, where the browser supports it; a normal tab otherwise. */
    static Intent intent(Uri address) {
        Bundle session = new Bundle();
        session.putBinder("android.support.customtabs.extra.SESSION", null);
        return new Intent(Intent.ACTION_VIEW, address)
            .putExtras(session)
            .putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", 0xff0f1117);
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
