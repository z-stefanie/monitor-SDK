import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.js'),
      name: 'MonitorSDK',
      formats: ['es', 'umd'],
      fileName: (format) => `monitor-sdk.${format}.js`,
    },
  },
  server: {
    port: 3000,
    open: true,
  },
});
