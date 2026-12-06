import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.shimmer0007.shimmeros',
  appName: 'ShimmerOS',
  webDir: 'dist',
  backgroundColor: '#0f0d1a',
  android: {
    // Container queries used by the window layouts require Chromium 105+.
    minWebViewVersion: 105,
    zoomEnabled: true,
  },
  plugins: {
    SystemBars: {
      style: 'DARK',
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
