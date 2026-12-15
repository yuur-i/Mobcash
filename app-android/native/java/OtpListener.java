package dz.mobcash.agents.auto;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Lit les notifications de l'appli Reddy pour récupérer le code de connexion au site. */
public class OtpListener extends NotificationListenerService {
    static final Pattern CODE = Pattern.compile("(?<!\\d)(\\d{4,8})(?!\\d)");

    static boolean isReddy(String pkg, String text) {
        String p = pkg == null ? "" : pkg.toLowerCase();
        return p.contains("reddy") || (text != null && text.toLowerCase().contains("reddy"));
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            Bundle ex = sbn.getNotification().extras;
            String text = String.valueOf(ex.getCharSequence(Notification.EXTRA_TITLE)) + " "
                    + String.valueOf(ex.getCharSequence(Notification.EXTRA_TEXT)) + " "
                    + String.valueOf(ex.getCharSequence(Notification.EXTRA_BIG_TEXT));
            if (!isReddy(sbn.getPackageName(), text)) return;
            Matcher m = CODE.matcher(text);
            if (m.find()) { Store.setCode(m.group(1)); Store.status("code Reddy reçu"); }
        } catch (Exception ignored) {}
    }
}
