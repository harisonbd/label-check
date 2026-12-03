package io.github.harisonbd.labelcheck;

import android.Manifest;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;

// v2.45: the Label Check app. The page is the website (capacitor.config.json, server.url). This class only adds
// "LCNative": a file or a text goes to the Android share menu, because an Android WebView cannot download files
// and has no Web Share. The page uses it for "Export backup", the "To check" file for Claude, and "Share".
public class MainActivity extends BridgeActivity {
    // v2.77 (app 1.0.8): a label is being read (the page said readStart); the app is on the screen
    private volatile boolean reading = false, inFront = false;
    private static boolean askedNotify = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().addJavascriptInterface(new Native(), "LCNative");
        // v2.77: the page's reader keeps its full priority when the screen is off (the default, said once more)
        if (Build.VERSION.SDK_INT >= 26) getBridge().getWebView().setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        // v2.49 (user 28 Nov: "Back closes the app"): the phone's Back key goes one step back in the page (product ->
        // start screen), as in a browser. Only on the first screen does it close the app. Capacitor has no Back handling
        // of its own (it is in the @capacitor/app plugin, which this app does not use).
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge() == null ? null : getBridge().getWebView();
                if (web != null && web.canGoBack()) {
                    web.goBack();
                    return;
                }
                setEnabled(false);                          // first screen: Android's normal Back (leave the app)
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        inFront = true;
    }

    @Override
    public void onPause() {
        super.onPause();
        inFront = false;
        // v2.77: while a label is read, the page goes on working when the screen goes off (ReadService keeps the processor on)
        if (reading) {
            WebView web = getBridge() == null ? null : getBridge().getWebView();
            if (web != null) { web.onResume(); web.resumeTimers(); }
        }
    }

    public class Native {
        // v2.77 (user 3 Dec: "make it work also if I close the phone screen"): reading starts. The screen stays on by
        // itself, and if you turn it off, ReadService keeps the reading going. Android asks once to allow notices.
        @JavascriptInterface
        public boolean readStart(String text) {
            try {
                reading = true;
                runOnUiThread(() -> getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
                if (Build.VERSION.SDK_INT >= 33 && !askedNotify
                    && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    askedNotify = true;
                    runOnUiThread(() -> ActivityCompat.requestPermissions(MainActivity.this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, 7));
                }
                Intent i = new Intent(MainActivity.this, ReadService.class).putExtra("text", text == null ? "" : text);
                ContextCompat.startForegroundService(MainActivity.this, i);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        // Reading ended. done = the text of the "label is read" notice; it shows only when the app is not on the screen.
        @JavascriptInterface
        public boolean readStop(String done) {
            reading = false;
            runOnUiThread(() -> getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON));
            try {
                stopService(new Intent(MainActivity.this, ReadService.class));
            } catch (Exception e) {
                // not running
            }
            if (!inFront && done != null && !done.isEmpty()) ReadService.notifyDone(MainActivity.this, done);
            return true;
        }

        @JavascriptInterface
        public boolean shareFile(String name, String mime, String base64, String text) {
            try {
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists() && !dir.mkdirs()) return false;
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                String safe = (name == null || name.isEmpty()) ? "file" : name.replaceAll("[^A-Za-z0-9._-]", "_");
                File file = new File(dir, safe);
                try (FileOutputStream out = new FileOutputStream(file)) {
                    out.write(Base64.decode(base64, Base64.DEFAULT));
                }
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", file);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
                send.setClipData(ClipData.newRawUri(safe, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, safe);
                runOnUiThread(() -> startActivity(chooser));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean shareText(String text) {
            try {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                Intent chooser = Intent.createChooser(send, "Label Check");
                runOnUiThread(() -> startActivity(chooser));
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }
}
