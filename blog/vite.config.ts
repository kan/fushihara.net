/**
 * Worker を Vite でビルドし、dev サーバーで動かす（`@cloudflare/vite-plugin`）。
 * Worker そのものの設定は `cloudflare.config.ts`。ビルドは `.cloudflare/output` に出て、
 * `cf deploy` がそれをそのまま上げる。
 */
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';
import { blogAssets } from './static-assets.ts';

/**
 * E2E の D1 と R2 を dev と分けるための保存先（`playwright.config.ts` が渡す）。
 * 無ければ既定の `.cloudflare/state`。
 */
const persistTo = process.env.BLOG_PERSIST_TO;

export default defineConfig({
  plugins: [blogAssets(), cloudflare(persistTo ? { persistState: { path: persistTo } } : {})],
});
