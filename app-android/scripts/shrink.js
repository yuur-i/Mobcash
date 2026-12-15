// APK allégées (R8) pour Moby et AutoMob : ~20 Mo -> quelques Mo, pour les envoyer sur Google Drive (limite ~7 Mo).
// Règles larges : on garde Capacitor et ses plugins, AutoMob, androidx.security/tink et les ponts JavaScript.
// À lancer après `npx cap sync android`, une seule fois.
const fs = require('fs');
const path = require('path');
const app = path.join(__dirname, '..', 'android', 'app');
fs.writeFileSync(path.join(app, 'shrink-rules.pro'), [
  '-keep class dz.mobcash.agents.** { *; }',
  '-keep class com.getcapacitor.** { *; }',
  '-keep class com.capacitorjs.** { *; }',
  '-keep class com.equimaps.** { *; }',
  '-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }',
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
fs.appendFileSync(path.join(app, 'build.gradle'), `
android {
    buildTypes {
        debug { minifyEnabled true; shrinkResources true; proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'shrink-rules.pro' }
        release { minifyEnabled true; shrinkResources true; proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'shrink-rules.pro' }
    }
}
`);
console.log('Allègement R8 activé (Moby et AutoMob)');
