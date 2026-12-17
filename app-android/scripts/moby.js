// Ajoute à Moby (APK dz.mobcash.agents) l'écoute des demandes Telegram : plugin MobyNotif + service + boutons.
// Lancé par GitHub Actions après « npx cap sync android », avant la construction de Moby.apk.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const main = path.join(root, 'android', 'app', 'src', 'main');
const dest = path.join(main, 'java', 'dz', 'mobcash', 'agents', 'moby');
fs.mkdirSync(dest, { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'moby-native', 'java')))
  fs.copyFileSync(path.join(root, 'moby-native', 'java', f), path.join(dest, f));

fs.writeFileSync(path.join(main, 'java', 'dz', 'mobcash', 'agents', 'MainActivity.java'),
`package dz.mobcash.agents;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(dz.mobcash.agents.moby.MobyNotifPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`);

const manifest = path.join(main, 'AndroidManifest.xml');
let xml = fs.readFileSync(manifest, 'utf8');
if (!xml.includes('dz.mobcash.agents.moby.NotifService')) {
  const perms = ['android.permission.FOREGROUND_SERVICE_SPECIAL_USE']
    .filter((p) => !xml.includes(`"${p}"`)).map((p) => `    <uses-permission android:name="${p}" />\n`).join('');
  xml = xml.replace(/<application/, perms + '    <application');
  xml = xml.replace(/\s*<\/application>/, `
        <service android:name="dz.mobcash.agents.moby.NotifService" android:exported="false" android:foregroundServiceType="specialUse">
            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Notifications des demandes de paiement envoyées sur Telegram" />
        </service>
        <receiver android:name="dz.mobcash.agents.moby.DecideReceiver" android:exported="false" />
        <receiver android:name="dz.mobcash.agents.moby.BootReceiver" android:exported="true">
            <intent-filter><action android:name="android.intent.action.BOOT_COMPLETED" /></intent-filter>
        </receiver>
    </application>`);
  fs.writeFileSync(manifest, xml);
}
// Canal direct (Realtime Supabase) : client WebSocket OkHttp.
const gradle = path.join(root, 'android', 'app', 'build.gradle');
let g = fs.readFileSync(gradle, 'utf8');
if (!g.includes('com.squareup.okhttp3:okhttp')) {
  g += "\ndependencies { implementation 'com.squareup.okhttp3:okhttp:4.12.0' }\n";
  fs.writeFileSync(gradle, g);
}
console.log('Moby : écoute des demandes Telegram ajoutée (plugin MobyNotif, canal direct)');
