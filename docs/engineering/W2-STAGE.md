# W2: Android app and Sign in with Google

Built 2026-12-24 on the owner's approval. **Waiting for review.** Nothing committed. No milestone status changed.

## Built
- `POST /auth/google` and `GET /auth/google/client` (ADR-124). Off unless `GOOGLE_CLIENT_ID` is set.
- `frontend/web/android`: Capacitor project, application ID `app.femme.demo`. The screens are packed into the APK; nothing is exposed to the network.
- The Google button uses the phone's account picker (`@capawesome/capacitor-google-sign-in`). In a browser it says it works in the phone app.

The architecture documents planned React Native (Expo). The owner approved Capacitor for this build (2026-12-24).

## Checked
- Unit: 3623 passed, 1 skipped. E2e: Google, authentication and enumeration specs passed. `next build` clean. Full e2e suite not run.

## Speed and quality
Owner decision (2026-12-24): no loss of quality where a phone can manage it. This replaces a first fix that drew every phone smaller (that fix took the realme 9i from 6 to 30 pictures a second on the first screen).

- The figure is built on the computer (`npm run bake`, `public/figure.bin`, 11 MB) and loaded ready-made.
- Every device starts at full quality. Under about 22 pictures a second it steps down once, then once more, and remembers.
- Checked in the built-in browser: full quality 780×1688; both lighter levels draw without graphics errors. The automatic stepping and the ready-made figure have not been confirmed on a phone.

## The APK
`npm run apk` in `frontend/web` builds `android/app/build/outputs/apk/debug/app-debug.apk` (13 MB, Android 8 or later). The screens and figure are inside it. It talks to the backend at `NEXT_PUBLIC_FEMME_SERVER`, by default `http://127.0.0.1:4000`, so **this build works only with the laptop over USB**. How other phones reach the backend is not decided. It is a debug build and allows unencrypted traffic: for demonstration only.

## Not done
- On the phone (realme 9i, Android 13, 2026-12-24) only the first screen has been checked: debug build installed, 3D intro draws. The other screens are not yet checked there.
- **Real Google sign-in not tried**: the tests sign their own tokens. `GOOGLE_CLIENT_ID` is set; the Android client (package `app.femme.demo`, debug-keystore SHA-1) is still to be created by the owner.
- No nonce binding the token to one attempt.
- The backend runs on the laptop; hosting is not set up.

## Run on the phone
1. Android Studio installed; USB debugging on; phone connected.
2. `femme-api` running.
3. In `frontend/web`: `npm run android:run` (needs `adb` and Android Studio's Java on the path).
