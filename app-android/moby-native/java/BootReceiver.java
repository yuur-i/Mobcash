package dz.mobcash.agents.moby;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Relance l'écoute des demandes après un redémarrage, si Moby l'avait activée. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        try { if (!Demandes.key(c).isEmpty()) NotifService.start(c); } catch (Exception ignored) {}
    }
}
