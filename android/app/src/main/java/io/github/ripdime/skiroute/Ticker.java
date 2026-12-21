package io.github.ripdime.skiroute;

import android.os.Handler;
import android.os.Looper;

/** Steady clock for the page (used by the simulated ride), not slowed down when the screen is off. */
final class Ticker {
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static Runnable tick;

    private Ticker() {}

    static void start(final int ms) {
        main.post(() -> {
            stopNow();
            tick = new Runnable() {
                @Override public void run() {
                    WebHolder.js("window.__tick&&window.__tick()");
                    main.postDelayed(this, ms);
                }
            };
            main.postDelayed(tick, ms);
        });
    }

    static void stop() { main.post(Ticker::stopNow); }

    private static void stopNow() {
        if (tick != null) main.removeCallbacks(tick);
        tick = null;
    }
}
