// Ajoute le module natif « AutoMob » (contrôle du téléphone + payeur) au projet Android généré par « cap add android ».
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const main = path.join(root, 'android', 'app', 'src', 'main');
const copyDir = (from, to) => {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(to, f));
};
copyDir(path.join(root, 'native', 'java'), path.join(main, 'java', 'dz', 'mobcash', 'agents', 'auto'));
copyDir(path.join(root, 'native', 'assets'), path.join(main, 'assets'));
copyDir(path.join(root, 'native', 'res', 'xml'), path.join(main, 'res', 'xml'));
fs.writeFileSync(path.join(main, 'res', 'values', 'mobcash_auto.xml'),
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n' +
  '    <string name="mobcash_accessibility_desc">AutoMob ouvre Reddy pour lire le code de connexion au site, puis revient dans AutoMob. Aucune autre action.</string>\n' +
  '</resources>\n');

const manifest = path.join(main, 'AndroidManifest.xml');
let xml = fs.readFileSync(manifest, 'utf8');
if (!xml.includes('dz.mobcash.agents.auto.AutoActivity')) {
  const perms = ['android.permission.FOREGROUND_SERVICE_SPECIAL_USE', 'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', 'android.permission.QUERY_ALL_PACKAGES']
    .filter((p) => !xml.includes(`"${p}"`)).map((p) => `    <uses-permission android:name="${p}" />\n`).join('');
  xml = xml.replace(/<application/, perms + '    <application');
  const comps = `
        <activity android:name="dz.mobcash.agents.auto.AutoActivity" android:label="AutoMob" android:exported="true"
            android:taskAffinity="dz.mobcash.agents.auto" android:theme="@android:style/Theme.DeviceDefault.Light.NoActionBar">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
        <activity android:name="dz.mobcash.agents.auto.SiteActivity" android:label="managment.io" android:exported="false"
            android:taskAffinity="dz.mobcash.agents.auto" />
        <service android:name="dz.mobcash.agents.auto.PayerService" android:exported="false" android:foregroundServiceType="specialUse">
            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Paiement automatique des dépôts validés sur le site du fournisseur" />
        </service>
        <service android:name="dz.mobcash.agents.auto.OtpListener" android:exported="true" android:label="AutoMob (code Reddy)"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter><action android:name="android.service.notification.NotificationListenerService" /></intent-filter>
        </service>
        <service android:name="dz.mobcash.agents.auto.MobcashAccessibility" android:exported="true" android:label="AutoMob"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter><action android:name="android.accessibilityservice.AccessibilityService" /></intent-filter>
            <meta-data android:name="android.accessibilityservice" android:resource="@xml/mobcash_accessibility" />
        </service>
        <receiver android:name="dz.mobcash.agents.auto.DecideReceiver" android:exported="false" />
        <receiver android:name="dz.mobcash.agents.auto.BootReceiver" android:exported="true">
            <intent-filter><action android:name="android.intent.action.BOOT_COMPLETED" /></intent-filter>
        </receiver>
    </application>`;
  xml = xml.replace(/\s*<\/application>/, comps);
  fs.writeFileSync(manifest, xml);
}
const gradle = path.join(root, 'android', 'app', 'build.gradle');
let g = fs.readFileSync(gradle, 'utf8');
if (!g.includes('security-crypto')) {
  g += "\ndependencies {\n    implementation 'androidx.security:security-crypto:1.0.0'\n    implementation \"androidx.webkit:webkit:$androidxWebkitVersion\"\n}\n";
  fs.writeFileSync(gradle, g);
}
// APK séparée « AutoMob » : autre identifiant d'appli, une seule icône (l'écran Auto).
// L'APK « Mobcash » normale n'a donc aucun accès sensible et Play Protect ne la bloque pas.
{
  let m = fs.readFileSync(manifest, 'utf8');
  m = m.replace(/(android:name="\.MainActivity"[\s\S]*?)<category android:name="android\.intent\.category\.LAUNCHER" \/>/, '$1');
  fs.writeFileSync(manifest, m);
  let gr = fs.readFileSync(gradle, 'utf8');
  gr = gr.replace(/applicationId "dz\.mobcash\.agents"/, 'applicationId "dz.mobcash.agents.auto"');
  fs.writeFileSync(gradle, gr);
  const strings = path.join(main, 'res', 'values', 'strings.xml');
  fs.writeFileSync(strings, fs.readFileSync(strings, 'utf8').replace('<string name="app_name">Mobcash</string>', '<string name="app_name">AutoMob</string>'));
}
// APK allégée (R8) : ~20 Mo -> quelques Mo, pour l'envoyer sur Google Drive (limite ~7 Mo).
// Règles larges : on garde tout AutoMob, Capacitor, androidx.security/tink et les ponts JavaScript.
{
  fs.writeFileSync(path.join(root, 'android', 'app', 'automob-rules.pro'), [
    '-keep class dz.mobcash.agents.auto.** { *; }',
    '-keep class com.getcapacitor.** { *; }',
    '-keep class androidx.security.crypto.** { *; }',
    '-keep class com.google.crypto.tink.** { *; }',
    '-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }',
    '-keepattributes *Annotation*,JavascriptInterface,Signature,InnerClasses,EnclosingMethod',
    '-dontwarn com.google.errorprone.annotations.**',
    '-dontwarn javax.annotation.**',
    '-dontwarn com.google.api.client.**',
    '-dontwarn org.joda.time.**',
    ''
  ].join('\n'));
  fs.appendFileSync(gradle, `
android {
    buildTypes {
        debug { minifyEnabled true; shrinkResources true; proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'automob-rules.pro' }
        release { minifyEnabled true; shrinkResources true; proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'automob-rules.pro' }
    }
}
`);
}
console.log('Module AutoMob ajouté (APK séparée dz.mobcash.agents.auto)');
