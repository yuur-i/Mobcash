# Mobcash Android

Petite app Android qui ouvre la v2 en ligne (`https://yuur-i.github.io/Mobcash/app/`) et lui donne les accès du téléphone :
notifications, appareil photo, position GPS (aussi écran éteint pour la tournée). Les données restent dans la même base Supabase.

Comme l'app charge la v2 en ligne, vos envois sur GitHub arrivent dans l'app sans réinstaller. Il ne faut une nouvelle APK
que si ce dossier change (permissions, icône, nouveaux modules natifs).

## Récupérer l'APK
GitHub > onglet **Actions** > « android-apk » > dernière exécution > artefact **Mobcash-apk**,
ou **Releases** > « android-latest » une fois fusionné dans main.

## Installer sur un téléphone
1. Ouvrir le fichier `Mobcash.apk` sur le téléphone Android.
2. Autoriser « installer des applis inconnues » pour le navigateur ou le gestionnaire de fichiers.
3. Ouvrir Mobcash, se connecter comme d'habitude, accepter notifications, appareil photo et position.

## Réglages GitHub (Settings > Secrets and variables > Actions)
- `ANDROID_KEYSTORE_B64` et `ANDROID_KEYSTORE_PASS` : clé de signature fixe. Sans elle on obtient une APK de test,
  et chaque nouvelle version oblige à désinstaller l'ancienne.
- `GOOGLE_SERVICES_JSON` : contenu du fichier Firebase (gratuit) pour les notifications push app fermée.

## Mobcash Auto (contrôle du téléphone)
Une 2e icône « Mobcash Auto » s'installe avec l'app. Elle garde managment.io ouvert en arrière-plan, se reconnecte seule
(identifiant + mot de passe enregistrés chiffrés sur le téléphone, code lu dans la notification Reddy ou en ouvrant Reddy
par l'accessibilité) et paie les dépôts validés dans le bot, avec les mêmes règles que le payeur Tampermonkey du PC
(file `site_claim` / `site_done`, plafond, jamais de nouvel essai automatique en cas de doute). Les deux payeurs peuvent
tourner en même temps : chaque dépôt n'est pris qu'une fois.

Code : `native/` (Java + script injecté), ajouté au projet Android par `scripts/native.js`.
La clé payeur n'est pas dans ce dépôt public : elle se colle dans l'écran Mobcash Auto.
