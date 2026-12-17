package dz.mobcash.agents.moby;

import android.content.pm.PackageManager;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Pont page Moby -> natif. Depuis la page :
 *   const key = await sb.rpc('app_notif_key');               // propriétaire seulement, sinon null
 *   if (key.data) await Capacitor.Plugins.MobyNotif.start({ key: key.data });
 * stop() coupe l'écoute (déconnexion), status() renvoie { running, hasKey, lastOk, lastError }.
 */
@CapacitorPlugin(name = "MobyNotif")
public class MobyNotifPlugin extends Plugin {
    @PluginMethod
    public void start(PluginCall call) {
        String key = call.getString("key", "");
        if (key == null || key.isEmpty()) { call.reject("clé manquante"); return; }
        if (Build.VERSION.SDK_INT >= 33 && getActivity() != null
            && getContext().checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED)
            getActivity().requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 4242);
        String avant = Demandes.key(getContext());
        Demandes.prefs(getContext()).edit().putString("key", key).apply();
        if (!key.equals(avant)) { Direct.arreter(); Direct.demarrer(getContext()); } // nouvelle clé = nouveau canal
        try { NotifService.start(getContext()); } catch (Exception e) { call.reject("service : " + e.getMessage()); return; }
        call.resolve(status());
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Demandes.prefs(getContext()).edit().remove("key").remove("seen").apply();
        NotifService.stop(getContext());
        call.resolve(status());
    }

    @PluginMethod
    public void status(PluginCall call) { call.resolve(status()); }

    private JSObject status() {
        JSObject o = new JSObject();
        o.put("running", NotifService.running);
        o.put("hasKey", !Demandes.key(getContext()).isEmpty());
        o.put("lastOk", Demandes.lastOk);
        o.put("lastError", Demandes.lastError);
        o.put("direct", Direct.ouvert);
        return o;
    }
}
