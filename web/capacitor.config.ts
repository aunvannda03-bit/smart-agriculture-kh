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
    ...(withFirebase ? {} : { includePlugins: ['@capacitor/splash-screen', '@capacitor/status-bar'] }),
  },
  plugins: {
    SplashScreen: { launchShowDuration: 900, backgroundColor: '#1A6A45', showSpinner: false },
    StatusBar: { backgroundColor: '#FAF8F3', style: 'LIGHT', overlaysWebView: false },
    // Native Firebase sign-in; the app sends the resulting Firebase ID token to our server.
    FirebaseAuthentication: { skipNativeAuth: false, providers: ['google.com', 'phone'] },
  },
};
export default config;
