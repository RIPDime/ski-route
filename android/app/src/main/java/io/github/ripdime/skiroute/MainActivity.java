package io.github.ripdime.skiroute;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(0xFF0D2A4A);
        web = WebHolder.attach(this);
        setContentView(web);
        askPermissions();
    }

    private void askPermissions() {
        List<String> want = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            want.add(Manifest.permission.ACCESS_FINE_LOCATION);
            want.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            want.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (!want.isEmpty()) requestPermissions(want.toArray(new String[0]), 1);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        Locator.get(this).restart();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null && web.getParent() == null) {   // page process was rebuilt
            web = WebHolder.attach(this);
            setContentView(web);
        }
        Locator.get(this).setVisible(true);
        WebHolder.js("window.__nativeVisible&&window.__nativeVisible(true)");
    }

    @Override
    protected void onPause() {
        // Do not pause the WebView: guidance keeps running in the background.
        Locator.get(this).setVisible(false);
        WebHolder.js("window.__nativeVisible&&window.__nativeVisible(false)");
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        moveTaskToBack(true);   // keep the app (and guidance) alive
    }

    @Override
    protected void onDestroy() {
        WebHolder.detach(this);
        super.onDestroy();
    }
}
