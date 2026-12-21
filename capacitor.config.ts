import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.ridelab.trainer',
  appName: 'RideLab',
  webDir: 'dist',
  ios: { contentInset: 'never', backgroundColor: '#22282d' },
};
export default config;
