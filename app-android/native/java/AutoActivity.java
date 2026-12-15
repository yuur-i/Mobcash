package dz.mobcash.agents.auto;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Écran « AutoMob » : état du payeur, un gros bouton, autorisations, réglages. Thème « Caisse » de la v3. */
public class AutoActivity extends Activity {
    static final int BG = 0xFFF6F2EB, CARD = 0xFFFFFFFF, INK = 0xFF14213D, MUTED = 0xFF6B7280,
            LINE = 0xFFE7E1D7, GREEN = 0xFF1F9D6B, CORAL = 0xFFE2614B, AMBER = 0xFFE0A100;
    private TextView stateTxt, stateDot, permNotif, permAcc, permBat, fromPkg;
    private TextView toggle;
    private LinearLayout settingsBox;
    private final Handler h = new Handler(Looper.getMainLooper());
    private float dp;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        dp = getResources().getDisplayMetrics().density;
        Window w = getWindow();
        w.setStatusBarColor(BG);
        if (Build.VERSION.SDK_INT >= 23) w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(px(20), px(24), px(20), px(32));

        col.addView(text("AutoMob", 28, INK, true));
        TextView sub = text("Paie les caissiers sur managment.io, seul, en arrière-plan.", 15, MUTED, false);
        sub.setPadding(0, px(4), 0, px(18));
        col.addView(sub);

        // Carte d'état
        LinearLayout st = card();
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        stateDot = new TextView(this);
        stateDot.setBackground(round(GREEN, 99));
        row.addView(stateDot, new LinearLayout.LayoutParams(px(12), px(12)));
        TextView lab = text("ÉTAT", 12, MUTED, true);
        lab.setPadding(px(10), 0, 0, 0);
        lab.setLetterSpacing(0.08f);
        row.addView(lab);
        st.addView(row);
        stateTxt = text("", 20, INK, true);
        stateTxt.setPadding(0, px(8), 0, px(16));
        st.addView(stateTxt);
        toggle = bigButton("", v -> {
            if (PayerService.running) PayerService.stop(this); else PayerService.start(this);
            h.postDelayed(this::refresh, 500);
        });
        st.addView(toggle);
        TextView site = flatButton("Ouvrir le site (connexion à la main)", v -> startActivity(new Intent(this, SiteActivity.class)));
        st.addView(site);
        col.addView(st);

