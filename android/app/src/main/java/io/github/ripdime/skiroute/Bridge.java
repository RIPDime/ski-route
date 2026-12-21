package io.github.ripdime.skiroute;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;

/** Methods the page can call as window.SkiNative.*  */
final class Bridge {
    private final Context app;

    Bridge(Context c) {
        app = c;
        Speaker.get(c);   // start loading the voice early
    }

    @JavascriptInterface public String version() { return "2"; }

    @JavascriptInterface public void speak(String text, boolean urgent) { Speaker.get(app).speak(text, urgent); }

    @JavascriptInterface public void stopSpeaking() { Speaker.get(app).stop(); }

    /** "ok", "missing" (Korean voice not installed), "init" or "error". */
    @JavascriptInterface public String ttsState() { return Speaker.get(app).state(); }

    @JavascriptInterface public void installVoice() {
        Intent i = new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { app.startActivity(i); } catch (Exception ignored) { }
    }

    @JavascriptInterface public void vibrate(String csv) {
        try {
            String[] parts = csv.split(",");
            long[] t = new long[parts.length + 1];
            t[0] = 0;
            for (int i = 0; i < parts.length; i++) t[i + 1] = Long.parseLong(parts[i].trim());
            Vibrator v = (Vibrator) app.getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null) v.vibrate(VibrationEffect.createWaveform(t, -1));
        } catch (Exception ignored) { }
    }

    /** Returns false if location permission is missing (the service needs it). */
    @JavascriptInterface public boolean startGuidance(String title) {
        if (app.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) != android.content.pm.PackageManager.PERMISSION_GRANTED) return false;
        try {
            NavService.start(app, title);
            return true;
        } catch (RuntimeException e) {   // e.g. not allowed to start from the background
            return NavService.running;
        }
    }

    /** "fine", "coarse" (approximate only: GPS unusable) or "none". */
    @JavascriptInterface public String locationPermission() {
        if (app.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED) return "fine";
        if (app.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED) return "coarse";
        return "none";
    }

    @JavascriptInterface public void stopGuidance() { NavService.stop(app); }

    @JavascriptInterface public void status(String text) { NavService.update(app, text); }

    /** While on, volume up/down call window.__volKey(+1 / -1) instead of changing the volume. */
    @JavascriptInterface public void listenKeys(boolean on) { Chooser.listen(app, on); }

    @JavascriptInterface public void startTicker(int ms) { Ticker.start(Math.max(50, ms)); }

    @JavascriptInterface public void stopTicker() { Ticker.stop(); }

    @JavascriptInterface public boolean batteryUnrestricted() {
        PowerManager pm = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(app.getPackageName());
    }

    /** Opens the system page where the user can set this app's battery use to "Unrestricted". */
    @JavascriptInterface public void openBatterySettings() {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + app.getPackageName()))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { app.startActivity(i); } catch (Exception ignored) { }
    }
}
