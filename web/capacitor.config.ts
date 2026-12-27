import type { CapacitorConfig } from '@capacitor/cli'

// Two store apps from one codebase. Pick with KLIK_APP:
//   npm run app:sync          -> LazeePH (passengers)      android/  ios/
//   npm run partner:sync      -> LazeePH Partner (drivers, riders, stores)  android-partner/  ios-partner/
const partner = process.env.KLIK_APP === 'partner'
// KLIK_LOCAL=1: test build that talks to XAMPP on this laptop over Wi-Fi (plain http). Never for the stores.
const local = process.env.KLIK_LOCAL === '1'

const config: CapacitorConfig = {
  appId: partner ? 'ph.klik.partner' : 'ph.klik.app',
  appName: partner ? 'LazeePH Partner' : 'LazeePH',
  webDir: partner ? 'dist-partner' : 'dist-native',
  android: { path: partner ? 'android-partner' : 'android' },
  ios: { path: partner ? 'ios-partner' : 'ios' },
  server: local ? { androidScheme: 'http', cleartext: true } : { androidScheme: 'https' },
  plugins: {
    SplashScreen: { launchShowDuration: 800, backgroundColor: partner ? '#16100C' : '#FFF4E2', showSpinner: false },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
    SocialLogin: { providers: { google: true, apple: true, facebook: false, twitter: false }, logLevel: 1 },
    LocalNotifications: { smallIcon: 'ic_stat_lazee', iconColor: '#EE6A12' },
  },
}

export default config
