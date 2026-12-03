#!/usr/bin/env bash
# v2.45: builds the Label Check Android app on a GitHub runner (called by .github/workflows/apk.yml).
# Capacitor 8, "remote URL": the app opens https://harisonbd.github.io/label-check/, so new website versions arrive by
# themselves. This script makes a fresh Android project each time (nothing Android-specific is kept in the repo), adds the
# camera permission, our MainActivity (share menu for files; v2.77 ReadService: reading goes on with the screen off), the icon, the version, signs the APK with the key from the
# secrets, and puts it on the Releases page (Obtainium reads it from there).
set -euo pipefail
ROOT="$(pwd)"; HERE="$ROOT/tools/apk"; RUN="${RUN:-0}"; VER="1.0.$RUN"
if [ -z "${APK_KEYSTORE_B64:-}" ] || [ -z "${APK_KEYSTORE_PASS:-}" ]; then
  echo "::error::The secrets APK_KEYSTORE_B64 and APK_KEYSTORE_PASS are missing (repo Settings -> Secrets and variables -> Actions)."
  exit 1
fi

echo "== tools"
N22="$(ls -d /opt/hostedtoolcache/node/2[2-9].*/x64 2>/dev/null | sort -V | tail -1 || true)"   # Capacitor 8 needs Node 22+
if [ -n "$N22" ]; then export PATH="$N22/bin:$PATH"; fi
export JAVA_HOME="${JAVA_HOME_21_X64:-${JAVA_HOME:-}}"                                           # and JDK 21
export PATH="$JAVA_HOME/bin:$PATH"
node -v; java -version 2>&1 | head -1; echo "ANDROID_HOME=$ANDROID_HOME"

echo "== Capacitor project"
W="${RUNNER_TEMP:-/tmp}/lc-apk"; rm -rf "$W"; mkdir -p "$W/www"; cd "$W"
cp "$HERE/package.json" "$HERE/capacitor.config.json" .
cp "$HERE/www/index.html" www/index.html
npm install --no-audit --no-fund
npx cap add android
APPDIR="$W/android/app"; RES="$APPDIR/src/main/res"; MAN="$APPDIR/src/main/AndroidManifest.xml"

echo "== camera permission (barcode scanner, product photo)"
grep -q 'android.permission.CAMERA' "$MAN" || sed -i 's#<uses-permission android:name="android.permission.INTERNET" />#&\n    <uses-permission android:name="android.permission.CAMERA" />#' "$MAN"
grep -q 'android.permission.CAMERA' "$MAN" || { echo "::error::Could not add the camera permission"; cat "$MAN"; exit 1; }

echo "== camera app visible (v2.68): Android 11+ hides other apps unless the manifest asks. Without this, Capacitor's"
echo "   file chooser cannot find the camera app (resolveActivity = null) and opens the gallery instead of the camera."
grep -q 'android.media.action.IMAGE_CAPTURE' "$MAN" || sed -i 's#</manifest>#    <queries>\n        <intent>\n            <action android:name="android.media.action.IMAGE_CAPTURE" />\n        </intent>\n    </queries>\n</manifest>#' "$MAN"
grep -q 'android.media.action.IMAGE_CAPTURE' "$MAN" || { echo "::error::Could not add the camera <queries> (the photo buttons would open the gallery)"; cat "$MAN"; exit 1; }

echo "== MainActivity with the share menu (LCNative)"
MA="$(find "$APPDIR/src/main/java" -name MainActivity.java | head -1)"
[ -n "$MA" ] || { echo "::error::MainActivity.java not found"; find "$APPDIR/src/main" -maxdepth 6 | head -50; exit 1; }
cp "$HERE/MainActivity.java" "$MA"
mkdir -p "$RES/xml"; cp "$HERE/file_paths.xml" "$RES/xml/file_paths.xml"
grep -q 'external-files-path name="my_images" path="Pictures"' "$RES/xml/file_paths.xml" || { echo "::error::file_paths.xml needs the Pictures line, or the product photo opens the gallery instead of the camera"; exit 1; }
grep -q 'androidx.core.content.FileProvider' "$MAN" || { echo "::error::The FileProvider is not in the manifest"; cat "$MAN"; exit 1; }

echo "== reading with the screen off (v2.77, app 1.0.8): ReadService (a foreground service with a notice) + its permissions"
cp "$HERE/ReadService.java" "$(dirname "$MA")/ReadService.java"
for P in FOREGROUND_SERVICE FOREGROUND_SERVICE_DATA_SYNC WAKE_LOCK POST_NOTIFICATIONS; do
  grep -q "android.permission.$P\"" "$MAN" || sed -i "s#<uses-permission android:name=\"android.permission.INTERNET\" />#&\n    <uses-permission android:name=\"android.permission.$P\" />#" "$MAN"
  grep -q "android.permission.$P\"" "$MAN" || { echo "::error::Could not add the permission $P"; cat "$MAN"; exit 1; }
done
grep -q '.ReadService' "$MAN" || sed -i 's#</application>#    <service android:name=".ReadService" android:exported="false" android:foregroundServiceType="dataSync" />\n    </application>#' "$MAN"
grep -q '.ReadService' "$MAN" || { echo "::error::Could not add ReadService to the manifest"; cat "$MAN"; exit 1; }

echo "== version $VER ($RUN)"
sed -i -E "s/versionCode [0-9]+/versionCode $RUN/; s/versionName \"[^\"]*\"/versionName \"$VER\"/" "$APPDIR/build.gradle"
grep -E 'versionCode|versionName' "$APPDIR/build.gradle"

echo "== icon and start screen (from icon-512.png; Pillow in a small venv, no ImageMagick needed)"
if python3 -m venv "$W/venv" && "$W/venv/bin/pip" install --quiet pillow && "$W/venv/bin/python" -I "$HERE/icons.py" "$ROOT/icon-512.png" "$RES"; then
  echo "icon ok"
else
  echo "::warning::The icon step failed: the default Capacitor icon stays"
fi

echo "== build"
cd "$W/android"; chmod +x gradlew
./gradlew --no-daemon --stacktrace assembleRelease
UNS="$(find app/build/outputs/apk/release -name '*.apk' | head -1)"
[ -n "$UNS" ] || { echo "::error::No APK was built"; exit 1; }

echo "== sign"
BT="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
umask 077; printf '%s' "$APK_KEYSTORE_B64" | base64 -d > "$W/key.p12"
"$BT/zipalign" -f -p 4 "$UNS" "$W/aligned.apk"
"$BT/apksigner" sign --ks "$W/key.p12" --ks-type PKCS12 --ks-key-alias labelcheck \
  --ks-pass env:APK_KEYSTORE_PASS --key-pass env:APK_KEYSTORE_PASS --out "$W/label-check.apk" "$W/aligned.apk"
rm -f "$W/key.p12"
"$BT/apksigner" verify --print-certs "$W/label-check.apk" | grep -i 'SHA-256' | head -2
ls -la "$W/label-check.apk"

echo "== publish on the Releases page"
cd "$ROOT"
sha256sum "$W/label-check.apk" | cut -d' ' -f1 > "$W/label-check.apk.sha256"
gh release create "apk-$VER" "$W/label-check.apk" "$W/label-check.apk.sha256" --latest \
  --title "Label Check app $VER" \
  --notes "Android app for Label Check. It opens https://harisonbd.github.io/label-check/ (new versions of the website arrive by themselves). Install the APK, or let Obtainium keep it up to date: add https://github.com/harisonbd/label-check in Obtainium. Signing certificate SHA-256: see the build log."
echo "done: apk-$VER"
