// Ajoute au manifeste Android les permissions dont Mobcash a besoin (lancé par GitHub Actions après « cap add android »).
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
let xml = fs.readFileSync(file, 'utf8');
const perms = [
  'android.permission.INTERNET',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.CAMERA',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION',
  'android.permission.WAKE_LOCK',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.VIBRATE',
  'android.permission.READ_MEDIA_IMAGES'
];
const missing = perms.filter(p => !xml.includes(`"${p}"`));
const lines = missing.map(p => `    <uses-permission android:name="${p}" />`).join('\n');
xml = xml.replace(/<application/, (lines ? lines + '\n' : '') + '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n    <application');
fs.writeFileSync(file, xml);
console.log('Permissions ajoutées :', missing.length ? missing.join(', ') : 'aucune (déjà présentes)');
