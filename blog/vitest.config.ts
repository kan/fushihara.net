import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'vitest/config';
import { blogAssets, MERGED_PUBLIC } from './static-assets.ts';

// **ここで見るのは fushihara.net の配線だけ。** CMS そのもの (ルーティング・
// フィード・管理 API・テーマの差し替え可能性) は lily 側のテストが見ている。
// こちらが確かめるのは「本番の設定が意図どおりに組まれているか」―― Access の
// 選ばれ方、cron の配線、公開ページに出る自前テーマ、共有の日付関数との一致。
//
// **スキーマの正は lily。** migrations も lily のパッケージから読む。
const require = createRequire(import.meta.url);
const lily = dirname(require.resolve('@kanf/lily/package.json'));
const migrations = await readD1Migrations(join(lily, 'migrations'));

export default defineConfig({
  plugins: [
    // 静的アセットを dev やビルドと同じ形に合わせる。**vitest-plugin は Vite の
    // `publicDir` を読まない**ので、合わせた先を下の `miniflare.assets` で渡す
    // （渡さないと `ASSETS` が無く、favicon のテストが 500 で落ちる）。
    blogAssets(),
    cloudflareTest({
      // `mode` は `production` にならないので、Access と Bluesky の vars は入らない
      // （`cloudflare.config.ts`）。
      config: './cloudflare.config.ts',
      miniflare: {
        // 名前の正は lily（`TEST_MIGRATIONS_BINDING`）。ずれたら
        // `applyTestMigrations()` が理由付きで落ちる。
        bindings: { TEST_MIGRATIONS: migrations },
        assets: { directory: MERGED_PUBLIC, binding: 'ASSETS' },
      },
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/apply-migrations.ts'],
    // 実 workerd の上で実 D1 を叩くので、既定の 5 秒では足りない (lily 側と同じ)。
    testTimeout: 30_000,
  },
});
