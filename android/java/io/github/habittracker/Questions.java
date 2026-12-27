package io.github.habittracker;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * The reminder asks one thing at a time, the mood and then each habit, and is answered without opening the app.
 * The answers wait in {@link Store}: only the page writes the days, see {@link AnswersJob}.
 */
public final class Questions extends BroadcastReceiver {
    static final String MOOD = "mood";
    static final int[] FACES = {R.id.mood_1, R.id.mood_2, R.id.mood_3, R.id.mood_4, R.id.mood_5};
    /** Buttons that are not a value. */
    private static final int SKIP = 100;
    private static final int ALL_DONE = 101;
    private static final int LATER = 102;

    @Override
    public void onReceive(Context received, Intent intent) {
        Context context = Language.of(received);
        String day = intent.getStringExtra("day");
        String what = intent.getStringExtra("what");
        int value = intent.getIntExtra("value", SKIP);
        Store store = new Store(context);
        if (value == LATER) {
            Reminder.later(context, day);
            return;
        }
        if (value == ALL_DONE) {
            Today today = Today.read(store, day);
            if (today != null) for (int i : today.left()) store.addAnswer(day, today.ids.get(i), today.good(today.ids.get(i)));
            what = ""; // the mood may still be there to ask
        } else if (value != SKIP) {
            store.addAnswer(day, what, value);
        }
        if (value != SKIP) {
            AnswersJob.start(context, store);
            Widget.update(context);
        }
        if (!ask(context, store, day, what)) {
            Reminder.notify(context, Reminder.builder(context)
                .setContentTitle(context.getString(R.string.questions_done))
                .setContentText(context.getString(R.string.questions_done_text))
                .setTimeoutAfter(8000));
        }
    }

    /** Whether everything that can be asked has an answer. */
    static boolean allAnswered(Store store, String day) {
        Today today = Today.read(store, day);
        return today != null && today.values.containsKey(MOOD) && today.left().isEmpty();
    }

    /**
     * Shows the question after `last`.
     *
     * @return false when there are no more
     */
    static boolean ask(Context context, Store store, String day, String last) {
        Today today = Today.read(store, day);
        if (today == null) return false;
        List<String> all = new ArrayList<>(today.ids);
        all.add(0, MOOD);
        Set<String> done = new HashSet<>(today.values.keySet());
        int next = NextQuestion.after(all, done, last);
        if (next < 0) return false;
        int left = today.left().size();
        int allDone = today.toAvoid.isEmpty() ? R.string.questions_all_done : R.string.questions_all_planned;
        Notification.Builder question = Reminder.builder(context);
        if (next == 0) {
            question.setContentTitle(context.getString(R.string.questions_mood))
                .setStyle(new Notification.DecoratedCustomViewStyle())
                .setCustomContentView(faces(context, R.layout.mood, day))
                .setCustomBigContentView(faces(context, R.layout.mood_big, day));
            if (left > 0) question.addAction(button(context, allDone, day, MOOD, ALL_DONE));
            else if (!today.ids.isEmpty()) question.setSubText(context.getString(R.string.questions_habits_ok));
            question.addAction(button(context, R.string.questions_later, day, MOOD, LATER));
        } else {
            String id = all.get(next);
            boolean first = last.isEmpty() || last.equals(MOOD);
            boolean avoid = today.toAvoid.contains(id);
            question.setContentTitle(today.names.get(next - 1))
                .setContentText(context.getString(avoid ? R.string.questions_count_avoid : R.string.questions_count, next, today.ids.size()))
                .addAction(button(context, avoid ? R.string.questions_avoided : R.string.questions_yes, day, id, today.good(id)))
                .addAction(button(context, avoid ? R.string.questions_happened : R.string.questions_no, day, id, -today.good(id)))
                .addAction(first && left > 1 ? button(context, allDone, day, id, ALL_DONE)
                    : button(context, R.string.questions_skip, day, id, SKIP));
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
