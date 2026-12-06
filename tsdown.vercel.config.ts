import { parseEnv } from './src/config/env';
import { defineConfig } from 'tsdown';

export default defineConfig({
    // * Separate single-file ESM bundle from `src/app.ts` so Vercel resolves zero unbundled TS relative imports.
    entry: { vercel: 'src/app.ts' },
    format: ['esm'],
    platform: 'node',
    outDir: 'dist',
    clean: false,
    dts: false,
    sourcemap: true,
    fixedExtension: true,
    plugins: [
        {
            name: 'validate-env',
            buildStart() {
                parseEnv();
            },
        },
    ],
});
