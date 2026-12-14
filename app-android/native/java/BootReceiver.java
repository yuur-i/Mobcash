package dz.mobcash.agents.auto;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Relance le payeur après un redémarrage du téléphone, s'il était activé. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        try { if (Store.b(c, "autostart")) PayerService.start(c); } catch (Exception ignored) {}
    }
}
