package io.github.habittracker;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

import java.util.function.Consumer;

/** A scrolling column of texts, buttons, switches and fields. Each heading starts a card, as in the page. */
final class Ui {
    private final Activity activity;
    private final LinearLayout column;
    private LinearLayout card;

    Ui(Activity activity) {
        this.activity = activity;
        column = new LinearLayout(activity);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(dp(14), dp(12), dp(14), dp(24));
        card = column;
        ScrollView scroll = new ScrollView(activity);
        scroll.addView(column);
        scroll.setOnApplyWindowInsetsListener((v, all) -> {
            Insets in = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(in.left, in.top, in.right, in.bottom);
            return WindowInsets.CONSUMED;
        });
        activity.setContentView(scroll);
    }

    TextView title(String text) {
        TextView view = state(text);
        view.setTextSize(24);
        view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setAccessibilityHeading(true);
        return view;
    }

    TextView heading(String text) {
        card = new LinearLayout(activity);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(16), dp(10), dp(16), dp(12));
        card.setBackground(box(R.color.surface, 0, 18));
        column.addView(card, below(dp(12)));
        TextView view = state(text);
        view.setTextSize(17);
        view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setAccessibilityHeading(true);
        return view;
    }

    /** What follows is below the cards. */
    void endCard() {
        card = column;
    }

    /** An explanation. */
    TextView text(String text) {
        TextView view = state(text);
        view.setTextSize(14);
        view.setTextColor(activity.getColor(R.color.muted));
        return view;
    }

    /** Something to read at a glance. */
    TextView state(String text) {
        TextView view = new TextView(activity);
        view.setText(text);
        view.setTextSize(15);
        view.setTextColor(activity.getColor(R.color.text));
        view.setLineSpacing(dp(3), 1);
        view.setPadding(0, dp(6), 0, dp(6));
        return add(view, 0);
    }

    Button button(String text, Runnable action) {
        Button view = new Button(activity);
        view.setText(text);
        view.setAllCaps(false);
        view.setTextColor(activity.getColor(R.color.accent));
        view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setStateListAnimator(null); // flat
        view.setBackground(new RippleDrawable(ColorStateList.valueOf(activity.getColor(R.color.border)),
            box(R.color.button, R.color.border, 12), null));
        view.setMinHeight(dp(48));
        view.setOnClickListener(v -> action.run());
        return add(view, dp(8));
    }

    Switch toggle(String text, Consumer<Boolean> action) {
        Switch view = new Switch(activity);
        view.setText(text);
        view.setTextSize(15);
        view.setMinHeight(dp(48));
        view.setOnCheckedChangeListener((v, on) -> action.accept(on));
        return add(view, 0);
    }

    EditText field(String hint, String value) {
        EditText view = new EditText(activity);
        view.setHint(hint);
        view.setText(value);
        view.setTextSize(14);
        return add(view, 0);
    }

    private <T extends View> T add(T view, int space) {
        card.addView(view, below(space));
        return view;
    }

    private static LinearLayout.LayoutParams below(int space) {
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        place.topMargin = space;
        return place;
    }

    private GradientDrawable box(int color, int border, int radius) {
        GradientDrawable box = new GradientDrawable();
        box.setColor(activity.getColor(color));
        box.setCornerRadius(dp(radius));
        if (border != 0) box.setStroke(dp(1), activity.getColor(border));
        return box;
    }

    private int dp(int n) {
        return Math.round(n * activity.getResources().getDisplayMetrics().density);
    }
}
