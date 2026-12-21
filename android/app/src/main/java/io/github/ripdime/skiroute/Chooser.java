package io.github.ripdime.skiroute;

import android.content.Context;
import android.media.VolumeProvider;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

/**
 * For a few seconds after arriving at a lift, the volume buttons choose what to do next
 * (works with the screen off): up = ride again (+1), down = next step (-1).
 * Done with a short-lived media session that takes over the volume keys; afterwards the
 * buttons control the volume again. Earbud "next track" also counts as down.
 */
final class Chooser {
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static MediaSession session;
    private static long last = 0;
    // never hold the volume keys longer than this, even if the page forgets to release them
    private static final Runnable SAFETY_STOP = Chooser::stop;

    private Chooser() {}

    static void listen(final Context c, final boolean on) {
        main.post(() -> { if (on) start(c.getApplicationContext()); else stop(); });
    }

    private static void start(Context app) {
        if (session != null) return;
        session = new MediaSession(app, "skiroute-choice");
        session.setPlaybackToRemote(new VolumeProvider(VolumeProvider.VOLUME_CONTROL_RELATIVE, 10, 5) {
            @Override
            public void onAdjustVolume(int direction) {
                if (direction > 0) fire(1);
                else if (direction < 0) fire(-1);
            }
        });
        session.setCallback(new MediaSession.Callback() {
            @Override public void onSkipToNext() { fire(-1); }
            @Override public void onSkipToPrevious() { fire(1); }
        }, main);
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
                .setState(PlaybackState.STATE_PLAYING, 0, 1f)
                .build());
        session.setActive(true);
        main.removeCallbacks(SAFETY_STOP);
        main.postDelayed(SAFETY_STOP, 20000);
    }

    private static void stop() {
        main.removeCallbacks(SAFETY_STOP);
        if (session == null) return;
        try {
            session.setActive(false);
            session.release();
        } catch (Exception ignored) { }
        session = null;
    }

    private static void fire(int dir) {
        long now = SystemClock.elapsedRealtime();
        if (now - last < 800) return;   // a held key repeats; take the first press only
        last = now;
        WebHolder.js("window.__volKey&&window.__volKey(" + dir + ")");
    }
}
