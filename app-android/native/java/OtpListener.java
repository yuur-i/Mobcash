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
    static final Pattern WORD = Pattern.compile("(?i)code|otp|v[ée]rif|pin|auth|код|парол|كود|رمز");
    static volatile String lastPkg = "", lastTitle = "", seenPkg = "", seenTitle = "";

    /** Messageries : leurs groupes sont pleins de montants (100000, 1650000…), jamais une source de code sans le mot « code ». */
    static final Pattern MESSENGER = Pattern.compile("(?i)telegram|whatsapp|com\\.facebook\\.orca|viber|signal|imo\\.android|snapchat|instagram");
    static boolean messenger(String pkg) { return pkg != null && MESSENGER.matcher(pkg).find(); }

    static String knownPkg(android.content.Context c) {
        String p = c.getSharedPreferences("mobcash_otp", MODE_PRIVATE).getString("pkg", "§");
        if (messenger(p)) { c.getSharedPreferences("mobcash_otp", MODE_PRIVATE).edit().remove("pkg").apply(); return "§"; } // ancienne mémoire erronée
        return p;
    }

    /** Nom affiché de l'appli (« Reddy »), le nom de paquet ne contient pas forcément « reddy ». */
    String appLabel(String pkg) {
        try { android.content.pm.PackageManager pm = getPackageManager(); return String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0))); }
        catch (Exception e) { return ""; }
    }

    static int countCodes(String t) { Matcher m = CODE.matcher(t); int n = 0; while (m.find()) n++; return n; }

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
            String pkg = sbn.getPackageName();
            boolean msgr = messenger(pkg);
            // Une messagerie n'est « Reddy » que si le texte le dit ; sinon n'importe quel montant d'un groupe passerait pour un code.
            boolean reddy = msgr ? isReddy("", t) : (isReddy(pkg, t) || isReddy(appLabel(pkg), null) || pkg.equals(knownPkg(this)));
            boolean waiting = Store.waitingCode();
            // Code périmé : une notification postée avant le début de la connexion n'est jamais prise.
            if (!reddy && sbn.getPostTime() < Store.waitSince()) return;
            boolean ongoing = (sbn.getNotification().flags & Notification.FLAG_ONGOING_EVENT) != 0;
            if (waiting && !ongoing) { seenPkg = sbn.getPackageName(); seenTitle = String.valueOf(ex.getCharSequence(Notification.EXTRA_TITLE)); }
            // Pendant une connexion en cours (5 min max après l'envoi du mot de passe), on accepte aussi
            // toute notification de message qui contient un seul nombre de 4 à 8 chiffres, même sans le mot « code ».
            boolean lone = waiting && !ongoing && !msgr && t.length() < 400 && countCodes(t) == 1;
            if (!reddy && !(waiting && WORD.matcher(t).find()) && !lone) return;
            lastPkg = sbn.getPackageName(); lastTitle = String.valueOf(ex.getCharSequence(Notification.EXTRA_TITLE));
            String code = null;
            Matcher m = CODE.matcher(t);
            while (m.find()) code = m.group(1); // le dernier code du texte (le plus récent)
            if (code != null) {
                Store.setCode(code); Store.status("code reçu (" + lastPkg + "), envoi au site…");
                if (!msgr) getSharedPreferences("mobcash_otp", MODE_PRIVATE).edit().putString("pkg", lastPkg).apply(); // appli du code retenue (jamais une messagerie)
            }
            else if (waiting) Store.status("notification de " + lastPkg + " sans code lisible (contenu masqué ?)");
        } catch (Exception ignored) {}
    }
}
