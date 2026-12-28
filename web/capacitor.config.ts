import { existsSync } from 'node:fs';
import type { CapacitorConfig } from '@capacitor/cli';

// Android app wrapper. The web build (dist/) is bundled inside the APK, so the app opens offline.
// Firebase (sign-in, as in the Digital Care app) is included only when android/app/google-services.json
// exists — CI writes it from the GOOGLE_SERVICES_JSON secret. Without it the native Firebase plugin is
// left out, because Firebase cannot start without its config.
const withFirebase = existsSync('android/app/google-services.json');

const config: CapacitorConfig = {
  appId: 'kh.smartagri.app',
  appName: 'កសិកម្មឆ្លាតវៃ',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    ...(withFirebase ? {} : { includePlugins: ['@capacitor/app', '@capacitor/filesystem', '@capacitor/local-notifications', '@capacitor/share', '@capacitor/splash-screen', '@capacitor/status-bar'] }),
  },
  plugins: {
    // Edge-to-edge on Android 15+: Capacitor passes the status/navigation bar sizes to CSS (--safe-area-inset-*).
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover' },
    // The app hides the splash itself as soon as its opening animation (same green) is on screen.
    SplashScreen: { launchShowDuration: 3000, launchAutoHide: true, backgroundColor: '#1A6A45', showSpinner: false },
    StatusBar: { backgroundColor: '#FAF8F3', style: 'LIGHT', overlaysWebView: false },
    // Native Google account picker only; the Firebase JS SDK signs in with the result (lib/firebase.ts),
    // so Firestore and the app share one Firebase session.
    // Rain alerts (lib/rainAlerts.ts): white rain-cloud icon, app green.
    LocalNotifications: { smallIcon: 'ic_stat_rain', iconColor: '#1A6A45' },
    FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] },
  },
};
export default config;
