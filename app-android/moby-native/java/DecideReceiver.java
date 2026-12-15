package dz.mobcash.agents.moby;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import org.json.JSONObject;

/** Bouton d'une notification de demande : « a » = valider et payer, « x » = refuser. */
public class DecideReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        final String k = i.getStringExtra("k");
        final long chat = i.getLongExtra("chat", 0), msg = i.getLongExtra("msg", 0);
        if (!"a".equals(k) && !"x".equals(k)) return;
        final PendingResult pr = goAsync();
        final Context app = c.getApplicationContext();
        Demandes.result(app, chat, msg, "a".equals(k) ? "Validation en cours…" : "Refus en cours…");
        new Thread(() -> {
            String out;
            try {
                JSONObject body = new JSONObject().put("k", k).put("chat_id", chat).put("message_id", msg).put("who", "adem (Moby)");
                JSONObject r = new JSONObject(Demandes.http(app, "POST", "?app=decide", body));
                if (r.optBoolean("ok")) out = r.optString("message", "a".equals(k) ? "Validé : paiement en file sur le site." : "Refusé.");
                else if ("already_decided".equals(r.optString("error"))) out = "Déjà traitée ailleurs (Telegram ou autre téléphone).";
                else out = "Erreur : " + r.optString("error", r.toString());
            } catch (Exception e) { out = "Erreur réseau : " + e.getMessage() + ". Rien n'a été validé, réessaie depuis Telegram."; }
            Demandes.result(app, chat, msg, out);
            pr.finish();
        }).start();
    }
}
