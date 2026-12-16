/**
 * `npm run build` が作った `dist/` を静的アセットとして `.cloudflare/output` へ出す。
 * E2E（`vite preview`）とデプロイ（`cf deploy --prebuilt`）は同じ出力を使う。
 *
 * `cf dev` は静的アセットだけの Worker を配れないので、vite-plugin で workerd に載せる。
 * **`_headers` は `vite dev` では当たらず、`vite build` → `vite preview` で当たる**（#69）。
 * そのため `npm run serve` は preview を使う。
 */
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  // `npm run build`（scripts/build.ts）が services.ts から組み立てた配信物
  publicDir: 'dist',
  plugins: [cloudflare()],
});
