# Cashly V8.2 on Android

Use the versioned build, permissions and device instructions in [Cashly V8.2 SMS tracking](../CASHLY_V8_2_SMS_TRACKING.md).

From the repository root, install the locked app dependencies with `npm ci --prefix app`. Run `npm run android:prepare --prefix app` to stage the app and register the native plugins, broadcast receiver and WorkManager task. The generated Android project is in `app/android`. Open that folder in Android Studio or use its Gradle wrapper.

The native bridge handles opt-in, permission status, reconciliation and a private event queue. The one-time setup lives in Account → Preferences → Automatic SMS tracking. Browser installations offer manual paste and entry.
