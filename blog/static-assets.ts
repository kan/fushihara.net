/**
 * 配る静的アセットの合わせ方。`vite.config.ts`（dev とビルド）と `vitest.config.ts` が
 * 同じものを読む。引数を 2 か所に書くと、テストと dev で配る中身がずれる。
 *
 * **vite-plugin を import しないこと。** vitest の起動のたびに読まれる。
 */
import { lilyAssets } from '@kanf/lily/vite';

/**
 * 合わせた先（Vite の `publicDir`）。**vitest-plugin は `publicDir` を読まない**ので、
 * `vitest.config.ts` はこのパスを `miniflare.assets` に渡す。
 */
export const MERGED_PUBLIC = 'node_modules/.lily/public';

/**
 * 配る静的ファイルを合わせる Vite のプラグイン。**渡した順に重ね、同じ名前は後のものが勝つ。**
 *
 * - `../shared/public`: favicon 3 点。実体は本体サイトと共有
 * - `public`: ブログ専用。今は ogp.png（本体は「fushihara.net」、ブログは
 *   「ふしはらねっとのぶろぐ」）。共有に置くと 1 枚しか持てず、どちらのリンクを
 *   貼っても同じ絵が出る。**順序を入れ替えると本体の絵が黙って配られる**
 *
 * lily の管理画面は `lilyAssets()` が `admin/` に足す。
 */
export function blogAssets() {
  return lilyAssets({ public: ['../shared/public', 'public'], outDir: MERGED_PUBLIC });
}
