package com.viostreaming.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.WebViewListener;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MEDIA_PERMISSION_REQUEST_CODE = 4201;
    private OnBackPressedCallback backPressedCallback;
    private String pendingDeepLinkUrl;
    private PermissionRequest pendingWebPermissionRequest;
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
            installCallPermissionWebChromeClient(getBridge().getWebView());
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

    private void installCallPermissionWebChromeClient(WebView webView) {
        if (webView == null || getBridge() == null) return;
        webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> handleWebRtcPermissionRequest(request));
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingWebPermissionRequest == request) {
                    pendingWebPermissionRequest = null;
                }
                super.onPermissionRequestCanceled(request);
            }
        });
    }

    private void handleWebRtcPermissionRequest(PermissionRequest request) {
        if (request == null) return;
        String[] resources = request.getResources();
        if (resources == null || resources.length == 0) {
            request.deny();
            return;
        }

        List<String> neededAndroidPermissions = new ArrayList<>();
        boolean wantsAudio = false;
        boolean wantsVideo = false;
        for (String res : resources) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                wantsAudio = true;
            } else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                wantsVideo = true;
            }
        }

        if (wantsAudio && ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            neededAndroidPermissions.add(Manifest.permission.RECORD_AUDIO);
        }
        if (wantsVideo && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            neededAndroidPermissions.add(Manifest.permission.CAMERA);
        }

        if (!wantsAudio && !wantsVideo) {
            request.deny();
            return;
        }

        if (neededAndroidPermissions.isEmpty()) {
            grantRequestedMediaResources(request, wantsAudio, wantsVideo);
        } else {
            if (pendingWebPermissionRequest != null && pendingWebPermissionRequest != request) {
                pendingWebPermissionRequest.deny();
            }
            pendingWebPermissionRequest = request;
            ActivityCompat.requestPermissions(
                this,
                neededAndroidPermissions.toArray(new String[0]),
                MEDIA_PERMISSION_REQUEST_CODE
            );
        }
    }

    private void grantRequestedMediaResources(PermissionRequest request, boolean wantsAudio, boolean wantsVideo) {
        List<String> grantedResources = new ArrayList<>();
        if (wantsAudio && ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            grantedResources.add(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
        }
        if (wantsVideo && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            grantedResources.add(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
        }
        if (!grantedResources.isEmpty()) {
            request.grant(grantedResources.toArray(new String[0]));
        } else {
            request.deny();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != MEDIA_PERMISSION_REQUEST_CODE) return;
        PermissionRequest req = pendingWebPermissionRequest;
        pendingWebPermissionRequest = null;
        if (req == null) return;
        boolean wantsAudio = false;
        boolean wantsVideo = false;
        for (String res : req.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) wantsAudio = true;
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) wantsVideo = true;
        }
        grantRequestedMediaResources(req, wantsAudio, wantsVideo);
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
