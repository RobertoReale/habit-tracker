package io.github.habittracker;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The reminder asks one thing at a time, the mood and then each habit, and is answered without opening the app.
 * The answers wait in {@link Store}: only the page writes the days, see {@link AnswersJob}.
 */
public final class Questions extends BroadcastReceiver {
    private static final String MOOD = "mood";
    private static final int[] FACES = {R.id.mood_1, R.id.mood_2, R.id.mood_3, R.id.mood_4, R.id.mood_5};
    private static final int SKIP = 0;

    @Override
    public void onReceive(Context context, Intent intent) {
        String day = intent.getStringExtra("day");
        String what = intent.getStringExtra("what");
        int value = intent.getIntExtra("value", SKIP);
        Store store = new Store(context);
        if (value != SKIP) {
            store.addAnswer(day, what, value);
            AnswersJob.start(context, store);
        }
        if (!ask(context, store, day, what)) {
            Reminder.notify(context, Reminder.builder(context)
                .setContentTitle(context.getString(R.string.questions_done))
                .setContentText(context.getString(R.string.questions_done_text))
                .setTimeoutAfter(8000));
        }
    }

    /**
     * Shows the question after `last`.
     *
     * @return false when there are no more
     */
    static boolean ask(Context context, Store store, String day, String last) {
        List<String> ids = new ArrayList<>();
        List<String> names = new ArrayList<>();
        Set<String> done = new HashSet<>();
        try {
            // Nothing here until the page of this version has been opened once.
            JSONObject known = new JSONObject(store.ask());
            JSONArray habits = known.getJSONArray("habits");
            ids.add(MOOD);
            names.add("");
            for (int i = 0; i < habits.length(); i++) {
                ids.add(habits.getJSONObject(i).getString("id"));
                names.add(habits.getJSONObject(i).getString("name"));
            }
            if (known.getString("day").equals(day)) {
                JSONArray before = known.getJSONArray("done");
                for (int i = 0; i < before.length(); i++) done.add(before.getString(i));
            }
            JSONArray answers = new JSONArray(store.answers());
            for (int i = 0; i < answers.length(); i++) {
                if (answers.getJSONObject(i).getString("day").equals(day)) done.add(answers.getJSONObject(i).getString("what"));
            }
        } catch (JSONException e) {
            return false;
        }
        int next = NextQuestion.after(ids, done, last);
        if (next < 0) return false;
        Notification.Builder question = Reminder.builder(context);
        if (ids.get(next).equals(MOOD)) {
            question.setContentTitle(context.getString(R.string.questions_mood))
                .setStyle(new Notification.DecoratedCustomViewStyle())
                .setCustomContentView(faces(context, R.layout.mood, day))
                .setCustomBigContentView(faces(context, R.layout.mood_big, day));
        } else {
            question.setContentTitle(names.get(next))
                .setContentText(context.getString(R.string.questions_count, next, ids.size() - 1))
                .addAction(button(context, R.string.questions_yes, day, ids.get(next), 1))
                .addAction(button(context, R.string.questions_no, day, ids.get(next), -1))
                .addAction(button(context, R.string.questions_skip, day, ids.get(next), SKIP));
        }
        Reminder.notify(context, question);
        return true;
    }

    private static RemoteViews faces(Context context, int layout, String day) {
        RemoteViews view = new RemoteViews(context.getPackageName(), layout);
        for (int i = 0; i < FACES.length; i++) view.setOnClickPendingIntent(FACES[i], answer(context, day, MOOD, i + 1));
        return view;
    }

    private static Notification.Action button(Context context, int label, String day, String what, int value) {
        return new Notification.Action.Builder(null, context.getString(label), answer(context, day, what, value)).build();
    }

    private static PendingIntent answer(Context context, String day, String what, int value) {
        // Android keeps one of these for each address: without it all the buttons would give the same answer.
        Uri address = new Uri.Builder().scheme("answer").appendPath(day).appendPath(what).appendPath(String.valueOf(value)).build();
        return PendingIntent.getBroadcast(context, 0,
            new Intent(context, Questions.class).setData(address).addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
                .putExtra("day", day).putExtra("what", what).putExtra("value", value),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
