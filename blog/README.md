# blog

`fushihara.net/blog` を配る Worker。**CMS の本体は
[`@kanf/lily`](https://github.com/kan/lily)**（別リポジトリ）で、ここはその**利用側**。

```
@kanf/lily  CMS。サイトを 1 つも知らない。npm から入る
blog/       fushihara.net としての設定・テーマ・静的アセット・E2E  ← ここ
```

Worker 名は `fushihara-blog`。**D1（`fushihara-net-lily`）と R2
（`fushihara-net-lily-media`）だけ古い名前のまま**で、これは改名が中身の
引っ越しになるため（名前を揃えるために記事と添付を移す理由はない）。

守るべき外向きの契約（URL・フィード・記事の出し入れの形）は
[`CONTRACT.md`](./CONTRACT.md)。Astro から引き継いだ経緯と踏んだ穴は
[`SWITCHOVER.md`](./SWITCHOVER.md)。切り出しの経緯は
[issue #6](https://github.com/kan/fushihara.net/issues/6)。

## コマンド

```bash
# lily は npm から入る。CMS 本体 (dist/lib) も管理画面 (dist/admin) も
# migrations も同梱されているので、用意する手は要らない。
npm install
npm run dev              # localhost:5173（vite。中で workerd が Worker を動かす）
npm run db:seed:local    # 開発用の記事を入れる（seeds/dev.sql）
npm test                 # Vitest。**ここで見るのは配線だけ**（下記）
npm run test:e2e         # Playwright。vite の dev サーバーに対して回す (localhost:8788)
npm run typecheck        # cf workers types → tsc（src / e2e の 2 プロジェクト）
npm run build            # vite build。.cloudflare/output に出る
npm run deploy           # cf deploy（ビルドから行う）
```

Worker の設定は `cloudflare.config.ts`（`cf` と Vite の `@cloudflare/vite-plugin`、
Vitest が読む）。wrangler は使わない。経緯は
[issue #31](https://github.com/kan/fushihara.net/issues/31)。

- **マイグレーションの手順は無い。** lily が、最初のリクエストで足りないものを当てる。
  本番と手元で動きは同じで、記録は wrangler と同じ `d1_migrations` に残る
- **静的アセットは `static-assets.ts` の `blogAssets()`（lily の `lilyAssets()`）が合わせる**
  （`../shared/public` + `public` + lily の管理画面）。`vite dev`、`vite build`、
  Vitest のどれでも走るので、先にビルドする手は要らない
- **手元のデータは `.cloudflare/state`**（E2E は `.cloudflare/e2e` に分けてある）
- 管理画面は `http://localhost:5173/blog/admin/`。Access の設定は本番（`production`）で
  だけ入る（`cloudflare.config.ts`）ので、手元では `localhostOnly` アダプタが選ばれて開ける

## lily の直し方（開発の往復）

**lily は別リポジトリ**（[kan/lily](https://github.com/kan/lily)）。普段はここへ
npm から入るので、上げるのは dependabot の PR か手での `npm install` 経由。
あちらを直したいときは clone して、タグ（`v*`）を打つと CI が publish する。

**publish を待たずに試したいときだけ、手元の木へ向ける。`npm link` を使う。**

```bash
(cd ../lily && npm link && npm run build:lib:watch)   # 別の端末で
npm link @kanf/lily
```

**`exports` が指すのは lily の `dist/lib`**（`tsc` が出した `.js` + `.d.ts`）。
ソースをそのまま配るのはやめたので、**`.ts` を直しただけではここに 1 バイトも
届かない。** だから watch を併走させる。

**終わったら `npm ci` で戻す。** `npm link` は `node_modules` にリンクを張るだけで
`package.json` を触らないので、これで元に戻る。

**`npm install ../lily` は使わないこと。** あれは `package.json` を
`"@kanf/lily": "file:../lily"` に書き換え、lockfile も一緒に更新する。
**両者が整合しているので `npm ci` は何も言わずにリンクを張り直し**、`package.json`
は `file:` を向いたまま残る ―― 戻したつもりで push すると、CI も本番のデプロイも
`../lily` を探して落ちる。うっかりやったときは
`git checkout -- package.json package-lock.json && npm ci`。

**古い `dist/lib` に当たっていないかは、lily の `lilyAssets()` が起動時に見る。**
判定は lily の `scripts/check-fresh.mjs` にある（`src/x.ts` ↔ `dist/lib/x.js` の対応は
向こうのビルド設定の持ち物なので、こちらに写していない）。古ければ理由付きで
止まる ―― 黙って通すと、**古い成果物に対して型検査もテストも通り、変更が
検証されない。**

**管理画面（Vue）と migrations は watch の外。**

- 管理画面を直したら `(cd ../lily && npm run build)` → dev サーバーを起動し直す
  （`tsc` の watch は `dist/admin` を見ない。合わせ直すのは `lilyAssets()` の起動時）。
  lily の標準テーマの CSS は `src/theme/style.ts` の文字列なので、watch が拾う
- migrations を足したら、lily が次のリクエストで当てる（埋め込まれるのは `dist/lib`
  なので、`build:lib` が済んでいること）

## 構成

```
public/       ブログ専用の静的アセット（今は ogp.png だけ）。共有は ../shared/public
seeds/        ローカルで画面を見るための中身。E2E のフィクスチャとは別物
src/
  index.ts    Worker のエントリ。fetch は config が組んだアプリ、scheduled は控え取り
  config.ts   createLily() に渡す設定。Access / Bluesky を env から解決する
  site/       fushihara.net としてのテーマ（レイアウト・CSS・文言・クライアント JS）
    meta.ts   mount とサイト名。**テーマや CSS を import しない**（E2E が Node から読む）
test/         Vitest。**配線だけ**（Access の選ばれ方・cron・自前テーマ・日付の一致）
e2e/          Playwright。fixtures/ を import で入れて vite の dev サーバーに対して回す
cloudflare.config.ts  Worker の設定（route、cron、binding、本番の vars）
vite.config.ts        lilyAssets() と vite-plugin。配る静的アセットの並びもここ
```

## テストの分かれ方

**CMS そのもののテストは lily にある。** ルーティング・フィード・管理 API・
テーマの差し替え可能性・portable な往復は、利用側を 1 つも知らない状態で
[あちらのリポジトリ](https://github.com/kan/lily)が見る。

こちらが見るのは fushihara.net の配線だけ。

- Cloudflare Access が選ばれる条件（`authMode`）と、設定が無いときに
  **実ドメインからは開かない**こと
- `scheduled` ハンドラの配線（binding の名前・保持数の受け渡し）
- 自前テーマが出ていること（標準テーマの文言が混ざっていないこと）
- favicon 3 点と `og:image` の link が実体を指すこと
- 公開ページの日付（`../shared/date.ts`）と管理画面の日付（`SiteConfig.timeZone`）が
  一致すること

E2E は**生成器を差し替えても入出力の契約は変わらない**を確かめるハーネスなので、
lily を入れ替えても `e2e/blog.spec.ts` がそのまま合否判定に使える。実際、
切り出しの検証はこれで取った。

## テーマ

`src/site/` が `Theme`（`@kanf/lily` の型）を実装している。標準テーマ
（`@kanf/lily/theme`）は使わず、**写して直した別実装**という位置づけ。

- 色とフォントのトークンは `../shared/tokens.css`（本体サイトと共用）
- テーマの保存キーは `../shared/theme.ts` の `STORAGE_KEY`（`/` と `/blog/` を
  行き来したときに選択が引き継がれるため）
- 日付は `../shared/date.ts`（本体サイトの Blog 付箋と同じ関数）

**lily の標準テーマはこれらを 1 つも読めない**（npm で配るものが、載せる側の
リポジトリのファイルを読めるはずがない）。だから 2 本ある。
