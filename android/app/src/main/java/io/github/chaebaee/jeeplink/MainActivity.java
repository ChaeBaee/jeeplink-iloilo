package io.github.chaebaee.jeeplink;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public final class MainActivity extends Activity {
    private static final String BASE = "https://appassets.androidplatform.net/";
    private WebView planner;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        planner = new WebView(this);
        planner.setTag("planner");
        root.addView(planner);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().getInsetsController().setSystemBarsAppearance(
                    android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
                    android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        // Only the packaged document runs here. The manifest grants no network access.
        WebSettings settings = planner.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        planner.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri.toString().startsWith(BASE + "#")) return false;
                if (request.isForMainFrame() && request.hasGesture()
                        && "https".equals(uri.getScheme()) && !uri.toString().startsWith(BASE)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this,
                                "Open this guide in a web browser.", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript("document.querySelector('#summary').textContent !== 'Trip options'", ready -> {
                    if (!"true".equals(ready)) {
                        Toast.makeText(MainActivity.this,
                                "Update Android System WebView and reopen JeepLink.",
                                Toast.LENGTH_LONG).show();
                    }
                });
            }
        });
        try (InputStream input = getAssets().open("JeepLink-Iloilo.html");
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384];
            int length;
            while ((length = input.read(buffer)) != -1) bytes.write(buffer, 0, length);
            planner.loadDataWithBaseURL(BASE, bytes.toString(StandardCharsets.UTF_8.name()),
                    "text/html", "UTF-8", null);
        } catch (IOException e) {
            Toast.makeText(this, "Could not open the saved routes.", Toast.LENGTH_LONG).show();
            finish();
        }
    }

    // A system Back press dismisses a search sheet or returns from the map first.
    private void handleBack() {
        planner.evaluateJavascript(
                "(() => { const dialog = document.querySelector('dialog[open]');"
                + "if (dialog) { dialog.close(); return true; }"
                + "if (window.scrollY > 0) { window.scrollTo(0,0); return true; }"
                + "return false; })()", handled -> {
                    if (!"true".equals(handled)) finish();
                });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    @Override
    protected void onDestroy() {
        ((FrameLayout) planner.getParent()).removeView(planner);
        planner.destroy();
        super.onDestroy();
    }
}
