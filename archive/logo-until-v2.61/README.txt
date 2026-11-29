OLD LABEL CHECK LOGO (used until v2.61; archived 29 Nov 2026)
A white label (tag) with a blue check on a dark background.
v2.62 replaced it with the new logo (the 4 start tiles as a clover).

TO GO BACK TO THIS LOGO
Easiest: tell Claude "revert the logo to the old one".

By hand:
1. Copy icon-192.png, icon-512.png and icon-maskable-512.png from this folder into the main folder
   (replace the new files with the same names).
2. In index.html: delete the line <link rel="icon" href="icon.svg" type="image/svg+xml">.
3. In 404.html: change both "/label-check/icon.svg" to "/label-check/icon-192.png".
4. In sw.js: raise the number in VERSION (for example label-check-v80 -> v81), so phones load the new files.
5. Run push.bat. The Android app gets the icon at its next APK build (it is made from icon-512.png).

The same 3 files are also in the git history (commit 2a4f8f5 = v2.61).
