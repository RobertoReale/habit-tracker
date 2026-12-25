package io.github.habittracker;

import android.app.Activity;
import android.graphics.Insets;
import android.graphics.Typeface;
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

/** A single scrolling column of texts, buttons, switches and fields. */
final class Ui {
    private final Activity activity;
    private final LinearLayout column;

    Ui(Activity activity) {
        this.activity = activity;
        column = new LinearLayout(activity);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(dp(20), dp(12), dp(20), dp(24));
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
        TextView view = text(text);
        view.setTextSize(24);
        view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setAccessibilityHeading(true);
        return view;
    }

    TextView heading(String text) {
        TextView view = text(text);
        view.setTextSize(17);
        view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setPadding(0, dp(22), 0, 0);
        view.setAccessibilityHeading(true);
        return view;
    }

    TextView text(String text) {
        TextView view = new TextView(activity);
        view.setText(text);
        view.setTextSize(15);
        view.setTextColor(activity.getColor(R.color.text));
        view.setLineSpacing(dp(3), 1);
        view.setPadding(0, dp(6), 0, dp(6));
        return add(view);
    }

    Button button(String text, Runnable action) {
        Button view = new Button(activity);
        view.setText(text);
        view.setAllCaps(false);
        view.setMinHeight(dp(48));
        view.setOnClickListener(v -> action.run());
        return add(view);
    }

    Switch toggle(String text, Consumer<Boolean> action) {
        Switch view = new Switch(activity);
        view.setText(text);
        view.setTextSize(15);
        view.setMinHeight(dp(48));
        view.setOnClickListener(v -> action.accept(view.isChecked()));
        return add(view);
    }

    EditText field(String hint, String value) {
        EditText view = new EditText(activity);
        view.setHint(hint);
        view.setText(value);
        view.setTextSize(14);
        return add(view);
    }

    private <T extends View> T add(T view) {
        column.addView(view, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return view;
    }

    private int dp(int n) {
        return Math.round(n * activity.getResources().getDisplayMetrics().density);
    }
}
