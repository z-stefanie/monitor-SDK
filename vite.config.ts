import { defineConfig } from 'vite';
import { resolve } from 'path';
import dts from 'vite-plugin-dts';

export default defineConfig({
  plugins: [
    dts({
      include: ['src/**/*.ts'],
      outDir: 'dist',
      tsconfigPath: './tsconfig.json',
    }),
  ],
  build: {
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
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
