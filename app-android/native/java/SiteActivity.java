package dz.mobcash.agents.auto;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;

/** Le site managment.io visible : pour se connecter à la main la première fois ou vérifier. */
public class SiteActivity extends Activity {
    private SiteWeb site;
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        WebView w = new WebView(this);
        setContentView(w);
        site = new SiteWeb(this, w, false, ev -> {});
        site.home();
    }
    @Override protected void onDestroy() { if (site != null) site.web.destroy(); super.onDestroy(); }
}
