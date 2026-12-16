/**
 * 自分用サービスのランチャー（issue #56）。本体の fushihara-net とは**別の Worker**。
 * 同居させると、公開サイトと Access で守る画面を 1 つの Worker がホスト名で
 * 配り分けることになり、分け損ねると非公開の画面が公開側から見えるため。
 *
 * `cf deploy`（デプロイ）と Vite の `@cloudflare/vite-plugin`（ビルド、手元の配信と E2E）が読む。
 * スクリプトは無く、静的アセットだけを配る（`npm run build` が `dist/` に作る）。
 * ヘッダは public/_headers が付ける。
 */
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'fushihara-app',
    compatibilityDate: '2026-08-23',

    // **入口は Access で守る Custom Domain だけ。** アプリ側に認証は無い。
    // workers.dev とプレビュー URL を開けると、Access を通らずに見えてしまう
    // （cf の既定も domains があれば閉じるが、意図として明示する。ratatoskr と同じ形）。
    //
    // **初回のデプロイは、Access のアプリを作ってからにする。** Destinations は
    // `app.fushihara.net` の 1 つだけ（2 つ並べると、ログイン後に先頭のホスト名へ
    // 戻される。ratatoskr で踏んだ）。
    domains: ['app.fushihara.net'],
    workersDev: false,
    previewUrls: false,
  },
});
