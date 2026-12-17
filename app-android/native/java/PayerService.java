package dz.mobcash.agents.auto;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.webkit.WebView;

/**
 * Service permanent : garde managment.io ouvert en arrière-plan, se reconnecte seul
 * (identifiant + code Reddy) et paie les dépôts validés dans le bot.
 */
public class PayerService extends Service {
    static final String CH = "mobcash_auto";
    static volatile boolean running = false;
    private SiteWeb site;
    private final Handler h = new Handler(Looper.getMainLooper());
    private long codeWaitSince = 0;
    private boolean reddyOpened = false;
    private long lastRelogin = 0;

    public static void start(Context c) {
        Intent i = new Intent(c, PayerService.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }
    public static void stop(Context c) { c.stopService(new Intent(c, PayerService.class)); }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CH, "AutoMob", NotificationManager.IMPORTANCE_LOW));
        Notification n = note("Payeur actif sur managment.io");
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
        running = true; self = this;
        site = new SiteWeb(this, new WebView(this), true, this::onEvent);
        site.home();
        h.postDelayed(watch, 1000);
        h.postDelayed(beat, 5000);
        // Demandes Telegram : désormais affichées par Moby (moby-native/NotifService), plus par AutoMob.
    }

    @Override public int onStartCommand(Intent i, int f, int id) { return START_STICKY; }

    @Override public void onDestroy() {
        running = false; self = null; Store.waitingCode(false); h.removeCallbacksAndMessages(null);
        if (site != null) site.web.destroy();
        Store.status("arrêté");
        super.onDestroy();
    }

    Notification note(String text) {
        PendingIntent pi = PendingIntent.getActivity(this, 0, new Intent(this, AutoActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        return b.setContentTitle("AutoMob").setContentText(text).setSmallIcon(android.R.drawable.stat_sys_upload_done)
                .setContentIntent(pi).setOngoing(true).build();
    }
    void notifyText(String t) { getSystemService(NotificationManager.class).notify(1, note(t)); }

    /** Met la page du payeur en pause (WebView.onPause) pendant que le site est affiché à l'écran. */
    public static void pause(boolean p) {
        PayerService s = self;
        if (s == null || s.site == null) return;
        s.h.post(() -> { if (p) { s.site.web.onPause(); Store.status("payeur en pause (site affiché)"); } else { s.site.web.onResume(); Store.status("payeur actif"); } });
    }

    /** Code tapé à la main dans l'écran AutoMob. */
    static volatile PayerService self;
    public static void manualCode(String code) {
        Store.setCode(code);
        PayerService s = self;
        if (s != null && s.codeWaitSince == 0) { s.site.fillCode(code); Store.status("code envoyé au site"); }
    }

    void onEvent(String ev) {
        if (ev.equals("SYNC_OK")) { Health.loggedIn = true; Health.lastOk = System.currentTimeMillis(); return; }
        if (ev.equals("DECONNECTE")) {
            Health.loggedIn = false;
            long now = System.currentTimeMillis();
            if (now - lastRelogin < 60000) return; // pas plus d'une tentative par minute
            lastRelogin = now;
            Store.status("déconnecté : reconnexion automatique…");
            notifyText("Reconnexion au site…");
            site.home(); // le site renvoie vers sa page de connexion
        } else if (ev.equals("LOGIN_SENT")) {
            codeWaitSince = System.currentTimeMillis() - 2000; reddyOpened = false; Store.waitingCode(true);
        } else if (ev.equals("NEED_CODE")) {
            if (codeWaitSince == 0) codeWaitSince = System.currentTimeMillis() - 60000;
            Store.waitingCode(true);
        } else if (ev.startsWith("PAID:")) {
            Health.loggedIn = true; Health.lastOk = Health.lastPaid = System.currentTimeMillis(); Health.lastPaidText = ev.substring(5);
            notifyText("Payé " + ev.substring(5));
        }
    }

    /** Toutes les 30 s : demandes de paiement Telegram en attente -> notification avec boutons. */
    private final Runnable demandes = new Runnable() {
        @Override public void run() {
            final Context app = getApplicationContext();
            new Thread(() -> Requests.poll(app)).start();
            h.postDelayed(this, 30000);
        }
    };

    /** Toutes les 30 s : état envoyé à la base (Moby l'affiche) ; exécute la commande éventuelle envoyée depuis Moby. */
    private final Runnable beat = new Runnable() {
        @Override public void run() {
            final Context app = getApplicationContext();
            new Thread(() -> {
                String cmd = Health.beat(app);
                if (cmd != null) h.post(() -> command(cmd));
            }).start();
            h.postDelayed(this, 30000);
        }
    };
    void command(String cmd) {
        if (site == null) return;
        if (cmd.equals("reload")) { Store.status("relance demandée depuis Moby"); notifyText("Relance demandée depuis Moby"); site.web.onResume(); site.home(); }
        else if (cmd.equals("relogin")) { Store.status("reconnexion demandée depuis Moby"); notifyText("Reconnexion au site…"); lastRelogin = System.currentTimeMillis(); site.relogin(); }
        else if (cmd.equals("sync")) site.js("window.__mcSync && window.__mcSync()");
    }

    /** Toutes les secondes pendant une connexion : attend le code Reddy et le colle. */
    private final Runnable watch = new Runnable() {
        @Override public void run() {
            if (codeWaitSince > 0) {
                String code = Store.codeSince(codeWaitSince);
                long waited = System.currentTimeMillis() - codeWaitSince;
                if (code != null) {
                    codeWaitSince = 0; Store.waitingCode(false);
                    site.fillCode(code);
                    notifyText("Code Reddy collé, connexion…");
                } else if (!reddyOpened && waited > 15000 && MobcashAccessibility.ready()) {
                    reddyOpened = true; // pas de notification : on ouvre Reddy et on lit l'écran
                    MobcashAccessibility.fetchCodeFromReddy();
                } else if (waited > 300000) {
                    codeWaitSince = 0; Store.waitingCode(false);
                    Store.status("pas de code reçu en 5 min : tape le code dans « Code reçu » ou connecte-toi avec « Voir le site »");
                    notifyText("Connexion à faire à la main");
                }
            }
            h.postDelayed(this, 1000);
        }
    };
}
