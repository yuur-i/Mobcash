package dz.mobcash.agents.auto;

import android.accessibilityservice.AccessibilityService;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.regex.Matcher;

/**
 * Contrôle du téléphone pour Mobcash : ouvre Reddy, lit le code à l'écran, puis revient dans Mobcash.
 * Scénarios fixes uniquement (aucune commande libre à distance).
 */
public class MobcashAccessibility extends AccessibilityService {
    static volatile MobcashAccessibility instance;
    private volatile boolean hunting = false;
    private volatile String reddyPkg = null;
    private volatile long huntSince = 0;
    private final Handler h = new Handler(Looper.getMainLooper());

    @Override protected void onServiceConnected() { instance = this; }
    @Override public boolean onUnbind(Intent i) { instance = null; return super.onUnbind(i); }
    @Override public void onInterrupt() {}

    public static boolean ready() { return instance != null; }

    /** Ouvre Reddy et cherche le code à l'écran pendant 40 s, puis revient dans Mobcash. */
    public static boolean fetchCodeFromReddy() {
        MobcashAccessibility s = instance;
        if (s == null) return false;
        String pkg = findReddy(s.getPackageManager());
        if (pkg == null) { Store.status("appli Reddy introuvable sur le téléphone"); return false; }
        Intent i = s.getPackageManager().getLaunchIntentForPackage(pkg);
        if (i == null) return false;
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        s.reddyPkg = pkg;
        s.hunting = true; s.huntSince = System.currentTimeMillis();
        Store.status("ouverture de Reddy pour lire le code…");
        s.startActivity(i);
        s.h.postDelayed(s::scan, 1500);
        s.h.postDelayed(() -> { if (s.hunting) { s.hunting = false; s.backToMobcash(); } }, 40000);
        return true;
    }

    static String findReddy(PackageManager pm) {
        for (ApplicationInfo a : pm.getInstalledApplications(0)) {
            String label = String.valueOf(pm.getApplicationLabel(a)).toLowerCase();
            if (a.packageName.toLowerCase().contains("reddy") || label.contains("reddy")) {
                if (pm.getLaunchIntentForPackage(a.packageName) != null) return a.packageName;
            }
        }
        return null;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent e) {
        if (hunting) scan();
    }

    private void scan() {
        if (!hunting) return;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || root.getPackageName() == null || !root.getPackageName().toString().equals(reddyPkg)) return;
        StringBuilder sb = new StringBuilder();
        collect(root, sb, 0);
        // Le code le plus récent est en général le dernier affiché dans la conversation.
        Matcher m = OtpListener.CODE.matcher(sb);
        String code = null;
        while (m.find()) code = m.group(1);
        if (code != null) {
            hunting = false;
            Store.setCode(code);
            Store.status("code lu dans Reddy");
            backToMobcash();
        }
    }

    private static void collect(AccessibilityNodeInfo n, StringBuilder sb, int depth) {
        if (n == null || depth > 40) return;
        if (n.getText() != null) sb.append(n.getText()).append('\n');
        for (int i = 0; i < n.getChildCount(); i++) collect(n.getChild(i), sb, depth + 1);
    }

    /** Revient dans l'écran Mobcash Auto. */
    void backToMobcash() {
        Intent i = new Intent(this, AutoActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        startActivity(i);
    }
}
