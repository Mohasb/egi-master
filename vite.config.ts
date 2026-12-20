import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import game from './game.config.json' with { type: 'json' };
import tips from './src/data/tips.json' with { type: 'json' };
import pkg from './package.json' with { type: 'json' };

// El nombre del juego vive SOLO en game.config.json: aquí se inyecta en el HTML y en el manifiesto PWA.
const manifest = JSON.stringify(
  {
    name: game.name,
    short_name: game.name,
    description: game.tagline,
    start_url: './',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0b1a26',
    theme_color: '#0b1a26',
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  },
  null,
  2,
);

const gameName = (): Plugin => ({
  name: 'nombre-del-juego',
  transformIndexHtml: (html) => html.replaceAll('%GAME_NAME%', game.name).replaceAll('%GAME_TAGLINE%', game.tagline).replaceAll('%GAME_URL%', game.url).replaceAll('%GAME_MENTOR%', game.mentorName).replaceAll('%GAME_TIPS%', JSON.stringify(tips)),
  configureServer(server) {
    server.middlewares.use('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json');
      res.end(manifest);
    });
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest });
  },
});

/**
 * El JavaScript compilado, solo con caracteres de 1 byte: con que haya UNO fuera de Latin-1 (—, …, →, €)
 * el navegador guarda TODO el código fuente (7,8 MB) en UTF-16, el doble de memoria (en Safari también).
 * Esos caracteres (todos dentro de textos) se escriben como \uXXXX: mismo resultado, ~8 MB menos.
 */
const latin1Js = (): Plugin => ({
  name: 'js-latin1',
  apply: 'build',
  enforce: 'post',
  generateBundle(_o, bundle) {
    for (const f of Object.values(bundle)) {
      if (f.type === 'chunk') f.code = f.code.replace(/[Ā-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
    }
  },
});

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [...(mode === 'movil' ? [basicSsl()] : []), gameName(), latin1Js()],
  // Versión visible del juego (Ajustes y puerto): la de package.json.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { host: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
}));
