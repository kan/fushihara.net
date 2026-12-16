# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

https://fushihara.net/ のソース。個人ポートフォリオサイトで、UI は付箋ボードライブラリ
[@kanf/wema](https://www.npmjs.com/package/@kanf/wema) の `WemaBoard` 1 つで構成されている。
**Cloudflare Workers**（Static Assets + `/api/*` の Worker）にデプロイする。

`/blog/` 配下はブログで、**別 Worker** として動く:

```
fushihara.net/*      → Worker: fushihara-net   (Custom Domain)
fushihara.net/blog*  → Worker: fushihara-blog  (Route)
```

route は Custom Domain より優先されるので、`/blog` 配下がブログ Worker に届く。

**`blog/` の中身は lily（D1 を正とする自作 CMS）。** 記事の原本は D1 で、
`blog/content/posts/` の Markdown は無い。Astro からの切り替えの経緯と踏んだ穴は
`blog/SWITCHOVER.md`、守るべき外向きの契約は `blog/CONTRACT.md`。

**D1 と R2 の名前は `fushihara-net-lily` / `fushihara-net-lily-media` のまま。**
Worker 名だけ `fushihara-blog` に寄せた。名前を揃えるために記事と添付を引っ越す
理由がないため。

**末尾の `*` は必須。** route はクエリ文字列まで含めて URL 全体と突き合わせ、パターンに
`?` は書けないため、`*` で終わらせないとクエリ付き URL に一致しない。`/blog` と
`/blog/*` の 2 本に分けていたときは、`/blog?utm_source=...` が本体 Worker に落ちて
真っ白な 404 になっていた（本番で踏んだ）。`/blog/*` 側は末尾が `*` なので無事だった。

代償として `/blogfoo` もブログ Worker に届き、**ブログの 404 ページが出る**
（`404 | ふしはらねっとのぶろぐ`）。lily は SSR なので mount の外のパスも自分で受けて
404 を返す。将来 `/blogroll` のようなパスが要るなら、より長い route を足せば
そちらが優先される。

ブログは `blog/` に独自の `package.json` / `cloudflare.config.ts` / `tsconfig.json` を持つ
独立プロジェクトで、依存は本体と混ざっていない（本体の `tsc -b` にも入っていない）。
詳細は「ブログ（blog/）と CMS（@kanf/lily）」節と `blog/README.md`。

リポジトリ直下の `shared/` だけが両方から読まれる（色トークン / テーマの保存キー /
日付の JST 整形 / 持ち主のプロフィール（SNS の URL）/ `shared/public/` の favicon 一式）。下の `app/` も、そのうち
`tokens.css` と `public/favicon.svg` を読む。

**`app/` は自分用サービスのランチャー（`app.fushihara.net`）で、これも別 Worker
（`fushihara-app`）。** Cloudflare Access で守る非公開の画面なので、本体の Worker に
同居させない（ホスト名で配り分け損ねると、公開側から見える）。静的アセットだけで、
Worker のスクリプトは無い。デプロイは `.github/workflows/deploy-app.yml`。

- **サービスの一覧は `app/services.ts` の 1 か所。** `index.html` はビルドが作る
- **アプリ側に認証は無い。** 入口は Custom Domain だけで、`workersDev` と `previewUrls` は
  `app/cloudflare.config.ts` で閉じてある。Access の設定とホーム画面への追加は `app/README.md`
- `shared/tokens.css`（色）と `shared/public/favicon.svg`（Blog のアイコン）を読む
- **`vite build` が `dist/` を `.cloudflare/output` へ出し、E2E（`vite preview`）と
  デプロイ（`cf deploy --prebuilt`）は同じ出力を使う。** **`vite dev` は `_headers` を
  当てない**ので使わない

**Worker の設定は 3 つとも `cloudflare.config.ts`（cf と `@cloudflare/vite-plugin` 2.x）。
wrangler は使わない（依存にも無い）。** 経緯は
[issue #31](https://github.com/kan/fushihara.net/issues/31) と
[#69](https://github.com/kan/fushihara.net/issues/69)。`wrangler.jsonc` や `wrangler` の
コマンドを足して戻さないこと。

- **3 つとも workers.dev と preview URL は閉じてある。**
  設定は `workersDev: false` と `previewUrls: false`。入口は本体とランチャーが Custom Domain、ブログが route だけ。
  cf の既定も同じ（domains か route があると閉じる）だが、意図を残すために本体と
  ランチャーは明示している
- ビルドの出力は `.cloudflare/output/v1/`、型は `cf workers types` が `.cloudflare/types/` に
  作る（どちらも git 管理外）。手元の D1 と R2 は `.cloudflare/state`

## Commands

```bash
npm install
npm run dev      # vite dev。localhost:5173。@cloudflare/vite-plugin が workerd 上で
                 # /api/* を実行するので、API も含めてローカルで動く
npm run dev:roji # 同じ dev サーバーを roji run 経由で起動する。https://fushihara.kan.localhost/
npm run build    # cf workers types → tsc -b（型チェックのみ）→ vite build
npm run preview  # ビルドしたものを workerd で配信（localhost:4173）
npm run deploy   # build して cf deploy --prebuilt

npm test         # Vitest。worker/ は実 workerd 上で動く
npm run test:e2e # Playwright。本番ビルドを preview で配信して desktop / mobile を検証
npm run typecheck
```

**本体のローカルサーバーを起動するときは `npm run dev:roji` を使う。**
[roji](https://github.com/kan/roji)（ローカル開発用のリバースプロキシ）が空きポートを
選び、`https://fushihara.kan.localhost/` をそこへ向ける。ポートが毎回変わるので、
ほかの dev サーバーと 5173 を取り合わない。

- **ユーザーに伝える URL は `https://fushihara.kan.localhost/`。** ホスト名の
  `kan.localhost` はユーザーの roji の設定（`domain`）で決まる。実際の URL とポートは、
  起動ログの 1 行目（`roji: https://… -> localhost:<port>`）に出る
- **Playwright MCP のブラウザは roji の証明書を信頼しない**
  （`ERR_CERT_AUTHORITY_INVALID`）。自分でブラウザから確かめるときは、起動ログの
  `http://localhost:<port>/` を開く。同じサーバーなので中身は同じ
- roji が入っていない環境（`roji` コマンドが無い、`roji health` が正常を返さない）では
  `npm run dev` を使う
- **スクリプトの `--strictPort` を外さないこと。** 外すと、ポートがふさがっていたときに
  Vite が別のポートで起動し、roji のホスト名が何も無いポートを指す
- E2E は関係しない（`npm run test:e2e` は自分で `preview` を起動する）
- **`/api/blog` は `*.localhost` をローカルとして扱う**（`worker/api.ts` の `isLocal()`）。
  外すと、roji のホスト名で開いたときだけ Blog の付箋が静的テキストのままになる
  （「取りに行き方（同一ゾーンの罠）」参照）

ブログは独立したプロジェクト。**CMS 本体の lily はこのリポジトリに無い**
（`@kanf/lily`。実体は [kan/lily](https://github.com/kan/lily)）ので、
`npm ci` で普通に入る ―― 管理画面も migrations も同梱されている。

```bash
cd blog
npm install
npm run dev              # vite。localhost:5173（本体の npm run dev と同時なら別のポートになる）
npm run db:seed:local    # 開発用の記事を入れる（seeds/dev.sql）
npm test                 # Vitest。**配線だけ**（Access / cron / 自前テーマ / 日付の一致）
npm run test:e2e         # Playwright。vite の dev サーバーに対して回す（localhost:8788）
npm run typecheck        # cf workers types → tsc（src / e2e の 2 プロジェクト）
npm run build            # vite build（.cloudflare/output へ）
npm run deploy           # cf deploy（ビルドから行う）
```

静的アセット（`shared/public` + `blog/public` + lily の管理画面）は `blog/static-assets.ts` の
`blogAssets()`（lily の `lilyAssets()`）が合わせる。`vite.config.ts` と `vitest.config.ts` の
両方が読むので、`vite dev`、`vite build`、Vitest のどれでも走り、
先にビルドする手は要らない。`npm ci` を忘れたまま blog を触ると `lilyAssets()` が
理由付きで止まる。lily を手元の木へ向けて往復する手順は `blog/README.md` の「lily の直し方」。

**マイグレーションの手順は無い。** lily（0.10.0 から）が、最初のリクエストで足りないものを
当てる。本番と手元で動きは同じで、記録は wrangler と同じ `d1_migrations` に残る。`db:seed:local` だけは
表を先に作る必要があるので、`cf d1 migrations apply --local` を前に挟んでいる。

管理画面は `http://localhost:5173/blog/admin/` で、Access の vars は本番（`production`）で
だけ入る（`blog/cloudflare.config.ts`）ので、手元では `localhostOnly` が選ばれて開ける。

- **`.dev.vars` で vars を打ち消す形に戻さないこと。** vite-plugin 2.x と vitest-plugin の
  `config` 経路では、`.dev.vars` が `bindings.text()` の値を打ち消さない（#69）
- **ブログの E2E の `webServer` は `vite dev`。** `cf dev` は vite を別のプロセスグループで
  起動するので Playwright が終了しなくなり、`vite preview` はビルドの `mode` が
  `production` になって管理 API が 403 になる（`blog/playwright.config.ts`）。D1 と R2 は
  `BLOG_PERSIST_TO` で `.cloudflare/e2e` に分ける
- **vitest-plugin は Vite の `publicDir` を読まない。** `blog/vitest.config.ts` は
  `lilyAssets()` で合わせた先を `miniflare.assets` に渡している（外すと favicon のテストが 500）
- CSS は `?raw` で文字列として読む（`blog/src/site/stylesheet.ts`）。外すと Vite が CSS として
  処理し、default export が無いとしてビルドが止まる

lint の設定はない。型チェックは本体側が `tsc -b` で 4 つのプロジェクト
（app / worker / test / e2e）、blog が `tsc` で 2 つ（src / e2e）を見る。
本体の `tsc -b` は blog を含まない。**lily の型は `.d.ts` として入ってくる**ので、
あちらのソースはこちらの検査に掛からない（掛けているのは lily 側の CI）。

テストの外部 API は Vitest では `vi.stubGlobal('fetch')`、E2E では
`page.route()` で止めてある。CI を api.github.com のレートリミットや、
ブログ Worker（`/api/blog` の上流）の生存に依存させないため。**逆に言うと上流の
仕様変更は CI では検知できない**ので、そこは手動確認に委ねている。

`caches.default` はテスト間で生き続けるので、`test/worker.test.ts` の `call()` は
**キャッシュを 2 本とも捨ててから**呼ぶ。キャッシュが効いていることを見たいテストは
`callRaw()`（捨てない）、控えを見たいテストは `expirePrimary()`（1 時間の方だけ捨てる）
を使う。キーの導出は Worker の `cacheKeys()` をそのまま import している。テストだけ
別実装にすると、キーの決め方を変えた日に**テストが「何も検証していない」側へ倒れる**。

E2E で踏みやすい罠が 2 つある。

- `playwright.config.ts` は **`reuseExistingServer: false`** にしてある。`preview` は
  ビルド済みスナップショットを配信するだけで再ビルドしないので、居残ったサーバーを
  再利用すると**古い成果物に対してテストが通ってしまい、変更が検証されない**
- `page.emulateMedia()` を**連続で呼ぶと変更が合体して `change` が飛ばない**。
  OS 設定の変化を 2 段階で試すときは、1 段ずつ発火を確認してから次へ進める
  （`e2e/theme.spec.ts` の「保存だけ失敗する環境でも〜」参照）

## wema と lily は最新版を取り込む

**`@kanf/wema`（本体）と `@kanf/lily`（`blog/`）は、新しい版が出たら取り込んで
テストする。** dependabot の週次の PR を待たない。

1. 上げる。wema はリポジトリ直下で `npm install @kanf/wema@latest`、lily は `blog/` で
   `npm install @kanf/lily@latest`
2. 変更点を読む。リリースノートが空のときは、タグの間のコミットと README を読む
   （`gh api repos/kan/wema/compare/v<旧>...v<新>`）。**このサイトで使える機能が
   足されていたら、取り込みを検討する**
3. テストを通す。wema は `npm run typecheck && npm test && npm run test:e2e`、
   lily は `blog/` で `npm run typecheck && npm test && npm run test:e2e`
4. 落ちたテストは、原因がこのサイトの側（テストの前提、CSS の上書き）か、wema / lily の
   側かを切り分ける。**wema / lily の側の問題と、利用側として不便だった点は、それぞれの
   リポジトリ（kan/wema、kan/lily）の issue にする。**

コミットと push は「コミット前の手順」に従う（ユーザーの承認を得てから）。

## コミット前の手順

**コード変更を含むコミットの前に、次を順に実行する。**

1. 品質チェック — アカウント共通のルール（`rules/quality-check.md`）に従う。
   変更の規模による要否、`/simplify` と `/code-review` の順序、effort の指定は
   そちらが決める
2. `npm run typecheck && npm test && npm run test:e2e`
3. ユーザーの承認を得てからコミットする

指摘に対応したら、**意図的に実装を壊して該当テストだけが落ちることを確認する**。
このリポジトリでは、通ったはずのテストが実は何も検証していなかった例が
複数回あった（詳細は「Commands」節の「E2E で踏みやすい罠」を参照）。

## CI とデプロイ

デプロイのワークフローは 3 本ある。本体が `.github/workflows/deploy.yml`、ブログが
`.github/workflows/deploy-blog.yml`、ランチャーが `.github/workflows/deploy-app.yml`。
デプロイ先の Worker が別なので分けてある。
ほかに lockfile の検査（`verify-lockfile.yml`。後述の「action の固定」）がある。

### 本体（deploy.yml）

main への push で動く。

- `test` は**変更の内容によらず必ず走る**（push / pull_request の両方。
  `blog/**` か `app/**` だけの変更は、下の `paths-ignore` でワークフローごと走らない）
- `deploy` は `changes` ジョブの判定で、**配信物に影響する変更があるときだけ**走る。
  対象は `src/` `shared/` `worker/` `index.html` `package.json`
  `package-lock.json` `vite.config.ts` `cloudflare.config.ts`。ドキュメント・テスト・
  tsconfig・CI 設定だけの変更ではデプロイしない
- 判定の比較元は **`deployed` タグ**（deploy ジョブが成功時に進める軽量タグ）。
  直前の push と比べてはいけない。テスト失敗などでデプロイされずに終わった変更が、
  次の無関係な push で「変更なし」と判定されて**恒久的に取り残される**ため。
  タグが無いときは安全側に倒してデプロイする
- スキップされた後に手で出したいときは `workflow_dispatch`（Actions 画面の Run workflow）
- `blog/**` か `app/**` のみの変更は `paths-ignore` でワークフローごとスキップ
  （ブログ側、ランチャー側がそれぞれ拾う）

注意点:

- **`.github/` は `deploy_paths` に入っていない。** deploy ステップ自体を変えた
  （`cf deploy` にオプションを足した等）コミットではデプロイが走らないので、
  その変更を試したいときは `workflow_dispatch` を回す
- デプロイ先を変えるパスを増やしたら `deploy_paths` にも足すこと
- `git diff` には **`--no-renames`** が要る。付けないと配信パスの外へ移動した
  ファイルが移動先しか出力されず、削除を見落とす
- 判定は `grep -qE ... <<< "$changed"` と here-string で書く。パイプにすると
  `grep -q` の即時終了で `echo` が SIGPIPE を受け、`pipefail` により
  **黙って「変更なし」と誤判定する**（ジョブは成功したまま）
- `deployed` タグは毎回 force update されるので、手元で `git fetch --tags` すると
  `would clobber existing tag` と拒否されることがある。`git fetch --tags --force`
  で解消する（通常の `git pull` では起きない）

### ブログ（deploy-blog.yml）

`blog/**` `shared/**` と自分自身が変わったときだけ動く。テストが通れば main から
そのままデプロイする。

**マイグレーションの手順は無い。** `npm run deploy`（`cf deploy`）がビルドしてデプロイし、
lily がデプロイ後の最初のリクエストで足りないマイグレーションを当てる。当て終わるまで、
新しいスキーマを読むリクエストは失敗しうる。lily の `migrations/` は追加のみで書くという
前提で、列や表を落とすときは 2 回に分けて出す。

**lily は当てるのに失敗してもリクエストを配り続ける**ので、デプロイのステップは成功で
終わる。そのため deploy ジョブの最後で `/blog/posts.json` を叩き、200 でなければ落とす。
**`npm run deploy` の `--mode production` を外さないこと。** Access と Bluesky の vars は
`production` でだけ入る。

**本体の `changes` ジョブ（`deployed` タグとの差分判定）は意図的に持ち込んでいない。**
`paths` フィルタが既に「ブログに関係する変更のときだけ動く」を保証しているうえ、
ブログは毎回フルデプロイなので、テスト失敗でデプロイされずに終わった変更も次の
push で丸ごと出し直される。本体にあの仕組みが要るのは「取り残しが恒久化する」問題が
あるからで、ここに同じものを置くと `deployed` タグの衝突と複雑さだけが残る。

`shared/` を変えると本体とブログの両方のワークフローが走る（どちらの配信物にも入るため）。
`shared/tokens.css` と `shared/public/favicon.svg` は、ランチャー（`deploy-app.yml`）も走らせる。
**ランチャーは `tokens.css` を Lightning CSS を通さずに連結する**ので、`light-dark()` は
書き下されずにそのまま配られる。

**CI のトークンは「Account API Token」。** デプロイが `code: 7403`（権限なし）で
落ちたとき、User API Token の一覧を見ても目当てのものが無い。
編集するのは Manage Account → API Tokens の方で、要るのは Account / D1 / Edit。

### action の固定

**`uses:` は完全な版のタグ（`@v7.0.1`）で書き、実際に動く commit は
`.github/workflows/actions.lock` が固定する。** SHA を `uses:` に書かない（固定は lockfile が
受け持つので、SHA は読みにくくするだけになる）。

- lockfile は手で編集しない。`uses:` を変えたら repo のルートで `gh actions-lock` を実行し、
  書き換わった workflow と lockfile を一緒にコミットする
- `verify-lockfile.yml` が PR と main への push で `gh actions-lock --verify` を走らせる
- Dependabot の github-actions の PR は lockfile の該当エントリも作り直す
- 運用の正本は kan/dotfiles の `docs/github-actions.md`

## Architecture

### データとレイアウトの分離

- `src/board-data.ts` — ノート（付箋）とエッジの**静的な定義**。`WemaBoardData` を
  そのまま export する。ここの `x` / `y` は **1400x900 のリファレンスビューポート**を
  前提とした座標で、実行時にはそのまま使われない（下記参照）。
  ノートの `text` は HTML 文字列。アイコンは `simple-icons` のパスを
  data URI の SVG に組み立てる `siIcon()` ヘルパー経由で埋め込む
  （wema 公式ロゴだけは `wemaIcon()` に手書き SVG を持つ）。
- `src/main.ts` — ボードの生成と**レスポンシブ再配置**。`board-data.ts` の座標・サイズを
  起動時に `noteBases()` で退避し、`applyLayout()` がビューポート幅から実際の
  配置を決める（`MOBILE_BP` / `mobileOrder` / `REF_W` / `REF_H` などの定数と
  `isMobile()` / `getDesktopLayout()` は `src/layout.ts`）:
  - 768px 未満（`isMobile()`）: wema の `setStacked()` が `mobileOrder` の順で
    1 カラムに縦積みして**表示する**。**計算はサイト側に無い。** 渡すのは開始位置
    （`MARGIN` / `MOBILE_TOP`）、幅、間隔（`MOBILE_GAP`）、並び順だけ
  - 768px 以上: `getDesktopLayout()` が `REF_W` / `REF_H` に対する比率でスケールし、
    wema の `moveNotes()` に渡す。`poweredby` ノートだけは右下固定の例外
  - `applyLayout()` は次の 3 つを行う。
    1. 768px をまたいだときだけ: `<html>` の class `is-mobile` の付け外しと
       `setPageScroll()`。768px 未満ではボードのパンをやめ、ページをスクロールさせる
    2. 768px をまたいだときだけ: エッジの開閉。768px 未満へ入るときは全部のエッジを開き、
       768px 以上へ戻るときは `board-data.ts` の `collapsed` へ戻す
    3. 768px 未満では `setStacked()`。768px 以上では `moveNotes()` のあとに
       `setStacked(null)`（積んでいなければ何もしない。戻りではここで列を抜ける）

  - **`setStacked()` は付箋のデータを変えない。変えるのは描く位置と幅だけ。**
    積んでいる間も、データの位置と幅はデスクトップの配置のまま
    （`getNote()` は列の中の位置を返さない）。`moveNotes()` はデータを変えるので、
    積んでいる間に呼んでも画面は動かず、結果は `setStacked(null)` のあとに見える。
    3 が戻りで `moveNotes()` を先に呼ぶのはこのためで、付箋は列から新しい位置へ動く
  - **768px 未満では、接続線も折り畳みボタンも出ない。** `setStacked()` で積んでいる間、
    wema が両方を隠す（縦 1 列では、線が間の付箋の裏を通って隙間に切れ端だけが見える
    ため）。訪問者は 768px 未満でエッジを開閉できないので、2 で全部のエッジを開いて
    おかないと、Interests を読む手段が無くなる。768px 以上へ戻ると、接続線は元どおり出る
  - **768px 未満では、接続線の代わりに、つながっている付箋へのボタンが付箋の下に出る。**
    wema の `noteLinks`（`main.ts` の `WemaBoard` のオプション）が出す。接続線 1 本に
    ボタン 1 つで、押すと相手の付箋までページがスクロールする。中央の付箋は全部の付箋に
    つながっているので、ここが目次になる。出るのは `setStacked()` で積んでいる間だけ
    - **ボタンの描画、描き直し、スクロールは wema が持つ。サイト側が渡すのは色と余白だけ。**
      色は `src/style.css` の `.wema-board` に `--wema-note-link-*` の変数で指定する
      （wema の既定は白い板に濃い文字で、テーマに追従しない）。**`.wema-note-link` などの
      セレクタで色を上書きしないこと。** wema を上げたときに、変数の側とずれる
    - `--wema-note-link-accent-color` は、矢印と、押した先の付箋に少しの間だけ出る枠の色。
      接続線の代わりなので、接続線と同じ `--edge` にしてある
    - **`noteLinks` の `padding` は `MOBILE_TOP`。** 押した先の付箋をどこまでスクロール
      するかの余白で、wema の既定（24px）だと、左上に固定した見出しが付箋の上端に重なる
    - **ボタンの文字は、相手の付箋の本文の最初の行。** `board-data.ts` で付箋の 1 行目
      （`<b>Blog</b>` など）を変えると、ボタンの文字も変わる
    - **ボタンは付箋の枠の外（下）に出る。** 付箋の矩形には入らず、列の間隔
      （`MOBILE_GAP`）はボタンの下から数える
    - **E2E で付箋を見出しの文字（`hasText`）で探さないこと。** 中央の付箋のボタンにも
      同じ文字があり、2 枚に一致する。`e2e/render.spec.ts` の `noteContent()` を使う
    - `e2e/render.spec.ts` の「接続線の代わりに、つながっている付箋へのボタンが付箋の下に出る」が見ている
  - **`stackNotes()` に戻さないこと。** `stackNotes()` で積むと接続線と折り畳みボタンが
    出たままになる。線の切れ端が付箋の隙間に見え、訪問者が畳んだ場所には穴が空く
    （`stackNotes()` は呼んだ時点の列しか作らず、隠れている付箋を動かさない）。
    `e2e/render.spec.ts` の「接続線も折り畳みボタンも出ず、広げると接続線が戻る」が見ている
  - **ブレークポイントの判定は `isMobile()` の 1 箇所。** `src/style.css` のモバイル向けの
    指定は、メディアクエリではなく class `is-mobile` に付けてある。
    **`@media (max-width: 767px)` に戻さないこと。** 767.5px のような小数の幅では、
    JS は縦積みにして `pageScroll` を入れるのに、CSS は `overflow: hidden` のままになり、
    ページがスクロールできなくなる
  - resize 時は `duration: 300` を渡し、wema がノートとエッジを一緒に動かす
    （CSS transition だとエッジが追従しない）

ノートの位置やサイズを変えるときは `board-data.ts` を編集する。ただし
**新しいノートを追加したらモバイル用の `mobileOrder`（`src/layout.ts`）にも id を足す**こと
（漏れても wema が後ろへ積むので消えはしないが、位置の順で並び、選んだ順序から外れる。
`test/board-data.test.ts` が漏れを検知する）。

**縦積み、アニメーション、ページのスクロールは wema が持つ。サイト側に同じものを
書かないこと。** 二重に持つと、wema を上げたときに挙動が食い違う。足りない挙動は
wema（kan/wema）の issue にする（経緯は
[issue #40](https://github.com/kan/fushihara.net/issues/40)）。

なお `interests` ノートは `e-interests` エッジが `collapsed: true` なので、デスクトップ
では幅 0 で畳まれた状態が正しい（中央ノートの下に出る件数バッジを**クリック**すると
開く。hover では開かない）。モバイルでは上記のとおり展開される。

**折り畳みは wema の機能のデモを兼ねているので 1 本は残す。** 畳む先が Interests
なのは、初見で必要な情報ではなく、開いたときの中身が楽しいから。以前は `email` を
畳んでいたが、**連絡先がクリックしないと出ないのは本末転倒**だったのでやめた
（バッジには件数しか出ず、そこに何があるか分からない）。

**中央の付箋の下には、`Interests` と書いたボタンも出る。** バッジに名前が無いのを
補うもので、押すと `e-interests` を開閉する。wema の `renderNoteAccessory`
（`main.ts` の `WemaBoard` のオプション）で描く。付箋の枠のすぐ下に利用側の DOM を
置ける口で、**サニタイザを通らないので `button` を置ける**。

- **ボタンの表示（`aria-expanded` と `+` / `−`）は、エッジの状態から描く。**
  クリックでは `updateEdge()` を呼ぶだけで、表示は `edge:update` を受けて
  `refreshNoteAccessory('center')` で描き直す。バッジで開閉しても追従させるため。
  **クリックのハンドラの中で表示を書き換えないこと**
- **768px 未満では出さない**（`renderNoteAccessory` が `false` を返す）。全部のエッジが
  開いていて、`noteLinks` のボタンが相手を並べるため。`renderNoteAccessory` が読む
  `mobile` は `applyLayout()` が決めるので、768px をまたいだときは `applyLayout()` が
  `refreshNoteAccessory('center')` を呼ぶ
- **ボタンは左へ寄せてある。** バッジは下辺の中央に出るので、中央へ置くと重なる
- 件数バッジは残してある（wema の機能のデモ）。入口が 2 つあるのは意図どおり
- `e2e/render.spec.ts` の「中央の付箋の下のボタンで Interests を開閉でき、バッジにも追従する」が見ている

**Email の付箋の下には、アドレスをコピーする `Copy` ボタンが出る。** 同じ
`renderNoteAccessory` で描く。`mailto:` のリンクは、メーラーを設定していない訪問者には
何も起こさないため。

- **768px 未満でも出す**（`Interests` のボタンと違う）。縦積みでは、`Copy` の下に
  `noteLinks` のボタンが並ぶ
- **アドレスは `board-data.ts` の `EMAIL` が正。** 付箋のリンクとボタンが同じ値を使う
- コピーできたら 2 秒間 `Copied` と出す。**拒まれたときは `Copied` と出さない**
  （直前のコピーで出ていた `Copied` も消す）
- **`Copied` かどうかは `main.ts` の `emailCopied` に持ち、ボタンはそこから描く**
  （`setEmailCopied()` が `refreshNoteAccessory('email')` を呼ぶ）。`Interests` の
  ボタンがエッジの状態から描くのと同じ。**クリックのハンドラの中でボタンの文字を
  書き換えないこと。** wema が領域を描き直すと、書き換えた表示が消える
- **読み上げには、`<body>` の直下に置いた `role="status"` の要素で伝える。**
  フォーカス中のボタンの名前が変わっても読まれないため。付箋の下の領域には置けない
  （描き直しで作り直されると、読まれない）
- **`navigator.clipboard` が無い環境ではボタンを出さない**（HTTPS でも localhost でも
  ないページ）。付箋のリンクは残る
- `e2e/render.spec.ts` の「Email の付箋の下のボタンで、アドレスをコピーできる」
  「コピーを拒まれたら、ボタンは「Copied」と言わない」「コピーのあとに拒まれたら、
  前の「Copied」を残さない」が見ている
- **「`Copied` と出ていない」を `toHaveText('Copy')` で見ないこと。** 再試行するので、
  2 秒後に `Copy` へ戻ったところで通る。`{ timeout: 0 }` は「待たない」ではなく
  「無期限に待つ」なので、付けても同じ（壊して確認して見つけた）。
  `expect(await locator.textContent()).toBe('Copy')` で 1 回だけ見る

**Blog の付箋の下には、`RSS` のリンクが出る。** 行き先は `/blog/rss.xml`
（`blog/CONTRACT.md` にある公開 URL）。ボタンではなく `<a>` で、付箋の中のリンクと
同じく新しいタブで開く（`main.ts` の `noteLink()`）。

- **768px 未満では常に出す。768px 以上では、下の OSS の付箋との間隔が
  `ACCESSORY_ROOM`（40px）以上あるときだけ出す。** 間隔は `src/layout.ts` の
  `gapBelow()` が、`getDesktopLayout()` の結果から出す。`getDesktopLayout()` は座標を
  ウィンドウの高さに比例して縮めるが付箋の高さは縮めないので、低い画面では間隔が
  詰まり、リンクが OSS の付箋に乗る。1400x900 で間隔は 80px。
  **ウィンドウの高さ（`innerHeight`）が 780px を下回ると隠れる**
  （`test/layout.test.ts` の「RSS のリンクが出るのは高さ 780px から」）
- 出すかどうかは `applyLayout()` が resize のたびに決め、変わったときだけ
  `refreshNoteAccessory()` を呼ぶ（`src/layout.ts` の `BELOW` と、`main.ts` の `setRoomy()`）。
  **出すほうは、付箋の移動（300ms）が終わってから描く。** すぐ描くと、OSS の付箋が
  まだ近い位置にいる間、リンクが上に乗る。隠すほうは待たない
- `ACCESSORY_ROOM` は、リンクの実際の高さ（`.wema-note-accessory`。今は 34px）以上で
  ないといけない。`.note-action` の高さや余白を増やしたら一緒に見る（E2E が検知する）
- **Blog か OSS の付箋の `y` / `height` を変えると、隠れる境目が動く。** リファレンスの
  高さで入らなくなると、どの画面でも出なくなる（`test/layout.test.ts` の
  「Blog の下には、リファレンスの高さで RSS のリンクが入る」が検知する）
- `e2e/render.spec.ts` の「Blog の付箋の下に RSS へのリンクが出る」と
  「低い画面では RSS のリンクを出さず、OSS の付箋に重ねない」が見ている

**Skills と OSS の付箋の下には、データの出どころ（`via GitHub API`）が出る。**
ボタンではなく、押せない注記（`main.ts` の `sourceLabel()`、クラス `note-source`）。

- **出すのは、API から取れて付箋を書き換えたときだけ。** `loadDynamicData()` が
  `setSource()` を呼ぶ。API が落ちて `board-data.ts` の静的テキストのままの付箋には
  出さない（取れていないのに「GitHub から」とは言わない）
- **控えが返ったときは `via GitHub API (saved copy)`。** Worker が上流の失敗を
  前回の控えで凌いだ場合で、`src/api.ts` のフェッチャが `X-Backup: hit` を `backup`
  として返す（`Fetched<T>`）。付箋ごとに別の API なので、控えだったほうだけに出る
- **Blog には出さない。** 自分のサイトの中身で、出どころは自明なため（ユーザーの判断）。
  `fetchBlogPosts()` の戻り値は一覧のままで、`backup` を返さない
- **文言を「GitHub のデータそのもの」と読める言い方に変えないこと。** OSS は顔ぶれを
  手で選んでいて API から来るのは説明だけ、Skills は `EXTRA_SKILLS` を手で足している
- **低い画面で隠す判定は RSS のリンクと同じ仕組み**（`src/layout.ts` の `BELOW`）。
  Skills の下は Links、OSS の下は Powered by の付箋。文字 1 行なので、要る間隔は
  `SOURCE_ROOM`（28px。実際の高さは今 21.4px）。隠れるのは、ウィンドウの高さが
  Skills で 747px、OSS で 748px を下回ったとき（`test/layout.test.ts` が境目を固定）
- **付箋の下に何かを足すとき、すぐ下に付箋があるなら `BELOW` に 1 行足す。**
  足さないと `renderNoteAccessory` は何も描かない（`roomy` に入らないため）
- `e2e/render.spec.ts` の「GitHub から取った付箋の下に、出どころが出る」
  「上流が落ちて控えが返ったら、出どころにそう出る」「API が全滅しても静的な内容は残る」
  が見ている

**付箋の下に置くものに共通すること**（`Interests` / `Copy` / `RSS` / 出どころ。経緯は
[issue #43](https://github.com/kan/fushihara.net/issues/43)）:

- **押せるもの（ボタンとリンク）の見た目はクラス `note-action`、押せない注記は
  `note-source`**（`src/style.css`）。色は `shared/tokens.css` のトークン
- **押せるものには `data-wema-focus-key` を付ける。** wema は領域を描き直すたびに中身を
  作り直すので、付けないとキーボードのフォーカスが外れる
- **アイコンは inline の SVG で入れられる**（この領域はサニタイザを通らない）。
  そのため、**ボードの中の SVG を `svg path` のような広いセレクタで指さないこと。**
  接続線だけを指すときは `.wema-edges path`（`src/style.css` の明滅と、E2E の
  「接続線も折り畳みボタンも出ず、広げると接続線が戻る」）
- **768px 未満では、列がこの領域の高さを空ける。** 列の間隔は、付箋の下の領域
  （`.wema-note-under`。この領域と `noteLinks` のボタンが入る）の下から数える
- **768px 以上では、wema はこの領域の場所を空けない。** 下に付箋がある場所へ置くと重なる。
  すぐ下に付箋があるなら、`src/layout.ts` の `BELOW` に 1 行足す（下の付箋と、要る高さ）。
  `main.ts` の `renderNoteAccessory` は、`BELOW` にある付箋を間隔が足りるときだけ描く。
  **`gapBelow()` を呼ぶ分岐を `main.ts` に直接足さないこと**
- `Interests` と `Copy` は `BELOW` に入れていない（下が空いているため。高さ 450px ほどを
  下回るウィンドウでは重なりうる）

**畳む辺は 1 本のエッジが独占していないといけない。** wema の折り畳みボタンは
ノートの辺ごとに出て、**その辺のエッジが全部畳まれているときだけ件数バッジ**になる
（`s.every(e => e.collapsed)`）。他のエッジと同居していると、バッジが出ないうえに
ボタンを押すと巻き添えで畳まれる（Interests を OSS と同じ下辺に置いて実測した）。
そのため全エッジに `fromAnchor` を明示し（`auto` は座標で決まるので、ノートを動かした
拍子に同居する）、下辺は Interests 専用にしてある。左列 3 枚（Social / Skills / Links）・
右列 2 枚（Blog / OSS）という並びはこの制約から決まっている。
`e2e/render.spec.ts` の「折り畳みバッジから Interests を開ける」がこれを見張っている。

### サイトの見出し（左上）

`index.html` に直接置いた `<h1 class="site-brand">`。favicon と同じ `f.` マークと
`fushihara.net` を右上のテーマトグルと対称に固定表示する。**ボードの中（`#app`）には
置けない**。wema のサニタイザが `svg` を落とすため（トグルが外にいるのと同じ理由）。

- マークの `f` は `currentColor`（= `--text`）でテーマに追従し、丸だけ favicon と
  同じオレンジで固定する。**板は敷かない。** ライトで白い `f`、ダークで紺の `f` は
  背景に沈んで丸だけが浮く（favicon で踏んだのと同じ現象。実画面で見て決めた）
- **形（`path` の `d`）は `shared/public/favicon.svg` と `index.html` の 2 箇所にある。**
  `<use>` の外部参照は Safari が読まないので inline にせざるを得ない。片方だけ直して
  ずれないよう、`e2e/favicon.spec.ts` が両者の `d` を突き合わせている
- 見出しは `position: fixed` なので、モバイルの縦積みは `MOBILE_TOP`（56px）から始める。
  `MARGIN` のままだと 1 枚目のノートが見出しに重なる（`e2e/render.spec.ts` が矩形の
  重なりで検知する）

### 読み取り専用ロック

初期化直後はまだ編集可能で、動的データのロードが終わってから
`board.setViewOnly(true)` でロックする。**以後はロックを外さない。**

ロック中でも、`applyLayout()` が使う更新は wema が通す。

| 呼び出し | ロック中（viewOnly） |
|---|---|
| `updateNote()` / `moveNotes()` / `setStacked()` | 通る |
| `updateEdge()` | `collapsed` だけ通る。ほかのキーは無視される |
| `setPageScroll()` | 通る |
| `addNote()` / `deleteNote()` / `addEdge()` / `autoLayout()` | 何もしない |

**`setViewOnly(false)` で一時的にロックを外さないこと。** 外すと、wema はロックに
入った時点の位置と折り畳みへ戻す（ロック中の移動と開閉は一時的なものとして扱われる）。
レイアウトのたびに外すと、訪問者が動かした付箋と開いた Interests が resize のたびに
元へ戻る。

ロックを外さないので、訪問者の操作は次のように残る。

- 768px 以上で訪問者が開閉したエッジは、768px をまたがない resize ではそのまま残る
- 768px をまたぐと、エッジの開閉は `applyLayout()` が決めた状態に上書きされる
- 768px 以上で訪問者が動かした付箋は、次の resize で `applyLayout()` の配置に上書きされる
- **768px 未満では、エッジの開閉も付箋のドラッグもできない**（マウスでも同じ）。
  `setStacked()` で積んでいる間は、wema が折り畳みボタンを隠し、ドラッグを止める

### 動的データ（外部 API）

`src/api.ts` がフロント側のフェッチャ、`worker/` が Worker 側のプロキシ。
ブラウザから外部 API を直接叩かないのはレートリミット（GitHub）の回避、
全文入り RSS をブラウザで解析させないため（ブログ）、およびエッジキャッシュのため。

| エンドポイント | 上流 | ボードの反映先 |
|---|---|---|
| `/api/blog` | `fushihara.net/blog/posts.json` | `blog` ノート（Worker 側で JSON に均す） |
| `/api/github` | GitHub `users/:name/repos` | `oss` ノート（fork は front 側で除外） |
| `/api/github-languages` | 同上を 100 件取得 | `skills` ノート（Worker 側で言語を集計） |

#### どのリポジトリ・どの言語を見せるか

**OSS 付箋の顔ぶれは `board-data.ts` の `OSS_REPOS` が決める。** 自動で選ぶと、
`pushed` 順では star のある古い資産が全部漏れ、star 順では 10 年前の Perl ばかりに
なって「今動いている」ことが伝わらない（star 上位は共同開発のものも多い）。
API から補完するのは**説明だけ**で、star は出さない（顔ぶれを手で選んでいる以上、
数字は並びの根拠にならない）。API が落ちた日は静的テキストの名前とリンクが残る
（`test/board-data.test.ts` が静的テキストにも全部載っていることを見ている）。
**件数を増やすとカードからはみ出す**ので、`oss` ノートの `height` も一緒に見ること
（`e2e/render.spec.ts` の「付箋の中身がはみ出さない」が検知する）。

**Skills は「直近 3 年に触ったリポジトリ」だけを数える**（`SKILL_WINDOW_YEARS`）。
リポジトリ数の累積は「昔たくさん書いた言語」に引っ張られ、今の主戦場と食い違う。
あわせて `NON_LANGUAGES`（`Dockerfile` / `Shell` / `Makefile` / `HTML` / `PowerShell` 等）
を除外する。「Dockerfile が書けます」は読み手に何も伝えないため。直近に何も触って
いなければ全期間で数える（空のカードを出さないため）。

**フレームワークや道具は `board-data.ts` の `EXTRA_SKILLS` に手で書く。** GitHub の
`language` はリポジトリごとに主要 1 言語しか返さないので、Vue のように混在するものは
埋もれる。全言語を返す API はリポジトリごとに 1 リクエスト必要で（直近 3 年で 20 本
＝ 21 リクエスト）、Cloudflare の出口 IP 共有では未認証レートリミットに当たりやすく
なるため採らなかった（実際に 403 を踏んでいる）。集計結果と重複したものは `main.ts`
が落とす。**行が増えると `skills` ノートからはみ出す**ので `height` も一緒に見ること。

- `worker/index.ts` — ルータ。`caches.default` の参照と `ctx.waitUntil` での書き込みを
  一箇所に集約しているので、**個々のハンドラはキャッシュを意識しない**
- `worker/api.ts` — 3 ハンドラ。`githubRepos` は上流をそのまま流すだけなので
  `proxy()` に寄せてある

`loadDynamicData()` は `Promise.allSettled` なので、どれか失敗しても
`board-data.ts` の静的テキストがそのまま残る。

- `src/note-html.ts` — ノートの text を組み立てる小物（`escapeHtml` / `moreLink`）。
  `board-data.ts` と `main.ts` の両方から使う。DOM に触れないのでテストから読める
- Blog 付箋の日付は **`shared/date.ts` の `isoDate()`**。ブログ本体の記事日付と
  同じ関数なので、`/` と `/blog/` で同じ記事の日付がずれない
  （JST 固定にしている理由はそのファイルの doc comment）

#### 上流が落ちたときの控え

`worker/index.ts` はキャッシュのキーを 2 本持つ。通常の 1 時間のものと、成功した
レスポンスだけを 30 日残す `/__backup/<path>`。上流が失敗したら控えを
`X-Backup: hit` を付けて返し、カードが「Loading...」に戻るのを防ぐ。GitHub の未認証
レートリミットは Cloudflare の出口 IP 共有で割と簡単に枯れるため。

- **どちらのキーも `cacheKeys()` が組み、そのエンドポイントが解釈するクエリしか
  見ない**（`ROUTES` の `keyParams`）。`?utm_source=…` でキーが割れると、中身が同じ
  でも毎回上流を叩き、控えで守りたかったレートリミットをそこで消費する。
  **ハンドラが読むクエリを増やしたら `keyParams` にも足すこと**（漏れると別々の
  リクエストが 1 つのキャッシュを共有する）
- 控えを返すときの `Cache-Control` は 5 分。1 時間持たせると上流が復旧しても
  ブラウザ側に古いカードが残る
- 控えが無ければ上流のエラーをそのまま返す（ボードは静的テキストのまま残る）
- **200 でも中身を取り出せなかったら非 ok を返すこと。** 空のレスポンスを 30 日
  控えに書くと、上流が直っても付箋が「Loading...」で固定される
  （`/api/blog` が記事 0 件を 502 にしているのはこのため）

`caches.default` はデータセンター単位で、追い出されることもある。全世界で確実に
残す必要が出たら KV に移す。

#### `/api/blog` が読むもの

**ブログの `posts.json`。** lily が本体サイトのために生やしている口で、
`{ id, title, url, published_at, description, tags }` を返す。`/api/blog` は
そこから `{ title, link, date }` だけを取り出す（**知らないキーは見ない**ので、
ブログ側が列を増やしても本体は壊れない）。

`count` はそのまま `posts.json` の `limit` に渡す（既定 5・上限 20 で同じ形）。
**上流が `limit` を無視しても本体側で絞る。**

取り出せた記事が 0 件なら 502 を返して**前回の控えで凌ぐ**（上の「上流が落ちたときの
控え」参照）。

##### 取りに行き方（同一ゾーンの罠）

**素の `fetch('https://fushihara.net/blog/posts.json')` で取ってはいけない。**
Worker から同一ゾーンの URL へのサブリクエストは、**その Worker ルートを再実行せず
origin へ向かう**。このゾーンに origin は無いので 522（接続タイムアウト）になる。
本番で踏んだ。**ローカル dev は素の外向き fetch なので、これを一切再現しない。**

そのため `cloudflare.config.ts` の `BLOG`（`bindings.worker()` → `fushihara-blog`）でブログ
Worker を直接呼ぶ。ローカルにはそのセッションが無く binding は 503 しか返さないので、
`worker/api.ts` の `isLocal()` が `localhost` / `127.0.0.1` / `*.localhost`
（roji run が付けるホスト名）のときだけ公開 URL への
素の fetch に切り替える（同一ゾーンの制限は本番のエッジの話なので、ローカルからは
普通に読める）。両方の経路は `test/worker.test.ts` で固定してある。

service binding はテストのプールにも存在しないので、`vitest.config.ts` の
`miniflare.serviceBindings` でスタブに差し替えている（無いと workerd が起動時に
落ちてテストが 1 つも動かない）。

### ルーティング設定

`cloudflare.config.ts` の `assets.runWorkerFirst: ['/api/*', '/']` で、API パスと
トップページだけ Worker に流す（Pages の `_routes.json` 相当）。それ以外は
静的アセットが直接返る。

**`notFoundHandling` は指定していない（既定の `"none"`）。** どのアセットにも
一致しないリクエストは Worker に届き、`worker/pages.ts` が受ける。robots.txt と
sitemap.xml もこの経路で返している（静的ファイルではない）。HTML の 404 は
今までどおり、アセット側の本文の無い 404 をそのまま返す。

- 以前の `"404-page"` でも、`404.html` が無い今はローカルの workerd で Worker に
  届いた（実測）。それでも `"none"` にしてあるのは、`404.html` を置いた日に
  アセット側が答えて Worker に届かなくなり、robots.txt、sitemap.xml、Markdown の
  404 が黙って消えるため
- **`404.html` を置くなら、robots.txt と sitemap.xml を `runWorkerFirst` に足すこと**
  （E2E の「robots.txt が sitemap.xml を指し、sitemap.xml が配られる」が検知する）
- 存在しないパスへのリクエスト（ボットの `/wp-login.php` など）も Worker を呼ぶ

### AI エージェント向け（Markdown・JSON-LD・robots.txt）

経緯は [issue #58](https://github.com/kan/fushihara.net/issues/58)。中身は
`src/agent.ts`（DOM に触れない純粋モジュール）が組み、`worker/pages.ts` が
ヘッダーを付けて返す。

| URL | 返すもの |
|---|---|
| `/`（`Accept: text/markdown`） | 付箋の中身の Markdown。HTML と同じ URL |
| `/`（それ以外） | 静的な `index.html`。`env.ASSETS.fetch(request)` にそのまま渡す |
| `/robots.txt` | AI のクローラを含めて全部許可。ブログの管理画面と API（`/blog/admin/` と `/blog/api/`）だけ `Disallow` |
| `/sitemap.xml` | `/` の 1 件だけ。ブログの記事はブログのサイトマップが持つ |
| `/.well-known/api-catalog` / `ai-catalog.json` / `mcp/server-card.json` | ブログ（lily）の文書へ 307 で転送する（`worker/pages.ts` の `WELL_KNOWN_REDIRECTS`） |
| `/.well-known/site.standard.publication/blog` | ブログ（lily）の応答をそのまま返す（転送しない。下の「root の `/.well-known/`」） |
| どれにも一致しないもの | `Accept: text/markdown` なら Markdown の 404。それ以外は素の 404 |

- **Markdown は付箋のデータ（`board-data.ts`）から組む。** `index.html` には
  `#app` しかないので、HTML を変換する方式では中身が空になる。付箋の `text` の
  HTML を、`src/agent.ts` の `parseNote()` が見出しと行に分ける（自分で書いた
  付箋だけが相手なので、汎用の HTML パーサは持たない）。並びは `mobileOrder`
- **アイコンのリンクの文字は `img` の `alt`。** `board-data.ts` の `iconLink()` が
  付ける。省くと Markdown が `[](https://…)` になる（`test/agent.test.ts` が検知する）
- **API から取る中身（Blog の記事、Skills、OSS の説明）は Markdown に入らない。**
  ブラウザで付箋を書き換えるだけで、Worker は知らない。`Loading...` は出さず、
  中身がそれだけの Skills は節ごと落とす。Blog は `/blog/` へのリンクが残る
  （ブログ側も Markdown を返す）
- **出し分けの条件はブログ（lily）と同じ。** `text/markdown` が `text/html` より
  上に来るときだけ Markdown。同点は HTML（`worker/pages.ts` の `prefersMarkdown()`）
- **Markdown は `Cache-Control: private`。** Cloudflare のエッジは
  `Accept-Encoding` 以外の `Vary` を見ない。今は Worker が先に動くのでエッジの
  キャッシュを通らないが、Cache Rules を足した日に HTML の読者へ Markdown が返らない
  ように
- **HTML の ETag と 304 はアセット側が扱う。** Worker は `If-None-Match` ごと
  `env.ASSETS.fetch(request)` に渡し、返ってきたものに `Vary: Accept` と `Link` を
  足すだけ（`Vary` は上書きせずに足す）
- **`Link` は `rel="alternate"`**（同じ URL のもう片方の形と、ブログの RSS）と
  `rel="sitemap"`、`rel="api-catalog"`（`worker/pages.ts` の `DISCOVERY`）。
  isitagentready は `alternate` で合格にする
- **robots.txt の方針（全部許可、`ai-train=yes` を含む）はユーザーの判断。**
  AI のクローラは名指しのグループにも同じ規則を書いてある。自分の名前のグループが
  あるクローラは `*` のグループを読まないので（RFC 9309）、`Disallow` も
  両方に要る。Cloudflare の managed robots.txt を有効にしていると、Cloudflare が
  この前に自分の行を足す
- トップページの JSON-LD（`WebSite` と `Person`）は `vite.config.ts` がビルド時に
  `<head>` へ焼く（下の「SNS アカウントの宣言」と同じ理由）
- **`index.html` の `<title>` と `og:title` / `og:description` / `og:url` / `og:image` は
  `{{SITE_TITLE}}` / `{{SITE_DESCRIPTION}}` / `{{SITE_ORIGIN}}` と書き、`vite.config.ts` の
  `siteMeta()` が置き換える。** 正は `src/agent.ts` と `shared/profile.ts`。Markdown 版の
  frontmatter と JSON-LD も同じ値を使う。`index.html` に文字列を直書きに戻さないこと
  - **`%SITE_TITLE%` の形にしないこと。** Vite 自身が `%名前%` を環境変数で置き換え、
    こちらより先に動く（同じ名前の環境変数があると、こちらの値が黙って負ける）
  - 知らない名前を書くと、`siteMeta()` がビルドを止める
- **付箋の仮の文字は `board-data.ts` の `LOADING`。** Markdown はこの文字の行を出さない。
  付箋に直書きすると Markdown に漏れる
- `test/worker.test.ts` と `test/agent.test.ts`、`e2e/render.spec.ts` の
  「AI エージェント向け」が見ている

#### root の `/.well-known/`

**root の `/.well-known/` は本体が受ける。** lily は mount（`/blog`）の外を配らないため。
経緯は [issue #59](https://github.com/kan/fushihara.net/issues/59)。転送の表は
`worker/pages.ts` の `WELL_KNOWN_REDIRECTS`。

- **中身を写さずに転送する。** RFC 9727 が、同じ文書を複数の場所に置くときは転送を
  勧めているため。中身の正はブログ側の 1 つになる
- **`mcp/server-card.json` は lily の置き場（`/blog/mcp/server-card`）と名前が違う。**
  isitagentready は SEP-1649 の決まった名前（`/.well-known/mcp/server-card.json` など）しか
  見ない。`/blog/mcp/server-card` は見に行かない（2026-11-14 に isitagentready の
  llms-full.txt で確認）
- **307 にする。** 308 / 301 はブラウザが恒久的に覚えるので、行き先を変えた日に戻せない
- **307 にも `Access-Control-Allow-Origin: *` を付け、OPTIONS には 204 を返す。** lily は
  3 文書とも `*` で配るが、別のオリジンのブラウザは 307 の時点で CORS の検査を通れない。
  GET / HEAD / OPTIONS 以外は 405
- **API Catalog は 307 にも `Link: rel="api-catalog"` を付ける**（RFC 9727 の 2 節）。
  転送を追わずに HEAD の応答だけを見るクライアントのため
- **転送は `PAGES` より先に引く**（`worker/index.ts`）。`PAGES` は GET / HEAD しか
  通さないので、そこに入れると OPTIONS が 404 になる
- `/.well-known/*` は `runWorkerFirst` に入れていない。静的アセットに無いので
  Worker に届く（上の「ルーティング設定」の `notFoundHandling`）
- **lily で `mcp: false` にしたら、`ai-catalog.json` と `mcp/server-card.json` の行を消す。**
  lily はその 2 つを配らなくなり、転送の先が 404 になる
- **転送先が実在するかはテストで見ていない**（lily のパスは本体のテストから引けない）。
  lily を上げたら `curl -sIL https://fushihara.net/.well-known/api-catalog` などで確かめる
- `test/worker.test.ts` の「root の /.well-known/」が見ている

**standard.site の `/.well-known/site.standard.publication/blog` だけは転送しない。**
BLOG の service binding でブログの `/blog/.well-known/site.standard.publication` を読む。
返すのは、その本文、ステータス、ヘッダーそのまま（`worker/pages.ts` の `standardPublication()`）。
経緯は [issue #79](https://github.com/kan/fushihara.net/issues/79)。

- **307 にしないこと。** standard.site の文書（https://standard.site/docs/verification ）は、
  検証側がリダイレクトを追うかどうかに触れていない（2026-12-15 に確認）。追わない検証側では
  307 で失敗する
- 中身は publication の AT-URI。値はブログの D1 にあり、lily が書くのは記事を Bluesky へ
  最初に告知したとき。**告知するまでは、ブログとこのパスの両方が 404 を返す**
- 素の fetch で読まないのは `/api/blog` と同じ理由（「取りに行き方（同一ゾーンの罠）」）。
  ローカルでは `fetchBlog()` が公開 URL を素の fetch で読む
- **ブログのサイトの URL か mount を変えたら、このパスも変える。** standard.site は
  publication の URL のパスを `/.well-known/site.standard.publication` の後ろに付けて見に行く
- 記事ページの `<link rel="site.standard.document">` はブログのテーマが出す
  （`blog/src/site/layout.ts`。`blog/test/config.test.ts` が見ている）

### tsconfig を分けている理由

`src/`（DOM lib）と `worker/`（Workers ランタイム型）を同じ tsconfig に入れると
`Request` / `Response` / `caches` の型が衝突する。そのため
`tsconfig.app.json`（`src`）/ `tsconfig.worker.json`（`worker`）/
`tsconfig.test.json` / `tsconfig.e2e.json` に分け、共通のコンパイラオプションは
`tsconfig.base.json` に置く。ルートの `tsconfig.json` は `references` だけを持ち、
`tsc -b` が 4 つをまとめて見る。

`shared/` は `src/` の外にあるので、`composite: true` の都合で参照する側の `include`
に明示的に足す必要がある（列挙していないファイルを import するとエラーになる）。
`blog/` は独立プロジェクトなので、この `references` には入らない（あちらの `tsc` が見る）。

`.cloudflare/types/index.d.ts` は `cf workers types` の生成物（`Env` とランタイム型）で
git 管理外。`cloudflare.config.ts` を変えたら再生成が要る（`npm run build` と
`npm run typecheck` が毎回走らせる）。生成された型が `cloudflare.config.ts` を import する
ので、`tsconfig.worker.json` と `tsconfig.test.json` の `include` にそれも入れてある。

### テーマ（ライト / ダーク）

色は **すべて `shared/tokens.css` の CSS カスタムプロパティ**に集約してある。
本体サイト（`src/style.css`）とブログ（`blog/src/site/blog.css`）が両方これを
`@import` する。パレットを 2 箇所に持つと必ずずれるので、色の定義はここだけに置く。
JS は `data-theme` を切り替えるだけで、色を一切持たない。

```
:root                                  color-scheme: dark（既定）
:root[data-theme='light']              color-scheme: light
@media (prefers-color-scheme: light)
  :root:not([data-theme='dark'])       JS 無しでも OS 設定に従う
```

**色は `light-dark(ライト値, ダーク値)` で 1 回だけ書く。** どちらが使われるかは
`color-scheme` が決めるので、2 つのパレットがずれようがない。Vite 8 の Lightning CSS
が古いブラウザ向けのフォールバックを自動生成するため、対応状況を気にする必要もない。

例外は `--icon-filter` と `--icon-opacity` の 2 つ。`light-dark()` は色専用で
`filter` や数値には使えないため、この 2 つだけ 3 ブロックに分かれている。
**触るときは 3 箇所すべて直す。**

- `shared/theme.ts` — DOM に触れない純粋モジュール（`STORAGE_KEY` / `nextTheme` /
  `resolveInitialTheme`）。workerd プールのユニットテストから使えるようにこの形に
  している。ブログも同じものを読む。**`STORAGE_KEY` が本体とブログでずれると、
  `/` と `/blog/` を行き来したときにテーマの選択が引き継がれない**
- `shared/theme-storage.ts` — 保存の読み書き。`localStorage` は**プライベートモードで
  throw する**ので try/catch で包む。本体とブログで共用するのは、保存の扱いが
  ずれると片方だけテーマが消えるため。`theme.ts` と分けてあるのは、あちらを DOM に
  触れない純粋モジュールに保つため（workerd プールのテストから読む）
- `src/theme-toggle.ts` / `blog/src/site/client.ts` — 各サイトの DOM 側。
  ボタンの作り方が違う（本体は JS で生成、ブログは配信する HTML にあるものを拾う）ので
  分かれている。OS 設定に追従するかどうかは保存値ではなく `chosen` フラグで判定する。
  `getItem` は通るのに `setItem` だけ throw する環境（Safari プライベートモード /
  QuotaExceededError）で、保存に失敗したユーザーの選択を OS 側の変更に奪われないため
- `index.html` の `<head>` にある同期スクリプトが、保存値を**描画前に** `data-theme` へ
  stamp する。モジュールスクリプトは defer なので、これが無いとちらつく。
  `STORAGE_KEY` の文字列をここに直書きしているので、変えるときは両方直す
  （ブログ側は `site/layout.ts` が `shared/theme.ts` から埋め込むので直書きしていない）

### favicon

実体は **`shared/public/`** に置き、本体は `vite.config.ts` の `publicDir` がそこを
向き、ブログは `blog/static-assets.ts` の `blogAssets()`（lily の `lilyAssets()`）が合わせる。同じアイコンを
2 箇所に置くと必ず片方だけ古くなるため。ブログ側の参照は `/blog/favicon.svg` のように
mount 付きになり、`<mount>/favicon.svg` への要求を Worker が binding 経由で読み替える
（配るものの一覧は `blog/src/site/meta.ts` の `ASSET`。**lily の設定として渡す**ので、
core は 1 つも知らない）。

**片方のサイトだけの静的ファイルが要るようになったら、置き場所を分けること。**
`shared/public/` に置いたものは両サイトに配られる。ブログ側は `lilyAssets()` の
`public` に並べたディレクトリを重ねるだけで選べない。本体も `publicDir` を丸ごと
向けているので選べない。
「本体だけ」に効かせたい静的ファイルが出たら、本体に `public/` を戻して
共有物をビルド前にコピーする形へ寄せる（`robots.txt` と `sitemap.xml` は静的
ファイルにせず、本体の Worker が組んでいる。「AI エージェント向け」参照）。

3 つとも同じマークと配色（紺 `#1A1A2E` の板に白い `f` とオレンジ `#FF6B00` の丸）。
**違うのは角だけ。**

| ファイル | 角 | 用途 |
|---|---|---|
| `favicon.svg` | 角丸 `rx=10`（64 基準） | SVG に対応するブラウザ |
| `favicon.ico` | 同上 | 32x32。非対応ブラウザと素の `/favicon.ico` 要求 |
| `apple-touch-icon.png` | **ベタの正方形** | 180x180。iOS のホーム画面など |

`apple-touch-icon.png` だけ角を丸めないのは、iOS が自分でマスクをかけるため。
こちらで丸めると二重に丸まるうえ、角に空いた透明部分を黒く塗られる。

- **link タグは `.ico` を先に書く。** SVG に対応するブラウザはそちらを選ぶ
- **3 つとも不透明の板を敷く。テーマ追従はしない。**
  最初は `favicon.svg` だけ背景透明にして、`@media (prefers-color-scheme)` で
  `f` の色を切り替えていた。**本番で「オレンジの丸しか見えない」状態になった。**
  `prefers-color-scheme` は OS の設定であって、ブラウザのタブバーの明るさとは別物
  だから。OS がダーク・ウィンドウがライトだと、白い `f` が明るいタブバーに乗って消える。
  そもそも favicon の SVG からは `localStorage` を読めないので、テーマトグルで
  明示的に選んだ側にも追従できない。追従は最初から半分しか届いていなかった。
  ついでに `apple-touch-icon.png` は透明にできない（iOS がホーム画面で透明部分を
  黒く塗る）ので、板を敷けば 3 ファイルの配色が揃い、`shared/tokens.css` との
  色の重複も消える。**透過に戻さないこと。** `e2e/favicon.spec.ts` が見張っている
- ラスタ 2 つは `favicon.svg` を headless Chrome で書き出し、`sharp` で 16 色
  パレットに落として作った（実質 2 色の絵なので、フルカラーのままだと 2.4KB、
  パレット化すると 0.9KB）。`.ico` は 32x32 の PNG を ICO コンテナに 1 枚だけ
  入れたもの。作り直すときは `favicon.svg` を流用する。
  **`apple-touch-icon.png` は `rx` を外して書き出すこと**（上表のとおり、
  ここだけベタの正方形）
- **`favicon.svg` のコメントにハイフン 2 個を書かないこと。** SVG は XML なので
  `<!-- ... --text ... -->` は不正になり、ファイル全体がパースエラーになる
  （CSS 変数名を裸で書いて実際に踏んだ）。壊れていても 200 で配信されるので、
  ブラウザのタブに何も出なくなるまで気付けない
- 配線は壊れても画面に出ないので、link タグと実体（200 / 空でないこと / SVG が
  パースできること）を E2E で突き合わせている
  （本体は `e2e/favicon.spec.ts`、ブログは `blog/e2e/blog.spec.ts` の「配信物」節）。
  透過とテーマ追従に戻していないかは、**実際に描画した画素**で見ている。OS 設定を
  ライト / ダークに振って、板が不透明で `f` が板と 4.5:1 以上のコントラストを持つこと。
  ソースの文字列で検査すると `light-dark()` で書き直された形をすり抜ける。
  実体の検証に `<img>` のデコードを使ってはいけない。`page.route()` を張った状態だと
  **ICO だけデコードに失敗する**（Playwright の傍受の副作用で、ファイルは壊れていない）

### OGP の絵は 2 枚（本体とブログ）

**`ogp.png`（1200x630）だけはサイトごとに別**（favicon 3 点は共有のまま）。

| ファイル | 出るところ | 中身 |
|---|---|---|
| `shared/public/ogp.png` | 本体（`/ogp.png`） | `f.` マーク + `fushihara.net` |
| `blog/public/ogp.png` | ブログ（`/blog/ogp.png`） | `f.` マーク + 「ふしはらねっとのぶろぐ」 |

最初は共有の 1 枚を両方が使っていたが、**どちらのリンクを貼っても同じ絵が出る**ので
分けた。`blog/static-assets.ts` の `blogAssets()` は共有（`shared/public`）を先に、
`blog/public` を後に並べるので、**同じ名前があればブログ側が勝つ**。順序を入れ替えると
本体の絵が黙って配られる（`blog/e2e/blog.spec.ts` の「配信物」節がバイト列で見張る）。

**`og:image` は絶対 URL でないとクローラが解決できない**ので、本体は `index.html` に
直書き、ブログは `blog/src/site/meta.ts` の `SITE.ogImage` に持つ（lily の設定として
渡す。core は絵の配信にも URL の組み立てにも関与しない）。
配線が切れても画面には出ないので、本体は `e2e/favicon.spec.ts`、ブログは
`blog/e2e/blog.spec.ts` の「配信物」節が meta と実体を突き合わせている。

**ブログの記事は添付から 1 枚を選んで上書きできる**（管理画面の「OGP に使う」。
Bluesky のリンクカードにも同じ絵が出る）。記事の側の形は `blog/CONTRACT.md` の `ogp`。

作り直すときは `f.` マークと文字を並べた HTML を headless Chrome で 1200x630 に撮り、
`sharp` の 64 色パレットに落とす。
ブログ側の見出しは配信しているのと同じ Noto Sans JP。

### SNS アカウントの宣言（`rel="me"`）

`<head>` に `<link rel="me">` を並べて「このリンク先は自分だ」と宣言している。
URL は **`shared/profile.ts` の `SOCIAL` が正**。Social 付箋（`src/board-data.ts` の
`SOCIAL_LINKS` がアイコンを当てる）、`<head>` の `rel="me"`、トップページの
JSON-LD の `sameAs` がそこから出る。ブログ（lily）の
JSON-LD の著者の `sameAs` も同じ `shared/profile.ts` を読む
（`blog/src/site/meta.ts`）。

- **差し込みは `vite.config.ts` のプラグイン（ビルド時）。** 出す値はリクエストに
  依らないので Worker で組まない。トップページは `Accept` の出し分けのために
  Worker を通るが、HTML はビルドした `index.html` をそのまま返す
  （「AI エージェント向け」）
- **読むのは Mastodon**（相互リンクを見て検証マークを付ける）。**X も Bluesky も
  読まない。** 宣言としては正しいが、消費者は限られる
- Bluesky には `twitter:site` に当たる meta が無い。リンクカードは `og:*` だけを見る。
  そのかわりハンドル自体がドメイン（`kan.fushihara.net`）で、`_atproto` の TXT
  レコードが持ち主の証明になっているので、**サイト側に足すものが無い**
- 付箋と `<head>` がずれていないかは `e2e/render.spec.ts` が実際に配信された HTML で
  突き合わせる。`rel="me"` は相互リンクで初めて意味を持つので、URL が 1 文字違うと
  黙って効かなくなる

### wema のサニタイザという制約（重要）

wema はノートの `text` を **許可リストでサニタイズ**する
（`node_modules/@kanf/wema/dist/wema.js` の `src/utils/sanitize.ts` 領域）。

- **`svg` と `button` は除去される** → 対話的な UI をノート内に置くことはできない。
  テーマトグルが `#app` の外にいるのはこのため。**付箋の枠の下なら置ける**
  （`renderNoteAccessory`。「データとレイアウトの分離」の `Interests` のボタン）
- `class` は全タグで通る。`style` は
  `color / background-color / font-size / font-weight / font-style / text-decoration /
  text-decoration-line / text-align / margin / padding / display / list-style-type /
  white-space` だけ通る
- **`href` / `src` の URL はスキームの許可リストを通る。** 通るのは `http` / `https` /
  `mailto` / `tel` と相対 URL。`data:` は `<img>` の `data:image/…` のように、タグと
  種類が合うメディアだけ通る。それ以外（`file:` や独自スキーム）は属性ごと落ちる。
  `board-data.ts` のアイコンが `<img>` の data URI で通っているのはこの例外による
- したがって**ノート内の色はインライン `style` ではなく class で当てる**。
  二次テキストは `class="muted"`（`--text-muted` に追従）。インラインで色を書くと
  片方のテーマに固定されてしまう

`board-data.ts` のアイコンは `#999` を焼き込んだ data URI なので、テーマ追従は
CSS の `filter: var(--icon-filter)` で行っている（ライトでは `invert(1)`）。

wema が `--wema-anchor-color` から塗る折りたたみバッジは、アンカーを隠すために
その変数を `transparent` にしている都合で**素の板に白文字が乗る**。
`.wema-note-collapse-btn` / `-badge` に独自の背景を当てて回避している。

### スタイルの上書きが効く理由

`main.ts` は wema の CSS を読んだ**後**に `src/style.css` を読むので、同じ
`.wema-board` セレクタでこちらが勝つ。wema が色について JS からインライン設定するのは
`--wema-note-color`（ノート左端の帯）だけなので、色はすべて CSS で上書きできる。

**ノートと接続線の SVG は `.wema-board` の直下ではなく、その中の `.wema-viewport` に
入っている。** `.wema-board > .wema-note` のように直下を前提にしたセレクタは当たらない。
パンとズームは `.wema-viewport` の `transform` として掛かる。

### パンとズーム

**wema のパンとズームは、768px 以上で機能のデモとして有効のままにしてある。**
`WemaBoard` に `wheelPan` / `wheelZoom` を渡していないので、次の操作でボードが動く。

| 操作 | 動き |
|---|---|
| ホイール | パン |
| 空いている場所の左ドラッグ（ロック中） | パン |
| Ctrl / Cmd + ホイール、ピンチ | ズーム |
| 空いている場所のダブルクリック（ロック中） | その位置を中央へ |

- ノートの座標（`getDesktopLayout()` が決める値）は変わらない。動くのは表示位置だけ
- **モバイル幅（768px 未満）では、パンもズームも止まる。** wema の `pageScroll`
  （`main.ts` の `setPageScroll()`）が、ボードを付箋の高さまで伸ばしてページの一部にする。
  指のスワイプもマウスのホイールも、ページのスクロールになる。
  **`wheelPan: false` や `.wema-board` への `!important` の上書きで代用しないこと。**
  `wheelPan` は生成時にしか読まれず、768px をまたぐ resize に追従できない
- **スクロールするのは `body`。** `html` と `body` の両方が `overflow-y: auto` なので、
  `window.scrollY` は 0 のまま動かない。スクロール量を見るときは `document.body.scrollTop`
- **`#app` の高さは 768px 未満で固定しない**（`src/style.css` の `height: auto`）。
  ボードはコンテナからはみ出して伸びるので、固定すると最後の付箋まで届かない
- E2E（`e2e/render.spec.ts`）が見るのは次の 2 つだけ。
  - モバイル幅でホイールがページをスクロールすること
    （「ホイールでページが最後の付箋までスクロールする」）
  - 狭めてから 768px 以上へ戻したあと、ホイールでボードがパンすること
    （「狭めてから戻すと、元の配置と折り畳みに戻る」）

  **ドラッグ、ズーム、ダブルクリックを見る E2E は無い。** wema を上げたときは手で確かめる

## ブログ（blog/）と CMS（@kanf/lily）

**`/blog` を配っているのは `blog/`。中身の CMS は
[`@kanf/lily`](https://github.com/kan/lily)（別リポジトリ）。** 切り出しの経緯は
[issue #6](https://github.com/kan/fushihara.net/issues/6)。

```
@kanf/lily  CMS。fushihara.net を 1 つも知らない。npm から入る
blog/       fushihara.net としての設定・テーマ・静的アセット・E2E
```

**このリポジトリに lily のソースは無い。** 直したいときは
[kan/lily](https://github.com/kan/lily) を clone して、あちらでタグ（`v*`）を
打つと CI が publish する。こちらへ届くのは dependabot の PR か、手で
`npm install @kanf/lily@latest` したときだけ。

**往復したいときだけ `file:` か `npm link` で手元の木へ向ける。** そのときは
lily の `exports` が `dist/lib`（`tsc` が出した `.js` + `.d.ts`）を指すので、
**`.ts` を直しただけでは blog に届かない** ―― あちらで `npm run build:lib:watch` を
併走させること。lily の `lilyAssets()` が起動時に古い `dist/lib` を弾く（判定は lily の
`scripts/check-fresh.mjs`。黙って通すと**古い成果物に対してテストが通る**）。

**管理画面と migrations だけは別扱い。** 前者は lily がビルド済みを同梱し、
`lilyAssets()` が静的アセットへ合わせる（利用側に Vue のツールチェインを要求しない）。
後者は lily の `dist/lib` に埋め込まれていて、Worker が自分で当てる。

設計の正本は [issue #5](https://github.com/kan/fushihara.net/issues/5)、CMS の使い方と
公開 API は [lily の README](https://github.com/kan/lily#readme)、**「なぜそう
なっているか」は [`DESIGN.md`](https://github.com/kan/lily/blob/main/DESIGN.md)**
（README がそのまま npm のパッケージページになるので分けてある。DESIGN は
パッケージに入らない）、利用側は `blog/README.md`、**守るべき外向きの契約は
`blog/CONTRACT.md`**、配線を動かす手順と踏んだ穴は `blog/SWITCHOVER.md`。

**`blog/` は独立したプロジェクト。** 自分の `package.json` / `tsconfig.json` を持ち、
本体の `tsc -b` にも入っていない。`shared/` を読むのは `blog/` だけで、
**lily は読まない**（npm で配るものが、載せる側のリポジトリのファイルを読めない）。

**テストの分かれ方**: CMS そのもの（ルーティング・フィード・管理 API・テーマの
差し替え可能性・portable な往復）は lily のリポジトリが利用側を 1 つも知らない状態で
見る。`blog/test/` が見るのは fushihara.net の配線だけ（Access の選ばれ方・cron・
自前テーマ・`shared/date.ts` との日付の一致）。E2E は `blog/e2e/` にあり、**lily を
入れ替えてもそのまま合否判定に使える** —— 切り出しも分離も、これが通ることで判定した。

**記事はリポジトリに無い。** 原本は D1 で、書くのは管理画面（`/blog/admin/`）。
だから「記事を書く」だけならコミットも push も発生しない。Astro のころ
`blog/content/posts/` にあった Markdown は `git show 1361402:blog/content/posts/…`
で読める。

- **mount は `src/site/meta.ts` の `MOUNT_PATH` 1 行。** ユニットテストも E2E も
  そこから引くので、mount を動かしても spec を書き換えずに済む
- **Access と Bluesky の vars は `mode === 'production'` のときだけ入る**
  （`blog/cloudflare.config.ts`）。dev と Vitest からは `ACCESS_TEAM` が空に見える
- テストは実 workerd + 実 D1 で動く。**D1 の制約は生 SQL で叩いて確かめる**
  （query layer 越しに見ても、制約が効いているかの検証にならない）
- **記事の出し入れは portable な zip（lily の `src/core/transfer/`）。** 形は
  `posts/<canonical>/index.md` + 添付で、Astro 版の frontmatter がそのまま読める。
  よそから記事を持ち込むときもこの経路を通す（`CONTRACT.md`）
- **Worker 名は `fushihara-blog`、D1 と R2 は `fushihara-net-lily` 系のまま。**
  名前を揃えるために記事と添付を引っ越す理由がないため
- **lily は TypeScript が 6 系で止まっている**（あちらのリポジトリの話）。
  管理画面のために `vue-tsc` を通すが、TS 7.0 はネイティブ（Go）実装で
  `typescript/lib/tsc` を公開しないので、それを require する vue-tsc（Volar）が
  起動できず `ERR_PACKAGE_PATH_NOT_EXPORTED` で落ちる。ignore はあちらの
  `.github/dependabot.yml` にある。**本体にも blog にも vue-tsc は無いので、この
  制約はこちらに効かない**（本体は 7 系で動いている）。**blog の `typescript` も
  `^6.0.3` だが、これは vue-tsc が blog にあったころの値が残っているだけ**で、
  このリポジトリの `.github/dependabot.yml` に TypeScript の ignore は無い
