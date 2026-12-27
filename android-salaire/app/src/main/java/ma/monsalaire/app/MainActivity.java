package ma.monsalaire.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Affiche l'application web « Mon salaire » en plein écran : même design, même compte, mêmes données. */
public class MainActivity extends Activity {
    private static final String URL = "https://errebache.is-a.dev/gs/";
    private static final String PENDING = "sauvegarde-en-attente.json";
    private static final int PICK_FILE = 1;
    private static final int SAVE_FILE = 2;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#EEF1F0"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // la copie des données et la connexion restent sur le téléphone
        s.setDatabaseEnabled(true);
        // l'application web sait ainsi qu'elle est dans l'application Android
        s.setUserAgentString(s.getUserAgentString() + " MonSalaire/1");
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        web.setWebChromeClient(new WebChromeClient() {
            // « Restaurer une sauvegarde » : sans cela, le bouton ne fait rien dans une WebView
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                // tous les fichiers : certains téléphones ne reconnaissent pas « .json » (l'application vérifie le contenu)
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(pick, PICK_FILE);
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
                if (u.toString().startsWith(URL)) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u)); // le reste s'ouvre dans le navigateur
                } catch (ActivityNotFoundException ignored) { }
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                String html = "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                        + "<body style='margin:0;background:#EEF1F0;color:#17223B;font-family:sans-serif;display:flex;flex-direction:column;"
                        + "align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px;box-sizing:border-box'>"
                        + "<h2>Pas de connexion</h2><p style='color:#576175'>V\u00e9rifie ta connexion internet.</p>"
                        + "<a href='" + URL + "' style='margin-top:16px;padding:14px 24px;border-radius:12px;background:#17223B;color:#fff;"
                        + "font-weight:700;text-decoration:none'>R\u00e9essayer</a></body>";
                v.loadDataWithBaseURL(URL, html, "text/html", "utf-8", null);
            }
        });
        setContentView(web);
        if (state == null || web.restoreState(state) == null) web.loadUrl(URL);
    }

    /** Appelé par la page (« Sauvegarder mes données ») : on demande où ranger le fichier. */
    public class Bridge {
        @JavascriptInterface
        public void save(final String name, String content) {
            try (OutputStream out = openFileOutput(PENDING, MODE_PRIVATE)) {
                out.write(content.getBytes(StandardCharsets.UTF_8));
            } catch (IOException e) {
                say("La sauvegarde n'a pas pu \u00eatre pr\u00e9par\u00e9e");
                return;
            }
            runOnUiThread(() -> {
                Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json").putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(create, SAVE_FILE);
                } catch (ActivityNotFoundException e) {
                    say("Aucune application pour enregistrer le fichier");
                }
            });
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); // null si annulé
            fileCallback = null;
        } else if (request == SAVE_FILE) {
            if (result == RESULT_OK && data != null && data.getData() != null) writeBackup(data.getData());
            deleteFile(PENDING);
        }
    }

    private void writeBackup(Uri target) {
        boolean done;
        try (InputStream in = openFileInput(PENDING); OutputStream out = getContentResolver().openOutputStream(target, "wt")) {
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            done = true;
        } catch (IOException | RuntimeException e) {
            done = false;
        }
        say(done ? "Sauvegarde enregistr\u00e9e" : "La sauvegarde n'a pas pu \u00eatre enregistr\u00e9e");
    }

    private void say(String message) {
        runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_LONG).show());
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        // la page ferme d'abord la fiche ouverte, ou revient à l'écran du mois
        web.evaluateJavascript("window.gsBack ? window.gsBack() : false", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }
}
