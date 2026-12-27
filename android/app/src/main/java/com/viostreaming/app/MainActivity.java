package com.viostreaming.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private OnBackPressedCallback backPressedCallback;
    private String pendingDeepLinkUrl;
    private boolean pageLoaded = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        backPressedCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }

                webView.evaluateJavascript(
                    "(function(){try{return window.__vioHandleAndroidBack ? String(Boolean(window.__vioHandleAndroidBack())) : 'false';}catch(e){return 'false';}})()",
                    value -> {
                        if ("\"true\"".equals(value) || "true".equals(value)) {
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                        setEnabled(true);
                    }
                );
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backPressedCallback);

        if (getBridge() != null) {
            configureWebViewSettings(getBridge().getWebView());
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public void onPageLoaded(WebView webView) {
                    pageLoaded = true;
                    configureWebViewSettings(webView);
                    injectNativeBuildFlags(webView);
                    flushPendingDeepLink(webView);
                }
            });
        }

        dispatchDeepLinkIntent(getIntent());
    }

    private void configureWebViewSettings(WebView webView) {
        if (webView == null) return;
        android.webkit.WebSettings settings = webView.getSettings();
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        float fontScale = getResources().getConfiguration().fontScale;
        int clampedZoom = Math.max(85, Math.min(130, Math.round(fontScale * 100f)));
        settings.setTextZoom(clampedZoom);
        webView.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchDeepLinkIntent(intent);
    }

    private void dispatchDeepLinkIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        pendingDeepLinkUrl = data.toString();
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null && pageLoaded) {
            flushPendingDeepLink(webView);
        }
    }

    private void injectNativeBuildFlags(WebView webView) {
        if (webView == null) return;
        boolean isDebuggable = (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        boolean isDebug = BuildConfig.DEBUG || isDebuggable;
        boolean useTestAds = isDebug || BuildConfig.ADMOB_USE_TEST_ADS;
        String quotedBannerId = JSONObject.quote(BuildConfig.ADMOB_BANNER_AD_UNIT_ID != null ? BuildConfig.ADMOB_BANNER_AD_UNIT_ID : "");
        String script = "(function(){window.__VIO_NATIVE_BUILD__={isDebug:"
            + isDebug
            + ",admobUseTestAds:"
            + useTestAds
            + ",admobBannerAdUnitId:"
            + quotedBannerId
            + "};window.dispatchEvent(new CustomEvent('vio-native-build-ready',{detail:window.__VIO_NATIVE_BUILD__}));})();";
        webView.post(() -> webView.evaluateJavascript(script, null));
    }

    private void flushPendingDeepLink(WebView webView) {
        if (pendingDeepLinkUrl == null || webView == null) return;
        String urlToDispatch = pendingDeepLinkUrl;
        pendingDeepLinkUrl = null;
        String quotedUrl = JSONObject.quote(urlToDispatch);
        webView.post(() -> webView.evaluateJavascript(
            "(function(){window.__vioPendingDeepLink=" + quotedUrl + ";if(window.__vioHandleDeepLink){window.__vioHandleDeepLink(" + quotedUrl + ");window.__vioPendingDeepLink=null;}})();",
            null
        ));
    }
}
