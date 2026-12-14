# Building for Android & iOS

Bounty Strike ships three ways on mobile:

1. **Play in the browser.** Open the server URL in Chrome (Android) or Safari (iOS). Landscape, touch controls and audio all work.
2. **Install as a PWA.** On that page: Android Chrome → ⋮ → *Install app*; iOS Safari → Share → *Add to Home Screen*. It launches full-screen and landscape.
3. **Native apps via Capacitor** (store builds, native haptics, splash screen). The native projects aren't included: Android Studio, Xcode and the platform SDKs could not run in the environment where this was built. The steps below generate them.

## Prerequisites
- Node ≥ 20, this repo, `npm install`
- Android: Android Studio (Hedgehog or newer) with SDK 34+, JDK 17
- iOS: macOS with Xcode 15+, CocoaPods (`sudo gem install cocoapods`), an Apple developer account for devices/TestFlight

## One-time setup

```bash
npm i @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios @capacitor/haptics @capacitor/splash-screen @capacitor/screen-orientation
VITE_SERVER_URL=wss://play.example.com npm run build    # bake in your deployed server
npx cap add android
npx cap add ios
npx cap sync
```

`capacitor.config.json` is already in the repo (app id `com.bountystrike.game`, `webDir: dist`, dark background). Change `appId` to your own reverse-domain id before publishing.

## Android

```bash
npx cap open android        # opens Android Studio
```

1. In `android/app/src/main/AndroidManifest.xml`, on the main `<activity>`, add `android:screenOrientation="sensorLandscape"` and keep `android:configChanges` as generated.
2. Run on a device, or build a release bundle via **Build → Generate Signed Bundle / APK** (create a keystore once and keep it safe).
3. Upload the `.aab` to the Play Console.

## iOS

```bash
npx cap open ios            # opens Xcode
```

1. Target → General → *Deployment Info*: allow only **Landscape Left/Right**; tick *Requires full screen*.
2. Signing & Capabilities → select your team.
3. Product → Archive → Distribute → App Store Connect / TestFlight.

## After every code change

```bash
VITE_SERVER_URL=wss://play.example.com npm run build && npx cap sync
```

## Native integrations already wired in the client
- **Haptics:** `client/input.js → haptic()` uses `Capacitor.Plugins.Haptics` when present and falls back to `navigator.vibrate` (Android browsers). iOS Safari has no web vibration, so haptics on iOS need the native build. Verify the plugin call on a device after `cap sync`; plugin APIs occasionally change between Capacitor majors.
- **Orientation:** the app requests landscape lock (works in installed PWAs, fullscreen Android and native).
- **Safe areas:** all screens pad with `env(safe-area-inset-*)` for notches and home indicators.
- **Audio** starts on the first tap (required by both platforms).

## Performance targets on devices
- Default quality is **Medium** on phones and **High** on desktops. Dynamic resolution then holds ~60 FPS by lowering render scale on weaker GPUs.
- Typical frame: 90–170 draw calls and 140k–300k triangles (High). Use **Low** on older devices (no bloom, 4 lights, 40% particles, sparse decor).
- These numbers were measured in software-rendered headless Chrome, not on physical phones. Real-device profiling is listed as outstanding in STATUS.md.
