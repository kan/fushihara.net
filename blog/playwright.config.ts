import { defineConfig, devices } from '@playwright/test';
import { ORIGIN, PORT } from './e2e/helpers.ts';
import { MOUNT_PATH } from './src/site/meta.ts';

/**
 * **D1 と R2 を dev と分ける。** 既定の `.cloudflare/state` を使うと、E2E が
 * 手元の記事を消してフィクスチャで上書きしてしまう。`vite.config.ts` が
 * `BLOG_PERSIST_TO` を vite-plugin の保存先に渡すので、別のディレクトリに逃がし、
 * 毎回捨ててから作り直す。表は lily が最初のリクエストで作る。
 */
const PERSIST = '.cloudflare/e2e';

export default defineConfig({
  testDir: './e2e',
  // Vite の dev サーバー（中で workerd が Worker を動かす）に対して回す。
  // 末尾スラッシュの補完も 404 の解決も Workers の配信側の挙動なので、
  // workerd でないサーバー相手にテストしても本番を検証したことにならない。
  //
  // **`cf dev` で起動しないこと。** `cf dev` は vite を別のプロセスグループで
  // 起動するので、テストが終わっても vite が残り、Playwright が終了しない（#69）。
  //
  // **`vite preview` にしないこと。** ビルドの `mode` が `production` になり、
  // 本番の Access の設定が入って管理 API が 403 になる（cloudflare.config.ts）。
  //
  // reuseExistingServer は使わない。居残ったサーバーは別の保存先を見ているかも
  // しれず、そのまま通すと何を検証したのか分からない。
  webServer: {
    command: [
      // 前回の記事が残っていると public_id が衝突して seed が落ちる。毎回捨てる。
      `rm -rf ${PERSIST}`,
      `BLOG_PERSIST_TO=${PERSIST} npx vite dev --port ${PORT} --strictPort`,
    ].join(' && '),
    url: `${ORIGIN}${MOUNT_PATH}/`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  use: {
    baseURL: ORIGIN,
    trace: 'on-first-retry',
    /**
     * ブラウザのタイムゾーン。**わざとサイトのもの (`Asia/Tokyo`) と違うものを
     * 指定する。**
     *
     * 管理画面の日付は `SiteConfig.timeZone` で切り出し、設定が読めないときだけ
     * 端末の設定に落ちる (`src/admin/site.ts`)。走らせる機械に任せると、日本で
     * 動かしている限り「設定を読まずに端末の TZ を使う」実装でもテストが通る
     * (「一覧の日付は JST で出す」が意味を失う)。
     */
    timezoneId: 'America/New_York',
    // **`locale` はここで指定しない。** 既定の `en-US` のままにする。
    //
    // 上の `timezoneId` と同じ理由で、公開ページのハーネスは端末の設定をサイト設定
    // (`lang: 'ja'`) とずらしておきたい。揃えてしまうと、テーマが `site.lang` では
    // なく `navigator.language` を見るようになった日に、出力がたまたま一致して
    // テストが緑のまま通る。
    //
    // 管理画面だけは端末の言語で出るのが仕様なので、`e2e/admin.spec.ts` が
    // ファイル単位で `ja-JP` に上書きしている。
  },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  projects: [
    // フィクスチャの取り込み。**サーバーが起きてからでないとできない**ので、
    // globalSetup ではなく依存関係のあるプロジェクトにしてある。
    { name: 'seed', testMatch: /seed\.setup\.ts/ },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['seed'],
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
      dependencies: ['seed'],
    },
  ],
});
