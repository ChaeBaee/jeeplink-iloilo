# JeepLink for Android

The app loads a copy of the Django offline export into Android System WebView. The build includes just the planner HTML asset, including its map library and data. No Django server runs on the phone. External HTTPS links open in the system browser. Location is optional. Only the local app origin can request foreground location when a rider taps the location button. The app requests no background location or internet permission.

## Build a test APK

Install JDK 17, Gradle 8.13, Android SDK platform 36 and Build Tools 35.0.0. Set `ANDROID_HOME` to your SDK. Follow the [project setup](../README.md#run-on-windows) through `seed_city`. From the repository root in PowerShell, run

```powershell
.\.venv\Scripts\python.exe manage.py export_offline --android
gradle -p android assembleDebug
```

Open `android/app/build/outputs/apk/debug/app-debug.apk` on a compatible Android device. You can also open the `android` directory in Android Studio after exporting the planner. Re-export before rebuilding when data, scripts or templates change.

## Test

With an emulator or test phone connected, run `gradle -p android connectedDebugAndroidTest`. The Android workflow builds the APK, checks its signature, compares the bundled HTML against the Django export and checks Pavia routes, a Leganes pin search, walking paths and theme switching in airplane mode.

This build is for sideloaded testing. Each fresh GitHub runner generates a debug key. Keep any production signing keys outside the repository.
