/**
 * ブログ Worker の設定。`cf`（デプロイ、型の生成）と Vite の `@cloudflare/vite-plugin`
 * （dev とビルド）、Vitest の `@cloudflare/vitest-plugin` が読む。
 *
 * `mode` は `npm run build` / `npm run deploy`（`cf deploy`）で `production`、
 * `npm run dev`（`vite dev`）と Vitest ではそれ以外になる。
 */
import { bindings, defineConfig, triggers } from 'cf/config';

export default defineConfig(({ mode }) => ({
  worker: {
    name: 'fushihara-blog',
    compatibilityDate: '2026-08-23',
    entrypoint: './src/index.ts',
    observability: { enabled: true },

    // 静的アセットの URL はディレクトリ直下からの相対（`/favicon.svg`）になるので、
    // `<mount>/favicon.svg` や `<mount>/admin/…` へは Worker が binding 経由で
    // 読み替えて出す。そのため全部いったん Worker に通す。
    // 中身は `vite.config.ts` の `lilyAssets()` が合わせる。
    assets: { runWorkerFirst: true },

    triggers: [
      // **末尾の `*` は必須。** route はクエリ文字列まで含めて URL 全体と突き合わせ、
      // パターンに `?` は書けないので、`*` で終わらせないとクエリ付きの URL
      // （`/blog?utm_source=…`）に一致せず本体 Worker へ落ちる（本体で実際に踏んだ）。
      //
      // 同じ route を 2 つの Worker が持てない。この Worker 名を変えるときは、
      // 旧 Worker の route を dashboard で消してから新しい名前でデプロイすること
      // （**設定から消すのでは外れない**。デプロイは設定に無い既存の route を残す）。
      // その順序は強制されるので、あいだの数分は `/blog*` が本体 Worker に落ちて
      // 素の 404 になる。Astro → lily と fushihara-net-lily → fushihara-blog の
      // 2 回、どちらもこれを通っている（`SWITCHOVER.md`）。
      triggers.fetch({ pattern: 'fushihara.net/blog*', zone: 'fushihara.net' }),
      // 毎日 1 回、記事と添付を portable な zip にして BACKUP へ置く（src/index.ts）。
      // **cron は UTC** なので、これは JST の 03:30。書いている最中を避けたいだけで、
      // 厳密な静止点ではない（D1 の読みはトランザクションで囲っていない）。
      triggers.scheduled({ schedule: '30 18 * * *' }),
    ],

    env: {
      // Cloudflare Access の設定と Bluesky のハンドル。**秘密ではない**が
      // deployment ごとに違うので、コードではなくここに置く。
      //
      // **本番（`production`）でだけ入れる。** dev と Vitest では空になり、
      // src/config.ts の authMode() が localhostOnly を選ぶ（host が localhost /
      // 127.0.0.1 のときだけ通すアダプタ）。手元には Access の JWT が無いので、
      // 入れると管理 API が 403 になり、E2E がフィクスチャを入れられない。
      // Bluesky も同じ理由で外す（手元やテストの操作が本物のタイムラインへ流れない）。
      // **`.dev.vars` で打ち消す形にしないこと。** `.dev.vars` は `bindings.text()` の
      // 値を打ち消さない（#69）。
      //
      // Access のアプリケーションは /blog/admin と /blog/api の 2 本だけを守る。
      // **バラの `blog` を指定しないこと。** ワイルドカード無しのパスは前方一致なので、
      // 公開ブログごと締め出す（並走を始めるときに実際にやった）。
      //
      // **Bluesky の App Password は secret** で、Worker に
      // `npx cf workers secrets update` で入れる（ここで宣言しない。宣言すると
      // 毎回のデプロイがその値を要求する。宣言していない secret はデプロイで残る）。
      // 片方でも欠けていれば src/config.ts が null を返し、管理画面の告知ボタンが
      // 「未設定」と言う。
      ...(mode === 'production'
        ? {
            ACCESS_TEAM: bindings.text('kanf'),
            ACCESS_AUD: bindings.text(
              '5f36e8cb80f216e06cf2557fa4b140e2c11ad9ba1b49ea63fe7ab422da1cd542',
            ),
            BLUESKY_IDENTIFIER: bindings.text('kan.fushihara.net'),
          }
        : {}),

      // D1 と R2 は binding 名で参照する。コードが知っているのは DB / MEDIA と、
      // 控えを置く BACKUP（**任意**。無ければ cron は何もしない）だけ。
      //
      // **`fushihara-net-lily` という名前はここに残る。** Worker 名を変えたときに
      // 揃えたくなるが、D1 と R2 の改名は中身の引っ越しであって、名前を揃えるだけの
      // ために記事と添付を移す理由はない。
      //
      // **スキーマの正は lily で、マイグレーションは lily（Worker）が自分で当てる**
      // （0.10.0 から。記録は wrangler と同じ `d1_migrations`）。当てる手順は要らない。
      DB: bindings.d1({
        name: 'fushihara-net-lily',
        id: 'd2588105-bed3-4baa-94ba-1140241e494e',
      }),
      MEDIA: bindings.r2({ name: 'fushihara-net-lily-media' }),
      // 控えの置き場。**添付と同じバケットに入れない。** バケットごとの誤削除や
      // ライフサイクル規則の事故で、本体と控えが同時に消えるため。
      BACKUP: bindings.r2({ name: 'fushihara-net-lily-backup' }),
      // 画像の最適化。**任意の層**で、無くても添付は R2 の原本で配れる。
      IMAGES: bindings.images({}),
      ASSETS: bindings.assets(),
    },
  },
}));
