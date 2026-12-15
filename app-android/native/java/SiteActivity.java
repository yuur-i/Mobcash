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
        w.setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null);
        setContentView(w);
        site = new SiteWeb(this, w, false, ev -> {});
        site.home();
        PayerService.pause(true); // le payeur en arrière-plan se met en veille pendant que le site est affiché
    }
    @Override public void onBackPressed() { if (site.web.canGoBack()) site.web.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { PayerService.pause(false); if (site != null) site.web.destroy(); super.onDestroy(); }
}
