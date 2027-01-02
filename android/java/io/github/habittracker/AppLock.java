package io.github.habittracker;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.biometrics.BiometricManager.Authenticators;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Hides the page until the phone recognises its owner, if the user wants it: when the app opens, and when it comes
 * back after more than a minute. It keeps the days from who has the phone in hand; it does not encrypt them.
 */
final class AppLock {
    private static final long AWAY = 60_000;

    private final Activity activity;
    private final Store store;
    private final View page;
    private final View cover;
    private boolean locked;
    private boolean asking;
    /** Asked by itself once: after a refusal it waits for the button, or going back would never leave the question. */
    private boolean asked;
    private long left;

    AppLock(Activity activity, Store store, FrameLayout frame, View page) {
        this.activity = activity;
        this.store = store;
        this.page = page;
        cover = cover();
        frame.addView(cover);
        show(store.lockOn() && isPossible(activity));
        activity.setRecentsScreenshotEnabled(!store.lockOn());
    }

    /** Without a PIN or a fingerprint there is nothing to ask. */
    static boolean isPossible(Context context) {
        return context.getSystemService(KeyguardManager.class).isDeviceSecure();
    }

    boolean isLocked() {
        return locked;
    }

    void started() {
        boolean wasAway = left > 0 && SystemClock.elapsedRealtime() - left > AWAY;
        if (!locked && !asking && wasAway && store.lockOn() && isPossible(activity)) show(true);
    }

    void resumed() {
        if (locked && !isPossible(activity)) show(false); // the lock of the phone was removed in the meantime
        if (locked && !asked) ask();
    }

    void stopped() {
        left = SystemClock.elapsedRealtime();
    }

    /** Turning it on or off asks first: only who can open the lock decides. */
    void change(boolean on, Runnable then) {
        if (!isPossible(activity)) {
            if (!on) store.setLock(false);
            then.run();
            return;
        }
        prompt(isOwner -> {
            if (isOwner) {
                store.setLock(on);
                activity.setRecentsScreenshotEnabled(!on);
            }
            then.run();
        });
    }

    private void show(boolean lock) {
        locked = lock;
        asked = false;
        cover.setVisibility(lock ? View.VISIBLE : View.GONE);
        page.setVisibility(lock ? View.INVISIBLE : View.VISIBLE); // also for who listens to the screen
    }

    private void ask() {
        asked = true;
        prompt(isOwner -> {
            if (isOwner) show(false);
        });
    }

    private interface Answer {
        void give(boolean isOwner);
    }

    private void prompt(Answer answer) {
        if (asking) return;
        asking = true;
        new BiometricPrompt.Builder(activity)
            .setTitle(activity.getString(R.string.lock_title))
            .setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK | Authenticators.DEVICE_CREDENTIAL)
            .setConfirmationRequired(false)
            .build()
            .authenticate(new CancellationSignal(), activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    end(true);
                }

                /** Also when the user goes back. A finger not recognised does not come here: the phone asks again. */
                @Override
                public void onAuthenticationError(int code, CharSequence text) {
                    end(false);
                }

                private void end(boolean isOwner) {
                    asking = false;
                    left = 0;
                    if (!activity.isDestroyed()) answer.give(isOwner);
                }
            });
    }

    private View cover() {
        float dp = activity.getResources().getDisplayMetrics().density;
        LinearLayout column = new LinearLayout(activity);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER);
        column.setBackgroundColor(activity.getColor(R.color.background));
        column.setClickable(true); // nothing goes through to the page
        column.setDefaultFocusHighlightEnabled(false);
        TextView name = new TextView(activity);
        name.setText(R.string.app_name);
        name.setTextSize(24);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        name.setTextColor(activity.getColor(R.color.text));
        name.setPadding(0, 0, 0, Math.round(20 * dp));
        column.addView(name, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        Button open = new Button(activity);
        open.setText(R.string.lock_open);
        open.setAllCaps(false);
        open.setTextColor(activity.getColor(R.color.on_accent));
        open.setStateListAnimator(null); // flat, as in the page
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(activity.getColor(R.color.accent));
        shape.setCornerRadius(12 * dp);
        open.setBackground(shape);
        open.setMinHeight(Math.round(48 * dp));
        open.setMinWidth(Math.round(180 * dp));
        open.setOnClickListener(v -> ask());
        column.addView(open, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return column;
    }
}
