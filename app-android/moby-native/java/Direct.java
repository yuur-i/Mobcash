package dz.mobcash.agents.moby;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.security.MessageDigest;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import org.json.JSONObject;

/**
 * Notifications instantanées : connexion permanente au canal Realtime de Supabase « moby-<empreinte de la clé> ».
 * La base y envoie un signal (trigger moby_ping) à chaque nouveau message d'un groupe Telegram et à chaque décision ;
 * Moby lit alors tout de suite les demandes (Demandes.poll). Le signal ne contient aucune donnée.
 * Si la connexion tombe, NotifService repasse à la vérification toutes les 15 s, et la connexion est retentée.
 */
public final class Direct {
    static volatile boolean ouvert = false;
    static volatile long dernierSignal = 0;
    private static OkHttpClient http;
    private static WebSocket ws;
    private static final Handler h = new Handler(Looper.getMainLooper());
    private static int ref = 1;
    private static long attente = 5000;
    private static volatile boolean actif = false;
    private static volatile boolean lecture = false;
    private static Context app;

    static String sujet(String key) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(key.getBytes("UTF-8"));
            StringBuilder s = new StringBuilder();
            for (byte b : d) s.append(String.format("%02x", b));
            return "moby-" + s.substring(0, 16);
        } catch (Exception e) { return "moby-notif"; }
    }

    static synchronized void demarrer(Context c) {
        app = c.getApplicationContext();
        actif = true;
        if (ws == null) connecter();
    }

    static synchronized void arreter() {
        actif = false; ouvert = false;
        h.removeCallbacksAndMessages(null);
        if (ws != null) { try { ws.close(1000, "stop"); } catch (Exception ignored) { } ws = null; }
    }

    private static synchronized void connecter() {
        if (!actif || app == null) return;
        String key = Demandes.key(app);
        if (key.isEmpty()) return;
        if (http == null) http = new OkHttpClient.Builder().pingInterval(30, TimeUnit.SECONDS).readTimeout(0, TimeUnit.MILLISECONDS).build();
        final String topic = "realtime:" + sujet(key);
        Request r = new Request.Builder().url(Demandes.SB_URL.replace("https://", "wss://") + "/realtime/v1/websocket?apikey=" + Demandes.SB_ANON + "&vsn=1.0.0").build();
        ws = http.newWebSocket(r, new WebSocketListener() {
            @Override public void onOpen(WebSocket s, Response resp) {
                try {
                    JSONObject cfg = new JSONObject().put("broadcast", new JSONObject().put("self", false)).put("presence", new JSONObject().put("key", "")).put("private", false);
                    s.send(new JSONObject().put("topic", topic).put("event", "phx_join").put("payload", new JSONObject().put("config", cfg)).put("ref", String.valueOf(ref++)).toString());
                } catch (Exception ignored) { }
                ouvert = true; attente = 5000;
                h.postDelayed(battement, 25000);
                lire(); // rattrape ce qui est arrivé pendant la coupure
            }
            @Override public void onMessage(WebSocket s, String text) {
                try {
                    JSONObject m = new JSONObject(text);
                    if ("broadcast".equals(m.optString("event"))) { dernierSignal = System.currentTimeMillis(); lire(); }
                } catch (Exception ignored) { }
            }
            @Override public void onClosed(WebSocket s, int code, String reason) { coupe(); }
            @Override public void onFailure(WebSocket s, Throwable t, Response resp) { Demandes.lastError = "direct : " + t.getMessage(); coupe(); }
        });
    }

    private static final Runnable battement = new Runnable() {
        @Override public void run() {
            WebSocket s = ws;
            if (s == null || !ouvert) return;
            try { s.send(new JSONObject().put("topic", "phoenix").put("event", "heartbeat").put("payload", new JSONObject()).put("ref", String.valueOf(ref++)).toString()); } catch (Exception ignored) { }
            h.postDelayed(this, 25000);
        }
    };

    private static synchronized void coupe() {
        ouvert = false; ws = null;
        h.removeCallbacks(battement);
        if (!actif) return;
        h.postDelayed(Direct::connecter, attente);
        attente = Math.min(attente * 2, 120000);
    }

    /** Lecture des demandes tout de suite (une seule à la fois). */
    static void lire() {
        if (lecture || app == null) return;
        lecture = true;
        new Thread(() -> { try { Demandes.poll(app); } finally { lecture = false; } }).start();
    }

    private Direct() {}
}
