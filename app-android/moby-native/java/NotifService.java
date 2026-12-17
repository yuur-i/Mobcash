package dz.mobcash.agents.moby;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/** Tourne en arrière-plan (notification discrète) : demandes Telegram reçues tout de suite par le canal direct (Direct), vérification toutes les 15 s s'il est coupé. */
public class NotifService extends Service {
    static final String CH = "moby_veille";
    static volatile boolean running = false;
    private final Handler h = new Handler(Looper.getMainLooper());

    static void start(Context c) {
        Intent i = new Intent(c, NotifService.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    static void stop(Context c) { c.stopService(new Intent(c, NotifService.class)); }

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel(CH, "Moby en veille", NotificationManager.IMPORTANCE_MIN));
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        Notification n = b.setSmallIcon(android.R.drawable.stat_notify_sync_noanim).setContentTitle("Moby")
            .setContentText("À l'écoute des demandes Telegram").setOngoing(true).setContentIntent(Demandes.openMoby(this)).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(7, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(7, n);
        running = true;
        Direct.demarrer(this);
        h.post(tick);
    }

    /** Canal direct ouvert : simple contrôle toutes les 2 min. Sinon : vérification toutes les 15 s comme avant. */
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!running) return;
            Direct.lire();
            h.postDelayed(this, Direct.ouvert ? 120000 : 15000);
        }
    };

    @Override public int onStartCommand(Intent i, int f, int id) { return START_STICKY; }

    @Override public void onDestroy() { running = false; Direct.arreter(); h.removeCallbacksAndMessages(null); super.onDestroy(); }

    @Override public IBinder onBind(Intent i) { return null; }
}
