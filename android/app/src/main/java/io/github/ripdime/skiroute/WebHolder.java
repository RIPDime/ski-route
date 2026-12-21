package io.github.ripdime.skiroute;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

/**
 * One WebView for the whole process. It outlives the activity so the guidance logic keeps
 * running while the screen is off (the foreground service keeps the process alive).
 */
final class WebHolder {
    static final String START_URL = "https://appassets.androidplatform.net/assets/www/index.html";
    private static WebView web;
    private static MutableContextWrapper ctx;
    private static final Handler main = new Handler(Looper.getMainLooper());

    private WebHolder() {}

    @SuppressLint("SetJavaScriptEnabled")
    static WebView attach(Activity activity) {
        if (web == null) {
            ctx = new MutableContextWrapper(activity);
            web = new WebView(ctx);
            final Context app = activity.getApplicationContext();
            final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                    .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(app))
                    .build();
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false);
            s.setGeolocationEnabled(false);          // positions come from the native GPS listener
            s.setAllowFileAccess(false);
            web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
            web.setWebViewClient(new WebViewClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    return loader.shouldInterceptRequest(request.getUrl());
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri u = request.getUrl();
                    if ("appassets.androidplatform.net".equals(u.getHost())) return false;
                    try {
                        Intent i = new Intent(Intent.ACTION_VIEW, u);
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        view.getContext().startActivity(i);
                    } catch (Exception ignored) { }
                    return true;
                }

                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    // The page process died (rare): rebuild the WebView next time the app is shown,
                    // and if we were guiding, say so (the screen may be off).
                    if (NavService.running) {
                        Speaker.get(app).speak("안내 화면이 멈췄어요. 휴대폰을 켜고 앱을 다시 열어주세요.", true);
                        NavService.update(app, "안내가 멈췄어요. 앱을 다시 열어주세요");
                    }
                    ViewGroup parent = (ViewGroup) view.getParent();
                    if (parent != null) parent.removeView(view);
                    view.destroy();
                    web = null;
                    return true;
                }
            });
            web.addJavascriptInterface(new Bridge(app), "SkiNative");
            web.loadUrl(START_URL);
        } else {
            ctx.setBaseContext(activity);
            ViewGroup parent = (ViewGroup) web.getParent();
            if (parent != null) parent.removeView(web);
        }
        return web;
    }

    static void detach(Activity activity) {
        if (web == null) return;
        ViewGroup parent = (ViewGroup) web.getParent();
        if (parent != null) parent.removeView(web);
        ctx.setBaseContext(activity.getApplicationContext());
    }

    /** Run JavaScript in the page (from any thread). */
    static void js(final String code) {
        main.post(() -> {
            if (web != null) web.evaluateJavascript(code, null);
        });
    }
}
