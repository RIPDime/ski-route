package io.github.ripdime.skiroute;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Foreground service that keeps GPS, the page logic and the voice running with the screen off.
 * Shows the next instruction in the notification (also on the lock screen).
 */
public class NavService extends Service {
    static final String CHANNEL = "guidance";
    static final int ID = 7;
    static volatile boolean running = false;
    static volatile String title = "안내 중";
    static volatile String text = "";
    private PowerManager.WakeLock wake;

    static void start(Context c, String t) {
        title = t == null || t.isEmpty() ? "안내 중" : t;
        if (running) { update(c, text); return; }
        c.startForegroundService(new Intent(c, NavService.class));
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, NavService.class));
    }

    static void update(Context c, String t) {
        text = t == null ? "" : t;
        if (!running) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(ID, build(c));
    }

    private static Notification build(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "길 안내", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("슬로프 길 안내 중에 표시돼요");
            ch.setShowBadge(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_nav)
                .setContentTitle(title)
                .setContentText(text.isEmpty() ? "화면을 꺼도 음성 안내가 계속돼요" : text)
                .setStyle(new Notification.BigTextStyle().bigText(text.isEmpty() ? "화면을 꺼도 음성 안내가 계속돼요" : text))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_NAVIGATION)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(pi)
                .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = build(this);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(ID, n);
            }
        } catch (RuntimeException e) {
            // e.g. location permission was taken away: don't leave a half-started service behind
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        running = true;
        if (wake == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "skiroute:guidance");
            wake.setReferenceCounted(false);
            wake.acquire(10 * 60 * 60 * 1000L);   // safety cap: 10 hours
        }
        Locator.get(this).setGuiding(true);
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        Locator.get(this).setGuiding(false);
        if (wake != null && wake.isHeld()) wake.release();
        wake = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