        // Code de secours
        LinearLayout cc = card();
        cc.addView(section("Code Reddy"));
        cc.addView(text("Lu tout seul dans la notification. Sinon, tapez-le ici.", 14, MUTED, false));
        LinearLayout cr = new LinearLayout(this);
        cr.setGravity(Gravity.CENTER_VERTICAL);
        cr.setPadding(0, px(10), 0, 0);
        EditText code = field("Code", "", false);
        code.setInputType(InputType.TYPE_CLASS_NUMBER);
        cr.addView(code, new LinearLayout.LayoutParams(0, px(52), 1));
        TextView send = smallButton("Envoyer", v -> {
            String c = code.getText().toString().replaceAll("\\D", "");
            if (c.length() >= 4) { PayerService.manualCode(c); code.setText(""); }
        });
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, px(52));
        sp.leftMargin = px(10);
        cr.addView(send, sp);
        cc.addView(cr);
        fromPkg = text("", 12, MUTED, false);
        fromPkg.setPadding(0, px(8), 0, 0);
        cc.addView(fromPkg);
        col.addView(cc);

        // Autorisations
        LinearLayout pc = card();
        pc.addView(section("Autorisations"));
        permNotif = permRow(pc, "Lire les notifications", "pour le code Reddy",
                v -> openNotifAccess());
        permAcc = permRow(pc, "Accessibilité", "ouvrir Reddy et revenir",
                v -> openAccessibility());
        permBat = permRow(pc, "Batterie sans limite", "pour ne pas être coupé",
                v -> startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))));
        TextView restr = flatButton("Android 13+ : autoriser les paramètres restreints", v ->
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))));
        pc.addView(restr);
        col.addView(pc);

        // Réglages (repliés)
        LinearLayout sc = card();
        TextView head = section("Réglages du site  ›");
        sc.addView(head);
        settingsBox = new LinearLayout(this);
        settingsBox.setOrientation(LinearLayout.VERTICAL);
        EditText user = field("Identifiant", Store.s(this, "user"), false);
        EditText pass = field("Mot de passe", Store.s(this, "pass"), true);
        EditText key = field("Clé payeur", Store.s(this, "key"), true);
        for (EditText e : new EditText[]{user, pass, key}) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(52));
            lp.topMargin = px(10);
            settingsBox.addView(e, lp);
        }
        CheckBox auto = new CheckBox(this);
        auto.setText("Relancer au démarrage du téléphone");
        auto.setTextColor(INK);
        auto.setChecked(Store.b(this, "autostart"));
        auto.setPadding(0, px(8), 0, px(8));
        settingsBox.addView(auto);
        settingsBox.addView(smallButton("Enregistrer", v -> {
            Store.put(this, "user", user.getText().toString().trim());
            Store.put(this, "pass", pass.getText().toString());
            Store.put(this, "key", key.getText().toString().trim());
            Store.put(this, "autostart", auto.isChecked());
            Store.status("réglages enregistrés");
            settingsBox.setVisibility(View.GONE);
        }));
        boolean empty = Store.s(this, "user").isEmpty() || Store.s(this, "key").isEmpty();
        settingsBox.setVisibility(empty ? View.VISIBLE : View.GONE);
        head.setOnClickListener(v -> settingsBox.setVisibility(settingsBox.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE));
        sc.addView(settingsBox);
        TextView note = text("Identifiant, mot de passe et clé restent chiffrés sur ce téléphone.", 12, MUTED, false);
        note.setPadding(0, px(10), 0, 0);
        sc.addView(note);
        col.addView(sc);

        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(BG);
        sv.addView(col);
        setContentView(sv);
    }

    @Override protected void onResume() { super.onResume(); h.post(tickUi); }
    @Override protected void onPause() { super.onPause(); h.removeCallbacks(tickUi); }
    private final Runnable tickUi = new Runnable() { @Override public void run() { refresh(); h.postDelayed(this, 1000); } };

    void refresh() {
        String s = Store.status();
        boolean on = PayerService.running;
        boolean bad = s.contains("déconnect") || s.contains("erreur") || s.contains("manquante") || s.contains("pas de code") || s.contains("introuvable");
        int c = !on ? MUTED : bad ? CORAL : s.contains("code") || s.contains("connexion") ? AMBER : GREEN;
        stateDot.setBackground(round(c, 99));
        stateTxt.setText(on ? cap(s) : "Arrêté");
        toggle.setText(on ? "Arrêter le payeur" : "Démarrer le payeur");
        toggle.setBackground(round(on ? 0xFFF1ECE4 : INK, 16));
        toggle.setTextColor(on ? INK : Color.WHITE);
        String listeners = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        mark(permNotif, listeners != null && listeners.contains(new ComponentName(this, OtpListener.class).flattenToString()));
        mark(permAcc, MobcashAccessibility.ready());
        mark(permBat, ((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName()));
        String seen = OtpListener.seenPkg.isEmpty() ? "" : "Dernière notification vue pendant la connexion : " + OtpListener.seenPkg + " (" + OtpListener.seenTitle + ")";
        fromPkg.setText(OtpListener.lastPkg.isEmpty() ? seen : "Dernier code lu depuis : " + OtpListener.lastPkg + (seen.isEmpty() ? "" : "\n" + seen));
    }

    static String cap(String s) { return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1); }
    void mark(TextView t, boolean ok) {
        t.setText(ok ? "✓" : "Activer");
        t.setTextColor(ok ? GREEN : Color.WHITE);
        t.setBackground(ok ? round(0xFFE6F4EE, 99) : round(INK, 99));
    }

    /* ---------- petits composants ---------- */
    int px(int v) { return Math.round(v * dp); }
    GradientDrawable round(int color, int r) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(px(r)); return g; }
    TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(sp); t.setTextColor(color);
        t.setTypeface(Typeface.create("sans-serif" + (bold ? "-medium" : ""), Typeface.NORMAL));
        return t;
    }
    LinearLayout card() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(px(18), px(18), px(18), px(18));
        GradientDrawable g = round(CARD, 20); g.setStroke(px(1), LINE);
        c.setBackground(g);
        c.setElevation(px(1));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = px(14);
        c.setLayoutParams(lp);
        return c;
    }
    TextView section(String s) { TextView t = text(s, 17, INK, true); t.setPadding(0, 0, 0, px(6)); return t; }
    TextView bigButton(String s, View.OnClickListener l) {
        TextView b = text(s, 17, Color.WHITE, true);
        b.setGravity(Gravity.CENTER); b.setBackground(round(INK, 16)); b.setOnClickListener(l);
        b.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(58)));
        return b;
    }
    TextView smallButton(String s, View.OnClickListener l) {
        TextView b = text(s, 15, Color.WHITE, true);
        b.setGravity(Gravity.CENTER); b.setPadding(px(18), 0, px(18), 0); b.setMinHeight(px(48));
        b.setBackground(round(INK, 14)); b.setOnClickListener(l);
        return b;
    }
    TextView flatButton(String s, View.OnClickListener l) {
        TextView b = text(s, 14, INK, false);
        b.setGravity(Gravity.CENTER); b.setPadding(0, px(14), 0, px(2)); b.setOnClickListener(l);
        return b;
    }
    EditText field(String hint, String val, boolean secret) {
        EditText e = new EditText(this);
        e.setHint(hint); e.setText(val); e.setTextColor(INK); e.setHintTextColor(0xFF9AA0A6); e.setTextSize(16);
        e.setInputType(secret ? InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD : InputType.TYPE_CLASS_TEXT);
        GradientDrawable g = round(0xFFFAF8F4, 14); g.setStroke(px(1), LINE);
        e.setBackground(g); e.setPadding(px(14), 0, px(14), 0);
        return e;
    }
    TextView permRow(LinearLayout parent, String title, String hint, View.OnClickListener l) {
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setPadding(0, px(10), 0, px(10));
        LinearLayout tx = new LinearLayout(this);
        tx.setOrientation(LinearLayout.VERTICAL);
        tx.addView(text(title, 15, INK, true));
        tx.addView(text(hint, 13, MUTED, false));
        r.addView(tx, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView badge = text("", 13, Color.WHITE, true);
        badge.setGravity(Gravity.CENTER); badge.setPadding(px(14), px(6), px(14), px(6));
        r.addView(badge);
        r.setOnClickListener(l);
        parent.addView(r);
        return badge;
    }

    /** Ouvre directement l'interrupteur AutoMob dans Accessibilité (sinon la liste, avec AutoMob surligné). */
    void openAccessibility() {
        ComponentName cn = new ComponentName(this, MobcashAccessibility.class);
        if (restrictedHint(this::openAccessibility)) return;
        android.widget.Toast.makeText(this, "Touchez « AutoMob », puis activez l'interrupteur.", android.widget.Toast.LENGTH_LONG).show();
        if (Build.VERSION.SDK_INT >= 31 && tryStart(new Intent("android.settings.ACCESSIBILITY_DETAILS_SETTINGS")
                .putExtra(Intent.EXTRA_COMPONENT_NAME, cn.flattenToString()))) return;
        Bundle args = new Bundle();
        args.putString(":settings:fragment_args_key", cn.flattenToString());
        Intent list = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                .putExtra(":settings:fragment_args_key", cn.flattenToString())
                .putExtra(":settings:show_fragment_args", args);
        if (!tryStart(list)) tryStart(new Intent(Settings.ACTION_SETTINGS));
    }

    /** Ouvre directement l'accès aux notifications d'AutoMob (sinon la liste). */
    void openNotifAccess() {
        ComponentName cn = new ComponentName(this, OtpListener.class);
        if (restrictedHint(this::openNotifAccess)) return;
        if (Build.VERSION.SDK_INT >= 30 && tryStart(new Intent("android.settings.NOTIFICATION_LISTENER_DETAIL_SETTINGS")
                .putExtra("android.provider.extra.NOTIFICATION_LISTENER_COMPONENT_NAME", cn.flattenToString()))) return;
        if (!tryStart(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"))) tryStart(new Intent(Settings.ACTION_SETTINGS));
    }

    /** Android 13+ : une appli installée hors Play Store doit d'abord « autoriser les paramètres restreints ».
        Au premier appui, on explique et on ouvre la fiche de l'appli ; au suivant, on va à l'autorisation. */
    boolean restrictedHint(Runnable next) {
        if (Build.VERSION.SDK_INT < 33 || Store.b(this, "restrictedDone")) return false;
        Store.put(this, "restrictedDone", true);
        new android.app.AlertDialog.Builder(this)
            .setTitle("Étape 1 : paramètres restreints")
            .setMessage("Android bloque cette autorisation pour les applis installées hors Play Store.\n\n"
                + "1. Sur la fiche d'AutoMob qui va s'ouvrir, touchez ⋮ (en haut à droite).\n"
                + "2. Choisissez « Autoriser les paramètres restreints » et confirmez.\n"
                + "3. Revenez ici et touchez de nouveau « Activer ».\n\n"
                + "Si le menu ⋮ n'a pas cette option, essayez d'abord d'activer l'autorisation une fois (elle sera grisée), puis revenez sur la fiche.")
            .setPositiveButton("Ouvrir la fiche", (d, w) -> tryStart(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))))
            .setNegativeButton("Déjà fait", (d, w) -> next.run())
            .show();
        return true;
    }

    boolean tryStart(Intent i) {
        try { i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(i); return true; }
        catch (Exception e) { return false; }
    }
}
