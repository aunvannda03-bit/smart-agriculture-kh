import type { CapacitorConfig } from '@capacitor/cli';

// Android app wrapper. The web build (dist/) is bundled inside the APK, so the app opens offline.
const config: CapacitorConfig = {
  appId: 'kh.smartagri.app',
  appName: 'កសិកម្មឆ្លាតវៃ',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: {
    SplashScreen: { launchShowDuration: 900, backgroundColor: '#1A6A45', showSpinner: false },
    StatusBar: { backgroundColor: '#FAF8F3', style: 'LIGHT', overlaysWebView: false },
  },
};
export default config;
