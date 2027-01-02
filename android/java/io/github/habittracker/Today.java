package io.github.habittracker;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** The habits and what is known of a day: what the page said the last time, and the answers given since then. */
final class Today {
    final List<String> ids = new ArrayList<>();
    final List<String> names = new ArrayList<>();
    /** Those the user wants to leave out: for them the good answer is that it did not happen. */
    final Set<String> toAvoid = new HashSet<>();
    /** Those with a goal of some days a week: the other days are days off. */
    final Set<String> rests = new HashSet<>();
    /** 1 done, -1 not done, 1 to 5 for the mood. What has no answer is not here. */
    final Map<String, Integer> values = new HashMap<>();

    /** Those answered with a scale, which only the page can ask. */
    private final Set<String> scales = new HashSet<>();
    private boolean usesMood;
    /** The user has said in the page to leave this day as it is. */
    private boolean isLeft;
    /** Something was logged by hand on that day, or on the one before it. */
    private boolean isRecent;

    private Today() {}

    /** @return null until the page of this version has been opened once */
    static Today read(Store store, String day) {
        Today today = new Today();
        try {
            JSONObject page = new JSONObject(store.ask());
            JSONObject before = page.optJSONObject("before"); // the page has already moved on to the next day
            JSONObject known = before != null && before.getString("day").equals(day) ? before : page;
            JSONArray habits = known.getJSONArray("habits");
            for (int i = 0; i < habits.length(); i++) {
                today.ids.add(habits.getJSONObject(i).getString("id"));
                today.names.add(habits.getJSONObject(i).getString("name"));
                if (habits.getJSONObject(i).optBoolean("avoid")) today.toAvoid.add(today.ids.get(i));
                if (habits.getJSONObject(i).optBoolean("rests")) today.rests.add(today.ids.get(i));
            }
            JSONArray scales = known.optJSONArray("scales");
            for (int i = 0; scales != null && i < scales.length(); i++) today.scales.add(scales.getString(i));
            today.usesMood = page.optBoolean("usesMood", true);
            today.isLeft = page.optString("leave").equals(day);
            String dayBefore = LocalDate.parse(day).minusDays(1).toString();
            JSONArray logged = page.optJSONArray("logged");
            for (int i = 0; logged != null && i < logged.length(); i++) {
                if (logged.getString(i).equals(day) || logged.getString(i).equals(dayBefore)) today.isRecent = true;
            }
            JSONObject values = known.getJSONObject("values");
            if (known.getString("day").equals(day)) {
                for (Iterator<String> it = values.keys(); it.hasNext(); ) {
                    String id = it.next();
                    today.values.put(id, values.getInt(id));
                }
            }
            JSONArray answers = new JSONArray(store.answers());
            for (int i = 0; i < answers.length(); i++) {
                JSONObject answer = answers.getJSONObject(i);
                if (answer.getString("day").equals(dayBefore) && answer.getInt("value") != 0) today.isRecent = true;
                if (!answer.getString("day").equals(day)) continue;
                if (answer.getInt("value") == 0) today.values.remove(answer.getString("what"));
                else {
                    today.values.put(answer.getString("what"), answer.getInt("value"));
                    today.isRecent = true;
                }
            }
        } catch (JSONException e) {
            return null;
        }
        return today;
    }

    /** The answer the user hopes to give. */
    int good(String id) {
        return toAvoid.contains(id) ? -1 : 1;
    }

    /** Nothing to ask about the mood: it has an answer, or the user never logs it. Only for a day that is over. */
    boolean isMoodSettled() {
        return !usesMood || values.containsKey(Questions.MOOD);
    }

    /**
     * Whether a day that is over is worth a question: something is missing, and the user was logging in those days. Who has
     * been away for longer is not chased: the page says the same, that there is no need to fill in the days missed.
     */
    boolean isUnfinished() {
        return isRecent && !isLeft && !(isMoodSettled() && left().isEmpty() && values.keySet().containsAll(scales));
    }

    /** The places of the habits without an answer. */
    List<Integer> left() {
        List<Integer> left = new ArrayList<>();
        for (int i = 0; i < ids.size(); i++) if (!values.containsKey(ids.get(i))) left.add(i);
        return left;
    }
}
