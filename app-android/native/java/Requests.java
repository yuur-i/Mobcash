package dz.mobcash.agents.auto;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.NumberFormat;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Demandes de paiement envoyées par les caissiers sur Telegram : AutoMob les lit dans le bot
 * (?app=pending) et affiche une notification « Valider et payer » / « Refuser » (?app=decide).
 * Valider a le même effet que le bouton de la carte Telegram (le paiement passe par la file du site).
 */
public final class Requests {
    static final String CH = "mobcash_demandes";
    static final String BOT = SiteWeb.SB_URL + "/functions/v1/telegram-bot";
    static volatile String lastError = "";
    private static final long FRESH_MS = 12L * 3600 * 1000; // plus vieux : seulement dans Moby

    static String http(Context c, String method, String query, JSONObject body) throws Exception {
        HttpURLConnection k = (HttpURLConnection) new URL(BOT + query).openConnection();
        k.setRequestMethod(method);
        k.setConnectTimeout(15000); k.setReadTimeout(30000);
        k.setRequestProperty("x-site-key", Store.s(c, "key"));
        k.setRequestProperty("apikey", SiteWeb.SB_ANON);
        k.setRequestProperty("Authorization", "Bearer " + SiteWeb.SB_ANON);
        if (body != null) {
            k.setDoOutput(true);
            k.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = k.getOutputStream()) { o.write(body.toString().getBytes("UTF-8")); }
        }
        int code = k.getResponseCode();
        InputStream in = code < 400 ? k.getInputStream() : k.getErrorStream();
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        if (in != null) { byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) > 0) b.write(buf, 0, n); in.close(); }
        String t = b.toString("UTF-8");
        if (code >= 400) throw new Exception("HTTP " + code + " " + t);
        return t;
    }

    static String da(long v) { return NumberFormat.getIntegerInstance(Locale.FRANCE).format(v) + " DA"; }

    /** Appelé par PayerService toutes les 30 s, hors du fil principal. */
    static void poll(Context c) {
        if (Store.s(c, "key").isEmpty()) return;
        try {
            JSONObject r = new JSONObject(http(c, "GET", "?app=pending", null));
            JSONArray items = r.optJSONArray("items");
            if (items == null) return;
            SharedPreferences p = c.getSharedPreferences("mobcash_demandes", Context.MODE_PRIVATE);
            Set<String> seen = new HashSet<>(p.getStringSet("seen", new HashSet<>()));
            Set<String> now = new HashSet<>();
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String id = it.optLong("chat_id") + ":" + it.optLong("message_id");
                now.add(id);
                if (seen.contains(id)) continue;
                long sent = 0;
                if (Build.VERSION.SDK_INT >= 26) try { sent = java.time.Instant.parse(it.optString("sent_at")).toEpochMilli(); } catch (Exception ignored) {}
                if (sent > 0 && System.currentTimeMillis() - sent > FRESH_MS) continue;
                show(c, nm, it);
            }
            // Demandes tranchées ailleurs (Telegram, Moby) : on retire leur notification.
            for (String id : seen) if (!now.contains(id)) nm.cancel(id.hashCode());
            p.edit().putStringSet("seen", now).apply();
        } catch (Exception e) {
            // Ne pas écraser l'état de connexion au site : on garde l'erreur à part (réseau lent, bot occupé…).
            lastError = e.getClass().getSimpleName() + " " + e.getMessage();
        }
    }

    static void show(Context c, NotificationManager nm, JSONObject it) throws Exception {
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel(CH, "Demandes de paiement", NotificationManager.IMPORTANCE_HIGH));
        long chat = it.optLong("chat_id"), msg = it.optLong("message_id");
        String id = chat + ":" + msg;
        StringBuilder lines = new StringBuilder();
        boolean unknown = false;
        JSONArray ops = it.optJSONArray("ops");
        if (ops != null) for (int i = 0; i < ops.length(); i++) {
            JSONObject o = ops.getJSONObject(i);
            if (!o.optBoolean("known", true)) unknown = true;
            lines.append("pay".equals(o.optString("kind")) ? "Versé " : "Dépôt ")
                 .append(da(o.optLong("amount")));
            if (!o.isNull("cashier") && !o.optString("cashier").isEmpty()) lines.append(" → ").append(o.optString("cashier"));
            if (!o.optBoolean("known", true)) lines.append(" (à saisir à la main)");
            lines.append('\n');
        }
        boolean over = it.optBoolean("over_limit");
        String title = (over ? "🛑 Hors limite · " : "💸 ") + it.optString("agent", it.optString("chat_title")) + " · " + da(it.optLong("total"));
        String text = lines.toString().trim();
        if (text.isEmpty()) text = it.optString("text");
        String big = text + "\n\n« " + it.optString("text") + " »\n" + it.optString("from_name") + " · " + it.optString("chat_title")
                + (unknown ? "\nLes lignes sans caissier ne seront pas enregistrées." : "");

        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH) : new Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.stat_notify_more).setContentTitle(title).setContentText(text)
         .setStyle(new Notification.BigTextStyle().bigText(big)).setAutoCancel(false).setCategory(Notification.CATEGORY_MESSAGE)
         .setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, AutoActivity.class), PendingIntent.FLAG_IMMUTABLE));
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH);
        b.addAction(new Notification.Action.Builder(null, over ? "⚠️ Payer quand même" : "✅ Valider et payer", act(c, "a", chat, msg)).build());
        b.addAction(new Notification.Action.Builder(null, "❌ Refuser", act(c, "x", chat, msg)).build());
        nm.notify(id.hashCode(), b.build());
    }

    static PendingIntent act(Context c, String k, long chat, long msg) {
        Intent i = new Intent(c, DecideReceiver.class).putExtra("k", k).putExtra("chat", chat).putExtra("msg", msg);
        int rc = (k + chat + ":" + msg).hashCode();
        return PendingIntent.getBroadcast(c, rc, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Réponse affichée à la place de la demande. */
    static void result(Context c, long chat, long msg, String text) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH) : new Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.stat_notify_more).setContentTitle("Demande Telegram").setContentText(text)
         .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true);
        nm.notify((chat + ":" + msg).hashCode(), b.build());
    }

    private Requests() {}
}
