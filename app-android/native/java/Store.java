package dz.mobcash.agents.auto;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKeys;

/** Réglages de l'automatisation, chiffrés sur le téléphone (jamais envoyés à la base). */
public final class Store {
    private static SharedPreferences prefs;

    public static synchronized SharedPreferences get(Context c) {
        if (prefs == null) {
            try {
                String key = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC);
                prefs = EncryptedSharedPreferences.create("mobcash_auto", key, c.getApplicationContext(),
                        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
            } catch (Exception e) {
                throw new RuntimeException("Stockage chiffré indisponible", e);
            }
        }
        return prefs;
    }

    public static String s(Context c, String k) { return get(c).getString(k, ""); }
    public static void put(Context c, String k, String v) { get(c).edit().putString(k, v).apply(); }
    public static boolean b(Context c, String k) { return get(c).getBoolean(k, false); }
    public static void put(Context c, String k, boolean v) { get(c).edit().putBoolean(k, v).apply(); }

    /* Dernier code reçu (notification Reddy ou écran Reddy) */
    private static volatile String lastCode = null;
    private static volatile long lastCodeAt = 0;
    public static void setCode(String code) { lastCode = code; lastCodeAt = System.currentTimeMillis(); }
    /** Code reçu après « since » (ms), sinon null. */
    public static String codeSince(long since) { return (lastCode != null && lastCodeAt >= since) ? lastCode : null; }

    /* Connexion en attente d'un code (rempli par PayerService) */
    private static volatile boolean waiting = false;
    private static volatile long waitSince = Long.MAX_VALUE;
    public static void waitingCode(boolean w) {
        if (w && !waiting) waitSince = System.currentTimeMillis() - 2000;
        if (!w) waitSince = Long.MAX_VALUE;
        waiting = w;
    }
    /** Début de l'attente du code (ms) ; Long.MAX_VALUE hors connexion. */
    public static long waitSince() { return waitSince; }
    public static boolean waitingCode() { return waiting; }

    /* État affiché dans l'écran AutoMob */
    private static volatile String status = "arrêté";
    public static void status(String s) { status = s; }
    public static String status() { return status; }

    private Store() {}
}
