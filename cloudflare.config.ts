/**
 * 本体 Worker（`fushihara-net`）の設定。`cf`（デプロイ、型の生成）と Vite の
 * `@cloudflare/vite-plugin`（dev、ビルド、preview）、Vitest の
 * `@cloudflare/vitest-plugin` が読む。静的アセットは `vite.config.ts` の `publicDir`。
 */
import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'fushihara-net',
    compatibilityDate: '2026-08-23',
    entrypoint: './worker/index.ts',
    observability: { enabled: true },

    // cf はデプロイのたびに domain の設定を当てるので、ここに書いて持つ。
    domains: ['fushihara.net'],
    // **workers.dev と preview URL は明示する。** cf の既定は「domains があれば
    // false」で、書かないとデプロイで今まで有効だった workers.dev が閉じる。
    workersDev: true,
    previewUrls: true,

    assets: {
      // **notFoundHandling は指定しない（既定の "none"）。** どのアセットにも
      // 一致しないリクエストを Worker に回すため。Worker が robots.txt と
      // sitemap.xml を組み、`Accept: text/markdown` の 404 には Markdown を返す
      // （worker/pages.ts）。
      //
      // 以前の "404-page" でも、404.html が無い今はローカルの workerd で Worker に
      // 届いた（実測）。ただし 404.html を置いた日にアセット側が答えて Worker に
      // 届かなくなるので、外れたリクエストを Worker に回すと文書化されている
      // "none" にしてある。
      //
      // Workers は既定で assets を先に見るため、API パスとトップページだけ Worker に
      // 流す (Pages の _routes.json 相当)。`/` は `Accept` で HTML と Markdown を
      // 出し分ける（HTML はそのまま ASSETS に渡す）。
      runWorkerFirst: ['/api/*', '/'],
    },
    env: {
      // ブログ (/blog) を配っている別 Worker を直接呼ぶための binding。
      //
      // **同一ゾーンの URL を素の fetch で叩いても、その Worker ルートは再実行されない。**
      // リクエストは origin へ向かい、fushihara.net に origin は無いので 522 になる
      // (本番で踏んだ)。ローカル dev は素の外向き fetch なので気付けない。
      BLOG: bindings.worker({ worker: 'fushihara-blog' }),
      ASSETS: bindings.assets(),
    },
  },
});
