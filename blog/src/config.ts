/**
 * fushihara.net の設定。**`core/` はここを知らない。**
 */
import { cloudflareAccess, createLily, localhostOnly } from '@kanf/lily';
import type { BlueskyCredentials } from '@kanf/lily';
import { ASSET, ASSETS, MOUNT_PATH, SITE } from './site/meta.ts';
import { theme } from './site/theme.ts';

export const lily = createLily({
  site: SITE,
  // route (cloudflare.config.ts) と必ずセットで見ること。
  mountPath: MOUNT_PATH,
  theme,
  // favicon 3 点と ogp.png。**配信と記事パスの予約の両方**がこの一覧から出る。
  assets: ASSETS,
  // 告知カードのサムネに使うアセット。**公開 URL は fetch できない**ので
  // （同一ゾーンへのサブリクエストは origin へ向かって 522 になる。本体側で
  // 踏んでいる）、core が `ASSETS` バインディングから名前で読む。
  ogImageAsset: ASSET.ogp,
  // 画像は配信時に WebP / AVIF へ変換する。**無効にしても URL は変わらず、
  // 原本がそのまま出る**（Images の設定・quota・障害に記事を巻き込まない）。
  media: { images: true },
  // 管理画面と管理 API は Cloudflare Access の手前で止まる。ここでの検証は
  // 二重の守りで、Access を経由しない経路で開かないようにするためのもの。
  // チーム名と AUD は cloudflare.config.ts の vars（deployment 固有の値）。
  //
  // lily の標準構成の既定は `passwordAuth`（secret のパスワード 1 つ）だが、
  // ここは Access のまま。Zero Trust の設定が既にあり、**Worker の手前で止まる**
  // 方が強いため。切り替えると管理画面にログアウトのボタンが出る。
  //
  // 設定が無いときは localhostOnly に落ちる。**これは本番を開けない**:
  // host が localhost 以外なら必ず拒否するので、設定を入れ忘れたまま公開しても
  // 管理画面には入れない（fail closed のまま）。Access を手元で再現できないので、
  // これが無いと管理画面をローカルで一度も開けない。
  auth: (env: Env) => selectAuth(env),
  // Bluesky の告知。**未設定でも動く**（管理画面のボタンが「未設定」を返す）。
  bluesky: (env: Env) => blueskyCredentials(env),
});

/**
 * Bluesky の資格情報。**両方揃っているときだけ**告知できる。
 *
 * ハンドルは秘密ではないので `cloudflare.config.ts` の vars、App Password は
 * Worker の secret（`npx cf workers secrets update`）。**アカウントのパスワードを
 * 入れない**（App Password は Bluesky の設定画面からいつでも失効させられる）。
 *
 * ローカルと CI ではハンドルが入らない（vars は本番でだけ入る。
 * `cloudflare.config.ts`）ので、必ず null になる
 * （手元の操作が本物のタイムラインへ流れない）。
 */
export function blueskyCredentials(env: {
  BLUESKY_IDENTIFIER?: string;
  BLUESKY_APP_PASSWORD?: string;
}): BlueskyCredentials | null {
  if (!env.BLUESKY_IDENTIFIER || !env.BLUESKY_APP_PASSWORD) return null;
  return { identifier: env.BLUESKY_IDENTIFIER, appPassword: env.BLUESKY_APP_PASSWORD };
}

type AccessEnv = { ACCESS_TEAM?: string; ACCESS_AUD?: string };

/**
 * どちらのアダプタを使うか。**両方揃っているときだけ** Access。
 *
 * 片方だけ設定した状態で「Access が効いているつもり」になるのが一番危ないので、
 * 判定は 1 箇所に置き、テストから直接読めるようにしてある。
 */
export function authMode(env: AccessEnv): 'access' | 'localhost' {
  return accessSettings(env) ? 'access' : 'localhost';
}

/**
 * Access の設定。**両方揃っているときだけ**返す（`authMode()` の判定の本体）。
 * vars は本番でだけ入る（`cloudflare.config.ts`）ので、型の上でも省略できる。
 */
function accessSettings(env: AccessEnv): { team: string; aud: string } | null {
  return env.ACCESS_TEAM && env.ACCESS_AUD ? { team: env.ACCESS_TEAM, aud: env.ACCESS_AUD } : null;
}

/** isolate ごとに 1 度だけ出す。リクエストごとに出しても読めないため。 */
let announced = false;

function selectAuth(env: Env) {
  const access = accessSettings(env);
  if (!announced) {
    announced = true;
    console.info(
      access
        ? 'lily auth: Cloudflare Access'
        : 'lily auth: localhostOnly（ACCESS_TEAM / ACCESS_AUD が未設定。本番では管理画面が開かない）',
    );
  }
  return access ? cloudflareAccess(access) : localhostOnly();
}
