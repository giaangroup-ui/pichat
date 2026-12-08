import { defineConfig, loadEnv } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

function versionJson(v, mode) {
  return { name: 'pichat-version', apply: 'build', generateBundle(_, bundle) {
    const hash = createHash('sha256').update(Object.keys(bundle).sort().join('|')).digest('hex').slice(0, 12);
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ v, hash, built_at: new Date().toISOString(), mode }, null, 2) + '\n' });
  } };
}
/**
 * production (npm run build): VITE_DEMO_MODE ép 'false' → demo.js bị tree-shake, outDir dist/
 * qa (npm run build:qa / dev:qa): VITE_DEMO_MODE 'true', outDir dist-qa/
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const demo = mode === 'qa' || (mode === 'development' && env.VITE_DEMO_MODE === 'true');
  const v = `${pkg.version}-${Date.now().toString(36)}`;
  return {
    base: './',
    plugins: [versionJson(v, mode), { name: 'pichat-preload-backend', apply: 'build', transformIndexHtml: { order: 'post', handler(html, ctx) {
      const f = Object.keys(ctx.bundle || {}).find((k) => /assets\/supabase-.*\.js$/.test(k));
      return f ? html.replace('</head>', `  <link rel="modulepreload" crossorigin href="./${f}" />\n  </head>`) : html;
    } } }],
    define: { 'import.meta.env.VITE_DEMO_MODE': JSON.stringify(demo ? 'true' : 'false'), __APP_VERSION__: JSON.stringify(v) },
    build: { outDir: mode === 'qa' ? 'dist-qa' : 'dist', emptyOutDir: true, target: 'es2022', sourcemap: false },
    server: { port: 5180, host: true },
    preview: { port: 4180, host: true },
  };
});
