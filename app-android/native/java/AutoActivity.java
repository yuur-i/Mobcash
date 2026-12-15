package dz.mobcash.agents.auto;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Écran « Mobcash Auto » : réglages, autorisations, démarrage du payeur. */
public class AutoActivity extends Activity {
    private TextView state, perms;
    private Button toggle;
    private final Handler h = new Handler(Looper.getMainLooper());

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(pad, pad * 2, pad, pad);
        col.setBackgroundColor(Color.parseColor("#070b1a"));

        col.addView(text("Mobcash Auto", 24, true));
        col.addView(text("Le téléphone se connecte seul à managment.io (code Reddy compris) et paie les dépôts validés dans le bot. Identifiants chiffrés sur ce téléphone uniquement.", 14, false));

        state = text("", 15, true); state.setTextColor(Color.parseColor("#8fe3b0"));
        col.addView(state);

        EditText user = field("Identifiant du site", Store.s(this, "user"), false);
        EditText pass = field("Mot de passe du site", Store.s(this, "pass"), true);
        EditText key = field("Clé payeur (donnée par Claude)", Store.s(this, "key"), true);
        col.addView(user); col.addView(pass); col.addView(key);
        CheckBox auto = new CheckBox(this);
        auto.setText("Relancer le payeur au démarrage du téléphone");
        auto.setTextColor(Color.WHITE);
        auto.setChecked(Store.b(this, "autostart"));
        col.addView(auto);
        col.addView(button("Enregistrer", v -> {
            Store.put(this, "user", user.getText().toString().trim());
            Store.put(this, "pass", pass.getText().toString());
            Store.put(this, "key", key.getText().toString().trim());
            Store.put(this, "autostart", auto.isChecked());
            Store.status("réglages enregistrés");
        }));

        EditText code = field("Code reçu (si non lu automatiquement)", "", false);
        code.setInputType(InputType.TYPE_CLASS_NUMBER);
        col.addView(code);
        col.addView(button("Envoyer ce code au site", v -> {
            String c = code.getText().toString().replaceAll("\\D", "");
            if (c.length() >= 4) { PayerService.manualCode(c); code.setText(""); }
        }));
        toggle = button("", v -> {
            if (PayerService.running) PayerService.stop(this); else PayerService.start(this);
            h.postDelayed(this::refresh, 500);
        });
        col.addView(toggle);
        col.addView(button("Voir le site (connexion à la main)", v -> startActivity(new Intent(this, SiteActivity.class))));

        col.addView(text("Autorisations", 18, true));
        perms = text("", 14, false);
        col.addView(perms);
        col.addView(button("1. Lire les notifications (code Reddy)", v -> startActivity(new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"))));
        col.addView(button("2. Accessibilité (ouvrir Reddy et basculer)", v -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))));
        col.addView(button("3. Ne pas couper en arrière-plan (batterie)", v -> {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()));
            startActivity(i);
        }));
        col.addView(button("4. Paramètres restreints (Android 13+) : Infos de l'appli > ⋮", v -> {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        }));
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);

        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(Color.parseColor("#070b1a"));
        sv.addView(col);
        setContentView(sv);
    }

    @Override protected void onResume() { super.onResume(); h.post(tickUi); }
    @Override protected void onPause() { super.onPause(); h.removeCallbacks(tickUi); }
    private final Runnable tickUi = new Runnable() { @Override public void run() { refresh(); h.postDelayed(this, 1000); } };

    void refresh() {
        state.setText("État : " + Store.status());
        toggle.setText(PayerService.running ? "Arrêter le payeur" : "Démarrer le payeur");
        String listeners = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        boolean notif = listeners != null && listeners.contains(new ComponentName(this, OtpListener.class).flattenToString());
        boolean acc = MobcashAccessibility.ready();
        boolean bat = ((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName());
        perms.setText((notif ? "✓" : "✗") + " Notifications   " + (acc ? "✓" : "✗") + " Accessibilité   " + (bat ? "✓" : "✗") + " Batterie"
                + (OtpListener.lastPkg.isEmpty() ? "" : "\nDernier code lu depuis : " + OtpListener.lastPkg));
    }

    TextView text(String s, int sp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(sp); t.setTextColor(Color.WHITE);
        if (bold) t.setTypeface(null, android.graphics.Typeface.BOLD);
        t.setPadding(0, 12, 0, 12);
        return t;
    }
    EditText field(String hint, String val, boolean secret) {
        EditText e = new EditText(this);
        e.setHint(hint); e.setText(val); e.setTextColor(Color.WHITE); e.setHintTextColor(Color.GRAY);
        e.setInputType(secret ? InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD : InputType.TYPE_CLASS_TEXT);
        return e;
    }
    Button button(String s, View.OnClickListener l) {
        Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setOnClickListener(l); return b;
    }
}
