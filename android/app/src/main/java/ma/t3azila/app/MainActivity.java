package ma.t3azila.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Affiche l'application web T3AZILA en plein écran : même design, mêmes données. */
public class MainActivity extends Activity {
    private static final String HOST = "errebache.is-a.dev";
    private static final String URL = "https://" + HOST + "/foot/";
    private static final int PICK_FILE = 1;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0C1F15"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // la connexion Firebase est gardée sur le téléphone
        s.setDatabaseEnabled(true);
        // l'application web reconnaît ainsi une version qui sait ouvrir la galerie
        s.setUserAgentString(s.getUserAgentString() + " T3AZILA/2");
        web.setWebChromeClient(new WebChromeClient() {
            // « Ajouter une photo » : sans cela, le bouton ne fait rien dans une WebView
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (HOST.equals(u.getHost())) return false;
                startActivity(new Intent(Intent.ACTION_VIEW, u)); // liens externes : navigateur
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                String html = "<body style='margin:0;background:#0C1F15;color:#F2F6EF;font-family:sans-serif;"
                        + "display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px'>"
                        + "<h2>Pas de connexion</h2><p style='color:#A3B8A8'>V\u00e9rifie ta connexion internet.</p>"
                        + "<a href='" + URL + "' style='margin-top:16px;padding:14px 24px;border-radius:14px;background:#C8F53C;color:#0C1F15;"
                        + "font-weight:700;text-decoration:none'>R\u00c9ESSAYER</a></body>";
                v.loadDataWithBaseURL(URL, html, "text/html", "utf-8", null);
            }
        });
        setContentView(web);
        if (state == null) web.loadUrl(URL); else web.restoreState(state);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE || fileCallback == null) return;
        fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); // null si annulé
        fileCallback = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
