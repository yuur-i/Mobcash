package dz.mobcash.agents.auto;

import android.annotation.SuppressLint;
import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.InputStream;
import org.json.JSONObject;

/** WebView de managment.io avec le script AutoMob (connexion + payeur). */
public class SiteWeb {
    public static final String HOME = "https://managment.io/en/admin/cashbox/imperiumbetstruct";
    static final String SB_URL = "https://uaqevoulcbiphgdmwyev.supabase.co";
    static final String SB_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhcWV2b3VsY2JpcGhnZG13eWV2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcwMTA1MzMsImV4cCI6MjExMjU4NjUzM30.POwXGpxuLqxeNmMCRr991DKnKVm9Ij3GW_tbIVTJAgo";

    public interface Events { void on(String ev); }

    final WebView web;
    final Context ctx;
    final boolean payer;
    final Handler main = new Handler(Looper.getMainLooper());
    volatile boolean onSite = false;
    private String script;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    public SiteWeb(Context c, WebView w, boolean payer, Events events) {
        ctx = c.getApplicationContext(); web = w; this.payer = payer;
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        // Android ajoute sinon l'en-tête « X-Requested-With: <nom de l'appli> », qui écrase « XMLHttpRequest »
        // dont le site a besoin pour répondre en JSON (réponse vide sinon).
        if (androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST))
            androidx.webkit.WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, java.util.Collections.emptySet());
        s.setCacheMode(WebSettings.LOAD_DEFAULT);          // garde images/scripts du site en cache
        s.setUseWideViewPort(true);                        // site prévu pour ordinateur : page entière, zoomable
        s.setLoadWithOverviewMode(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        web.setRendererPriorityPolicy(payer ? WebView.RENDERER_PRIORITY_WAIVED : WebView.RENDERER_PRIORITY_IMPORTANT, payer);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.addJavascriptInterface(new Bridge(events), "MobcashNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !isSite(r.getUrl()); // reste sur managment.io
            }
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap f) { onSite = isSite(Uri.parse(url)); }
            @Override public void onPageFinished(WebView v, String url) {
                onSite = isSite(Uri.parse(url));
                if (onSite) { v.evaluateJavascript(script(), null); CookieManager.getInstance().flush(); }
            }
        });
    }

    static boolean isSite(Uri u) { return u != null && "https".equals(u.getScheme()) && "managment.io".equals(u.getHost()); }

    String script() {
        if (script == null) {
            try (InputStream in = ctx.getAssets().open("mobcash-auto.js")) {
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[8192]; int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                script = out.toString("UTF-8");
            } catch (Exception e) { script = "console.log('mobcash-auto.js introuvable')"; }
        }
        return script;
    }

    public void home() { main.post(() -> web.loadUrl(HOME)); }
    /** Commande « relogin » depuis Moby : efface la session du site puis se reconnecte (identifiant + code Reddy). */
    public void relogin() { main.post(() -> CookieManager.getInstance().removeAllCookies(ok -> web.loadUrl(HOME))); }
    public void js(String code) { main.post(() -> web.evaluateJavascript(code, null)); }
    public void fillCode(String code) {
        main.post(() -> web.evaluateJavascript("window.__mcFillCode && window.__mcFillCode(" + JSONObject.quote(code) + ")", null));
    }

    class Bridge {
        final Events events;
        Bridge(Events e) { events = e; }
        @JavascriptInterface public String config() {
            if (!onSite) return "{}";
            try {
                JSONObject o = new JSONObject();
                o.put("user", Store.s(ctx, "user"));
                o.put("pass", Store.s(ctx, "pass"));
                o.put("key", Store.s(ctx, "key"));
                o.put("payer", payer);
                o.put("sbUrl", SB_URL);
                o.put("sbAnon", SB_ANON);
                return o.toString();
            } catch (Exception e) { return "{}"; }
        }
        @JavascriptInterface public void status(String s) { if (onSite) Store.status(s); }
        @JavascriptInterface public void event(String ev) { if (onSite && events != null) main.post(() -> events.on(ev)); }
        /** Nouvelle clé payeur donnée par la base (site_key_refresh). */
        @JavascriptInterface public void setKey(String k) { if (onSite && k != null && k.matches("[0-9a-f]{32,128}")) Store.put(ctx, "key", k); }
        /** Erreur du payeur : gardée pour l'état envoyé à Moby. */
        @JavascriptInterface public void error(String msg) { if (onSite) Health.lastError = String.valueOf(msg); }
    }
}
