import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const host = { host: '0.0.0.0', allowedHosts: ['.e2b.app'] };
const tauriHost = process.env.TAURI_DEV_HOST;
// In development the app talks to the reference licence service through this
// origin, so the activation flow works without configuring CORS or URLs.
const licenseProxy = {
  '/license-api': {
    target: process.env.A0_LICENSE_PROXY ?? 'http://127.0.0.1:8787',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/license-api/, ''),
  },
};

/** Keep the third-party license texts with both deployment formats, even offline. */
function notices(): Plugin {
  return {
    name: 'kinetic-license-notices',
    apply: 'build',
    transformIndexHtml() {
      const directory = new URL('./licenses/', import.meta.url);
      const text = readdirSync(directory)
        .filter((name) => name.endsWith('.LICENSE'))
        .sort()
        .map(
          (name) => `${name.replace(/\.LICENSE$/, '')}\n\n${readFileSync(new URL(name, directory), 'utf8')}`
        )
        .join('\n\n');
      return [
        {
          tag: 'script',
          attrs: { id: 'third-party-notices', type: 'text/plain' },
          children: text,
          injectTo: 'body',
        },
      ];
    },
  };
}
export default defineConfig(({ mode }) => ({
  base: './',
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  plugins: [react(), notices(), ...(mode === 'portable' ? [viteSingleFile()] : [])],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    ...host,
    host: tauriHost ?? host.host,
    port: 5175,
    strictPort: true,
    hmr: tauriHost ? { protocol: 'ws', host: tauriHost, port: 5174 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
    proxy: licenseProxy,
  },
  preview: { ...host, proxy: licenseProxy },
  css: { modules: { localsConvention: 'camelCase' } },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: mode === 'portable' ? 3200 : 830,
    // Cache the framework, icons and geometry libraries independently of editor changes.
    rollupOptions:
      mode === 'portable'
        ? {}
        : {
            output: {
              manualChunks: {
                contours: ['clipper-lib'],
                icons: ['lucide-react'],
                react: ['react', 'react-dom/client', 'react/jsx-runtime'],
                three: ['three'],
                formats: [
                  'three/addons/loaders/GLTFLoader.js',
                  'three/addons/loaders/FBXLoader.js',
                  'three/addons/loaders/OBJLoader.js',
                  'three/addons/loaders/MTLLoader.js',
                ],
                mesh: ['delaunator', '@kninnug/constrainautor'],
              },
            },
          },
  },
}));
