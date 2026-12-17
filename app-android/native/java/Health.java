package dz.mobcash.agents.auto;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Build;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Santé d'AutoMob : toutes les 30 s, envoie son état à la base (rpc automob_beat) pour que Moby l'affiche
 * et que le serveur prévienne adem sur Telegram si AutoMob se tait. La réponse peut contenir une commande
 * envoyée depuis Moby (reload, relogin, sync) et demander de prendre la nouvelle clé payeur.
 */
public final class Health {
    static volatile boolean loggedIn = false;
    static volatile long lastOk = 0, lastPaid = 0;
    static volatile String lastPaidText = "", lastError = "";
    private static long lastReport = 0;

    static String rpc(String fn, JSONObject body) throws Exception {
        HttpURLConnection k = (HttpURLConnection) new URL(SiteWeb.SB_URL + "/rest/v1/rpc/" + fn).openConnection();
        k.setRequestMethod("POST");
        k.setConnectTimeout(15000); k.setReadTimeout(20000);
        k.setRequestProperty("apikey", SiteWeb.SB_ANON);
        k.setRequestProperty("Authorization", "Bearer " + SiteWeb.SB_ANON);
        k.setRequestProperty("Content-Type", "application/json");
        k.setDoOutput(true);
        try (OutputStream o = k.getOutputStream()) { o.write(body.toString().getBytes("UTF-8")); }
        int code = k.getResponseCode();
        InputStream in = code < 400 ? k.getInputStream() : k.getErrorStream();
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        if (in != null) { byte[] buf = new byte[4096]; int n; while ((n = in.read(buf)) > 0) b.write(buf, 0, n); in.close(); }
        String t = b.toString("UTF-8");
        if (code >= 400) throw new Exception(fn + " HTTP " + code + " " + t);
        return t;
    }

    static String device() { return (Build.MANUFACTURER + " " + Build.MODEL).trim(); }

    static String version(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
    }

    /** Envoie l'état ; renvoie la commande à exécuter (ou null). Appelé hors du fil principal. */
    static String beat(Context c) {
        String key = Store.s(c, "key");
        if (key.isEmpty()) return null;
        try {
            JSONObject info = new JSONObject();
            info.put("status", Store.status());
            info.put("running", PayerService.running);
            info.put("logged_in", loggedIn && System.currentTimeMillis() - lastOk < 15 * 60_000L);
            info.put("waiting_code", Store.waitingCode());
            info.put("last_ok", lastOk);
            info.put("last_paid", lastPaid);
            info.put("last_paid_text", lastPaidText);
            info.put("last_error", lastError);
            info.put("version", version(c));
            Intent bat = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (bat != null) {
                int lvl = bat.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), scale = bat.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                if (lvl >= 0 && scale > 0) info.put("battery", Math.round(lvl * 100f / scale));
                int st = bat.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                info.put("charging", st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL);
            }
            JSONObject b = new JSONObject();
            b.put("p_key", key); b.put("p_device", device()); b.put("p_info", info);
            JSONObject r = new JSONObject(rpc("automob_beat", b));
            if (r.optBoolean("refresh_key")) refreshKey(c);
            String cmd = r.optString("cmd", "");
            return cmd.isEmpty() || "null".equals(cmd) ? null : cmd;
        } catch (Exception e) {
            lastError = String.valueOf(e.getMessage());
            return null;
        }
    }

    /** Échange la clé enregistrée contre la clé actuelle (changement de clé sans rien retaper). */
    static void refreshKey(Context c) {
        try {
            JSONObject b = new JSONObject();
            b.put("p_key", Store.s(c, "key"));
            String k = rpc("site_key_refresh", b).trim().replace("\"", "");
            if (k.matches("[0-9a-f]{32,128}")) Store.put(c, "key", k);
        } catch (Exception ignored) { /* clé refusée : rien à faire, l'état le montrera */ }
    }

    /** Journal des erreurs (app_errors), au plus une fois par minute. */
    static void report(Context c, String msg) {
        lastError = msg;
        long now = System.currentTimeMillis();
        if (now - lastReport < 60_000L) return;
        lastReport = now;
        final Context app = c.getApplicationContext();
        new Thread(() -> {
            try {
                JSONObject b = new JSONObject();
                b.put("p_key", Store.s(app, "key")); b.put("p_src", "automob"); b.put("p_msg", msg);
                b.put("p_info", new JSONObject().put("device", device()).put("version", version(app)));
                rpc("log_error_key", b);
            } catch (Exception ignored) { }
        }).start();
    }

    private Health() {}
}
