# Hayahay OK starter

React + TypeScript + Vite + Capacitor starter for an offline-first Android karaoke app.

## Important status

This starter includes:
- Responsive React UI for phone, tablet, and desktop browser
- Local IndexedDB song index using Dexie
- MIDI file metadata inspection using `@tonejs/midi`
- Multi-file MIDI import (sequential processing)
- Capacitor Android project configuration
- A typed FluidSynth bridge contract
- SQLite schema draft for the native production database

It does **not yet synthesize MIDI audio**. The `FluidSynth` TypeScript bridge is a contract only. A native Android Capacitor plugin and compiled FluidSynth `.so` libraries must be added before MIDI playback, SoundFont loading, track mute, transpose, and tempo controls work.

The starter's song importer currently accepts individual `.mid` and `.midi` files. It intentionally does not extract the user's 2.16 GB ZIP in a WebView. That must be implemented as a streaming native archive importer to avoid memory exhaustion.

## Requirements

- Node.js 24 LTS recommended for current Capacitor tooling
- Android Studio with Android SDK
- JDK version required by the installed Android Gradle Plugin (use the version shown by Android Studio/Capacitor setup)
- VS Code

## Create / install

```bash
npm install
npm run dev
```

Open the local URL printed by Vite.

## Add Android

```bash
npx cap add android
npm run android:sync
npm run android:open
```

If the Android folder already exists, do not run `cap add android` again. Run `npm run android:sync`.

## Build an APK

In Android Studio:
1. Open the `android` folder.
2. Wait for Gradle sync to finish.
3. Connect a physical Android phone with USB debugging enabled.
4. Select the device and press Run for a debug install.

For a debug APK, use Build > Build Bundle(s) / APK(s) > Build APK(s).
The usual output is `android/app/build/outputs/apk/debug/app-debug.apk`.

For a signed release APK, use Build > Generate Signed Bundle / APK and create a protected keystore. Never commit the keystore or passwords to Git.

## Offline operation

The app itself should not require a server. For a truly offline installation:
- Bundle fonts, icons, and all UI assets locally. This starter uses system font fallbacks and makes no runtime web requests.
- Store imported songs in app-private storage.
- Keep the SQLite database and SoundFont files on-device.
- Do not use remote APIs for lyrics or metadata.
- Test with airplane mode enabled.

## FluidSynth native integration plan

1. Obtain/build FluidSynth for Android ABIs you intend to support (at minimum arm64-v8a; add armeabi-v7a only if needed).
2. Include FluidSynth's shared libraries and dependencies in the Android app's `jniLibs/<abi>/` folders.
3. Create a Capacitor Android plugin named `FluidSynthPlugin` in Kotlin.
4. Implement the methods declared in `src/services/fluidSynth.ts`.
5. Copy imported MIDI and SoundFont files to app-private storage and pass native file paths to the plugin.
6. Use FluidSynth's Android audio driver (Oboe is the current recommended path in its Android documentation).
7. Test audio latency, lifecycle handling, foreground/background behavior, and memory on real devices.

FluidSynth is LGPL-2.1. Review its license and the licenses of linked dependencies before distributing the APK. Keep required notices and comply with source/relinking obligations.

## Large ZIP import plan

Do not unzip 47,997 MIDI files in JavaScript memory. Implement a native streaming importer:
- Read ZIP central directory and validate entries.
- Accept only `.mid` and `.midi` files.
- Reject path traversal entries (`../`, absolute paths).
- Extract each file incrementally into app-private storage.
- Insert song rows in batches.
- Report progress and allow cancellation.
- Check available storage before extraction.
- Preserve original ZIP and never delete it automatically.
