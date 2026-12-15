package dz.mobcash.agents.auto;

import android.app.Notification;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Lit les notifications pour récupérer le code de connexion au site.
 * Accepte : toute notification de Reddy, ou, pendant une connexion en cours, toute notification
 * qui parle de code (code, OTP, vérification, код…) avec 4 à 8 chiffres.
 */
public class OtpListener extends NotificationListenerService {
    static final Pattern CODE = Pattern.compile("(?<!\\d)(\\d{4,8})(?!\\d)");
    static final Pattern WORD = Pattern.compile("(?i)code|otp|v[ée]rif|pin|код|парол|كود|رمز");
    static volatile String lastPkg = "", lastTitle = "";

    static boolean isReddy(String pkg, String text) {
        String p = pkg == null ? "" : pkg.toLowerCase();
        return p.contains("reddy") || (text != null && text.toLowerCase().contains("reddy"));
    }

    static String text(Bundle ex) {
        StringBuilder sb = new StringBuilder();
        for (String k : new String[]{Notification.EXTRA_TITLE, Notification.EXTRA_TEXT, Notification.EXTRA_BIG_TEXT, Notification.EXTRA_SUB_TEXT, Notification.EXTRA_SUMMARY_TEXT}) {
            CharSequence c = ex.getCharSequence(k);
            if (c != null) sb.append(c).append('\n');
        }
        CharSequence[] lines = ex.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (lines != null) for (CharSequence l : lines) sb.append(l).append('\n');
        Parcelable[] msgs = ex.getParcelableArray(Notification.EXTRA_MESSAGES); // style messagerie (conversation)
        if (msgs != null) for (Parcelable p : msgs) {
            if (p instanceof Bundle) { CharSequence t = ((Bundle) p).getCharSequence("text"); if (t != null) sb.append(t).append('\n'); }
        }
        return sb.toString();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (getPackageName().equals(sbn.getPackageName())) return;
            Bundle ex = sbn.getNotification().extras;
            String t = text(ex);
            boolean reddy = isReddy(sbn.getPackageName(), t);
            boolean waiting = Store.waitingCode();
            if (!reddy && !(waiting && WORD.matcher(t).find())) return;
            lastPkg = sbn.getPackageName(); lastTitle = String.valueOf(ex.getCharSequence(Notification.EXTRA_TITLE));
            String code = null;
            Matcher m = CODE.matcher(t);
            while (m.find()) code = m.group(1); // le dernier code du texte (le plus récent)
            if (code != null) { Store.setCode(code); Store.status("code reçu (" + lastPkg + ")"); }
            else if (waiting) Store.status("notification de " + lastPkg + " sans code lisible (contenu masqué ?)");
        } catch (Exception ignored) {}
    }
}
