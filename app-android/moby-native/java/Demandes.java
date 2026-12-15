package dz.mobcash.agents.moby;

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
 * Demandes de paiement envoyées par les caissiers sur Telegram : Moby les lit dans le bot
 * (?app=pending) et affiche une notification « Valider et payer » / « Refuser » (?app=decide).
 * Valider a le même effet que le bouton de la carte Telegram (le paiement passe par la file du site, payé par AutoMob).
 * La clé vient de la base (rpc app_notif_key, propriétaire seulement), donnée par la page Moby via MobyNotif.start.
 */
public final class Demandes {
    static final String CH = "moby_demandes";
    static final String SB_URL = "https://uaqevoulcbiphgdmwyev.supabase.co";
    static final String SB_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhcWV2b3VsY2JpcGhnZG13eWV2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcwMTA1MzMsImV4cCI6MjExMjU4NjUzM30.POwXGpxuLqxeNmMCRr991DKnKVm9Ij3GW_tbIVTJAgo";
    static final String BOT = SB_URL + "/functions/v1/telegram-bot";
    static volatile String lastError = "";
    static volatile long lastOk = 0;
    private static final long FRESH_MS = 12L * 3600 * 1000;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("moby_notif", Context.MODE_PRIVATE); }
    static String key(Context c) { return prefs(c).getString("key", ""); }

    static String http(Context c, String method, String query, JSONObject body) throws Exception {
        HttpURLConnection k = (HttpURLConnection) new URL(BOT + query).openConnection();
        k.setRequestMethod(method);
        k.setConnectTimeout(15000); k.setReadTimeout(30000);
        k.setRequestProperty("x-site-key", key(c));
        k.setRequestProperty("apikey", SB_ANON);
        k.setRequestProperty("Authorization", "Bearer " + SB_ANON);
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

    static void channel(Context c) {
        if (Build.VERSION.SDK_INT >= 26)
            c.getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CH, "Demandes de paiement", NotificationManager.IMPORTANCE_HIGH));
    }

    static PendingIntent openMoby(Context c) {
        Intent i = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (i == null) i = new Intent();
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Appelé par NotifService toutes les 30 s, hors du fil principal. */
    static void poll(Context c) {
        if (key(c).isEmpty()) return;
        try {
            JSONObject r = new JSONObject(http(c, "GET", "?app=pending&recent=1", null));
            JSONArray items = r.optJSONArray("items");
            if (items == null) return;
            SharedPreferences p = prefs(c);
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
            // Demandes tranchées ailleurs (Telegram, autre téléphone) : on retire leur notification.
            for (String id : seen) if (!now.contains(id)) nm.cancel(id.hashCode());
            p.edit().putStringSet("seen", now).apply();
            decided(c, nm, r.optJSONArray("decided"));
            lastError = ""; lastOk = System.currentTimeMillis();
        } catch (Exception e) {
            lastError = e.getClass().getSimpleName() + " " + e.getMessage();
        }
    }

    /**
     * Demandes déjà tranchées par quelqu'un d'autre (ex. Salim sur sa carte Telegram, souvent en moins de 30 s) :
     * notification d'information « Validé par Salim », une seule fois par demande. Les décisions d'adem sont ignorées.
     */
    static void decided(Context c, NotificationManager nm, JSONArray list) throws Exception {
        if (list == null) return;
        SharedPreferences p = prefs(c);
        boolean first = !p.getBoolean("decInit", false);
        Set<String> done = new HashSet<>(p.getStringSet("dec", new HashSet<>()));
        Set<String> keep = new HashSet<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject it = list.getJSONObject(i);
            String id = it.optLong("chat_id") + ":" + it.optLong("message_id");
            keep.add(id);
            if (first || done.contains(id)) continue;
            String who = it.isNull("decided_by") ? "" : it.optString("decided_by");
            if (who.toLowerCase(Locale.ROOT).contains("adem")) continue;
            channel(c);
            boolean ok = "a".equals(it.optString("decision"));
            String title = (ok ? "✅ Validé" : "❌ Refusé") + (who.isEmpty() ? "" : " par " + who) + " · "
                + it.optString("agent", it.optString("chat_title")) + " · " + da(it.optLong("total"));
            String text = "« " + it.optString("text") + " » · " + it.optString("chat_title");
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH) : new Notification.Builder(c);
            b.setSmallIcon(android.R.drawable.stat_notify_more).setContentTitle(title).setContentText(text)
             .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(openMoby(c));
            nm.notify(id.hashCode(), b.build());
        }
        p.edit().putStringSet("dec", keep).putBoolean("decInit", true).apply();
    }

    static void show(Context c, NotificationManager nm, JSONObject it) throws Exception {
        channel(c);
        long chat = it.optLong("chat_id"), msg = it.optLong("message_id");
        String id = chat + ":" + msg;
        StringBuilder lines = new StringBuilder();
        boolean unknown = false;
        JSONArray ops = it.optJSONArray("ops");
        if (ops != null) for (int i = 0; i < ops.length(); i++) {
            JSONObject o = ops.getJSONObject(i);
            if (!o.optBoolean("known", true)) unknown = true;
            lines.append("pay".equals(o.optString("kind")) ? "Versé " : "Dépôt ").append(da(o.optLong("amount")));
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
         .setContentIntent(openMoby(c));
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
        channel(c);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH) : new Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.stat_notify_more).setContentTitle("Demande Telegram").setContentText(text)
         .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(openMoby(c));
        nm.notify((chat + ":" + msg).hashCode(), b.build());
    }

    private Demandes() {}
}
