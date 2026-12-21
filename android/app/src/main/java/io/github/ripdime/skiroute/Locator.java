package io.github.ripdime.skiroute;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Looper;
import android.os.SystemClock;

import java.util.Locale;

/** GPS updates (1 per second) handed to the page as window.__nativeFix(...). */
final class Locator implements LocationListener {
    private static Locator instance;
    private final Context app;
    private final LocationManager lm;
    private boolean visible, guiding, on;
    private long lastGps = 0;

    static synchronized Locator get(Context c) {
        if (instance == null) instance = new Locator(c.getApplicationContext());
        return instance;
    }

    private Locator(Context c) {
        app = c;
        lm = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
    }

    synchronized void setVisible(boolean v) { visible = v; update(); }
    synchronized void setGuiding(boolean g) { guiding = g; update(); }
    synchronized void restart() { stop(); update(); }

    private void update() {
        boolean want = visible || guiding;
        if (want && !on) start();
        else if (!want && on) stop();
    }

    private void start() {
        if (app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return;
        try {
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, this, Looper.getMainLooper());
            if (lm.getAllProviders().contains(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 5000, 0, this, Looper.getMainLooper());
            }
            on = true;
        } catch (SecurityException | IllegalArgumentException e) {
            on = false;
        }
    }

    private void stop() {
        try { lm.removeUpdates(this); } catch (Exception ignored) { }
        on = false;
    }

    @Override
    public void onLocationChanged(Location l) {
        boolean gps = LocationManager.GPS_PROVIDER.equals(l.getProvider());
        long now = SystemClock.elapsedRealtime();
        if (gps) lastGps = now;
        else if (now - lastGps < 10000) return;   // prefer GPS while it is working
        String code = String.format(Locale.US, "window.__nativeFix&&window.__nativeFix(%.7f,%.7f,%.1f,%.2f,%.1f)",
                l.getLatitude(), l.getLongitude(),
                l.hasAccuracy() ? l.getAccuracy() : 50f,
                l.hasSpeed() ? l.getSpeed() : -1f,
                l.hasBearing() ? l.getBearing() : -1f);
        WebHolder.js(code);
    }

    // Older Android versions call these; keep them as no-ops.
    @Override public void onStatusChanged(String provider, int status, Bundle extras) { }
    @Override public void onProviderEnabled(String provider) { }
    @Override public void onProviderDisabled(String provider) { }
}
