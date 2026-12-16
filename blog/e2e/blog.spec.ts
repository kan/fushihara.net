import { readFile } from 'node:fs/promises';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { OWNER_URL, SOCIAL_URLS } from '../../shared/profile.ts';
import { STORAGE_KEY } from '../../shared/theme.ts';
import { SITE } from '../src/site/meta.ts';
import { ID, MOUNT, ORIGIN, url } from './helpers.ts';

/**
 * このファイルは「lily のテスト」ではなく**ブログの契約のテスト**。
 *
 * Astro 版の同名ファイル (`git show 1361402:blog/e2e/blog.spec.ts`) をそのまま引き継いで
 * いる。生成器を差し替えても入出力の契約は変わらない、というのが `CONTRACT.md` の
 * 趣旨で、今回がその出番。
 * だからここには lily 固有の API (D1 のスキーマ、query layer、Hono) を持ち込まない。
 * HTTP と DOM から見えるものだけで合否を出す。
 *
 * 対象は実記事ではなく `e2e/fixtures/` の固定物。実記事に依存させると、記事を
 * 1 本書くたびにテストが落ちる。
 */

const SITE_NAME: string = SITE.name;
const SITE_URL: string = SITE.url;

/** `<title>` の組み立て。`src/site/layout.ts` と同じ規則を 1 行だけ持つ。 */
const pageTitle = (page: string) => `${page} | ${SITE_NAME}`;

/**
 * 正規表現に文字列を埋め込むときのエスケープ。素のままだと URL の `.` が任意の
 * 1 文字に一致し、アサーションが緩くなる（CodeQL の `js/regex/missing-regexp-anchor`）。
 * `RegExp.escape` は lib が `ES2022` のこの tsconfig では型が無いので自前で持つ。
 */
const re = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * ブラウザがデコードした実寸。**EXIF の回転を反映した値**が返る (読み込みが
 * 終わるまでは 0)。属性の検証はこれと突き合わせる。
 */
async function naturalSize(img: Locator): Promise<{ width: number; height: number }> {
  return await img.evaluate((el: HTMLImageElement) => ({
    width: el.naturalWidth,
    height: el.naturalHeight,
  }));
}

const POST = url.post('rendering-sample');
const POST_TITLE = '描画サンプル';

const ICONS = [
  { selector: 'link[rel="icon"][sizes="32x32"]', href: url.asset('favicon.ico') },
  { selector: 'link[rel="icon"][type="image/svg+xml"]', href: url.asset('favicon.svg') },
  { selector: 'link[rel="apple-touch-icon"]', href: url.asset('apple-touch-icon.png') },
];

/**
 * RSS から 1 記事分の本文 (`content:encoded`) を取り出し、検査したいものだけ返す。
 *
 * XML も HTML も本物のパーサに通す。手で `<item>` を切って実体参照を戻すと、
 * CDATA や数値実体を吐く生成器に替わった日に**黙って通る側へ倒れる**。
 */
async function feedHtml(page: Page, request: APIRequestContext, title: string) {
  const xml = await (await request.get(url.asset('rss.xml'))).text();

  const feed = await page.evaluate(
    ([source, wanted]) => {
      const item = [...new DOMParser().parseFromString(source, 'text/xml').querySelectorAll('item')]
        .find((el) => el.querySelector('title')?.textContent === wanted);
      const content = item?.getElementsByTagName('content:encoded')[0]?.textContent;
      if (content == null) return null;

      const doc = new DOMParser().parseFromString(content, 'text/html');
      const attrs = ['src', 'href', 'srcset'];
      return {
        text: doc.body.textContent ?? '',
        // 属性は要素から取る。生の文字列を走査すると、コードブロックに書いた
        // HTML (text ノード) まで拾ってしまう。
        urls: [...doc.querySelectorAll('[src],[href],[srcset]')]
          .flatMap((el) => attrs.map((a) => el.getAttribute(a)))
          .filter((v): v is string => !!v),
        styles: [...doc.querySelectorAll('[style]')].map((el) => el.getAttribute('style') ?? ''),
        code: [...doc.querySelectorAll('code')].map((el) => el.textContent ?? ''),
      };
    },
    [xml, title] as const,
  );

  expect(feed, `RSS に「${title}」の本文が無い`).not.toBeNull();
  return feed!;
}

async function themeState(page: Page) {
  return page.evaluate(() => ({
    attr: document.documentElement.dataset.theme ?? null,
    bg: getComputedStyle(document.body).backgroundColor,
  }));
}

/** 追わずに 1 回だけ投げる。308 の飛び先そのものを見たいときに使う。 */
async function noRedirect(request: APIRequestContext, path: string) {
  return await request.get(path, { maxRedirects: 0 });
}

test.describe('URL 設計', () => {
  test('一覧が記事へリンクする', async ({ page }) => {
    await page.goto(url.index());
    const link = page.getByRole('link', { name: POST_TITLE });
    await expect(link).toHaveAttribute('href', POST);
  });

  test('記事は <mount>/<path>/ で開ける', async ({ page }) => {
    await page.goto(POST);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(POST_TITLE);
  });

  test('末尾スラッシュ無しは付きへ寄せられる', async ({ request }) => {
    const res = await noRedirect(request, POST.replace(/\/$/, ''));
    expect(res.status()).toBe(308);
    expect(new URL(res.headers()['location'] as string, ORIGIN).pathname).toBe(POST);
  });

  // ここから下は lily で足した取り決め。identity と URL を分けたので、
  // 「記事は常に public_id で引ける」「旧 URL は生き続ける」が成立している。
  test('public_id でも引けて、canonical へ寄せられる', async ({ request }) => {
    const res = await noRedirect(request, url.post(ID.renderingSample));
    expect(res.status()).toBe(308);
    expect(new URL(res.headers()['location'] as string, ORIGIN).pathname).toBe(POST);
  });

  test('旧 URL は alias として残り、canonical へ寄せられる', async ({ request }) => {
    const res = await noRedirect(request, url.post('old-home'));
    expect(res.status()).toBe(308);
    expect(new URL(res.headers()['location'] as string, ORIGIN).pathname).toBe(
      url.post('aliased'),
    );
  });

  test('存在しないパスは 404 ページを返す', async ({ page }) => {
    const res = await page.goto(url.post('no-such-post'));
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('404');
  });

  test('404 ページはインデックスさせない', async ({ request }) => {
    const res = await request.get(url.post('no-such-post'));
    expect(res.status()).toBe(404);
    expect(await res.text()).toContain('noindex');
  });
});

test.describe('ナビゲーション', () => {
  // パンくずが「どこにいるか」と「戻り道」の両方を担っている。ここが壊れると
  // 記事から検索で来た人がポートフォリオにも一覧にも辿り着けない。
  test('記事からポートフォリオと一覧に戻れる', async ({ page }) => {
    await page.goto(POST);
    await expect(page.getByRole('link', { name: 'fushihara.net' })).toHaveAttribute('href', '/');
    await expect(page.getByRole('link', { name: 'blog', exact: true })).toHaveAttribute(
      'href',
      url.index(),
    );
  });

  test('見出しは一覧ではパンくず、記事では記事名', async ({ page }) => {
    await page.goto(url.index());
    await expect(page.getByRole('heading', { level: 1 })).toContainText('blog');

    await page.goto(POST);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(POST_TITLE);
  });

  // **一覧と記事の両方で見る。** 外枠は共通の `layout()` だが、そこに分岐が
  // 入った日に片方だけ消えても気付けるようにする。
  test('footer に著作権表示と lily へのリンクが出る', async ({ page }) => {
    for (const path of [url.index(), POST]) {
      await page.goto(path);
      const footer = page.locator('.site-footer');
      await expect(footer, path).toContainText('©');
      const lily = footer.getByRole('link', { name: 'lily' });
      await expect(lily, path).toHaveAttribute(
        'href',
        'https://www.npmjs.com/package/@kanf/lily',
      );
      await expect(lily, path).toHaveAttribute('target', '_blank');
    }
  });
});

test.describe('リンクカード', () => {
  test('ブロックとして出て、サムネが配信 URL に解決される', async ({ page }) => {
    await page.goto(url.post('link-card'));

    const card = page.locator('article a.link-card[href="https://example.com/x"]');
    await expect(card).toHaveAttribute('href', 'https://example.com/x');
    await expect(card.locator('.link-card-title')).toHaveText('相手の題');
    await expect(card.locator('.link-card-site')).toHaveText('example.com');

    // 本文には `./…` で入っている。ここが解決されないと絵が出ない。
    const thumb = card.locator('img.link-card-thumb');
    await expect(thumb).toHaveJSProperty('naturalWidth', 96);
    expect(new URL(await thumb.evaluate((el) => (el as HTMLImageElement).src)).pathname).toContain(
      `${MOUNT}/media/`,
    );

    // **段落に飲まれていない。** 飲まれると本文の途中のインライン要素になる。
    await expect(page.locator('article p > a.link-card')).toHaveCount(0);
  });

  test('GitHub のカードは統計の行が付き、サムネが正方形で出る', async ({ page }) => {
    await page.goto(url.post('link-card'));

    const card = page.locator('article a.link-card-github');
    await expect(card.locator('.link-card-title')).toHaveText('kan/wema');
    await expect(card.locator('.link-card-meta')).toHaveText('★ 12 · Fork 1 · TypeScript');

    // **アバターを横長の枠に入れない。** 汎用のカードは 1200/630 なので、
    // ここが効いていないと顔の上下が切れる。
    const box = await card.locator('img.link-card-thumb').boundingBox();
    expect(box!.width).toBeCloseTo(box!.height, 0);
  });
});

test.describe('並び順と日付', () => {
  // **Astro 版の「同日なら slug 昇順」から変えた仕様。** 同時刻のときは
  // public_id 昇順で、内部 id ではないので export / import で振り直されても並びが変わらない。
  test('新しい順。同時刻のときは public_id の昇順', async ({ page }) => {
    await page.goto(url.index());
    const paths = await page
      .locator('.post-list h2 a')
      .evaluateAll((els) => els.map((el) => new URL((el as HTMLAnchorElement).href).pathname));

    expect(paths).toEqual([
      url.post('rendering-sample'), // 8/23
      url.post('aliased'), // 8/21
      url.post('order-time-z'), // 8/20 21:00 — 名前は a より後ろだが時刻で勝つ
      url.post('order-time-a'), // 8/20 08:00
      // 8/19 の 2 本。**名前の順は a → b だが public_id は b の方が小さい。**
      url.post('order-tie-b'),
      url.post('order-tie-a'),
      url.post('link-card'), // 8/18
    ]);
  });

  test('早朝 JST の記事が前日にならない', async ({ page }) => {
    await page.goto(url.post('order-time-a'));
    // frontmatter は 2026-08-20T08:00:00+09:00。UTC で切り出すと 8/19 になってしまう
    const time = page.locator('article time').first();
    await expect(time).toHaveAttribute('datetime', '2026-08-20');
    await expect(time).toHaveText('2026/08/20');
  });
});

test.describe('記事の描画', () => {
  test('見出し・コード・画像・引用が出る', async ({ page }) => {
    await page.goto(POST);
    await expect(page.getByRole('heading', { level: 2, name: '見出し 2' })).toBeVisible();

    // コードブロックがハイライトされている。span があるだけでは Shiki の色付けが
    // 効いているか分からない (色が当たらなくても span は出る) ので、地の文と違う色に
    // なっていることまで見る。
    const keyword = page.locator('pre code span', { hasText: 'export' }).first();
    await expect(keyword).toBeVisible();
    const [codeColor, bodyColor] = await Promise.all([
      keyword.evaluate((el) => getComputedStyle(el).color),
      page.locator('body').evaluate((el) => getComputedStyle(el).color),
    ]);
    expect(codeColor).not.toBe(bodyColor);

    const img = page.getByAltText('サンプル画像');
    await expect(img).toBeVisible();
    // **描画されたことと読み込めたことは別。** width / height を出すようになって
    // からは img が読み込み前から箱を持つので、toBeVisible() が通った時点では
    // まだデコードが終わっていない (属性を足した日にここが 0 で落ちた)。
    // 壊れた img は naturalWidth が 0 のままになる。
    await expect.poll(() => naturalSize(img)).not.toEqual({ width: 0, height: 0 });

    await expect(page.locator('blockquote')).toContainText('引用も使える');
  });

  /**
   * **`width` / `height` が無いと、画像が届くまで高さが 0 で本文が飛ぶ。**
   *
   * 属性は添付を受け取った時点でヘッダから読んだ値なので、ブラウザがデコードした
   * 実寸と突き合わせる。フィクスチャの寸法を書き写すと、読み違えていても通る。
   * 2 枚目は EXIF の回転情報を持つ写真で、**格納値をそのまま書いていると
   * 縦横が入れ替わって落ちる**。
   */
  test('画像の寸法が実寸と一致し、遅延読み込みになる', async ({ page }) => {
    await page.goto(POST);

    for (const alt of ['サンプル画像', '回転情報つきの写真']) {
      const img = page.getByAltText(alt);
      await expect.poll(() => naturalSize(img)).not.toEqual({ width: 0, height: 0 });
      const natural = await naturalSize(img);

      await expect(img, alt).toHaveAttribute('width', String(natural.width));
      await expect(img, alt).toHaveAttribute('height', String(natural.height));
      await expect(img, alt).toHaveAttribute('loading', 'lazy');
      await expect(img, alt).toHaveAttribute('decoding', 'async');
    }
  });

  // 本文には `./sample.png` としか書いていない。配信時に解決されるので、
  // ページから見える URL は media のもの。
  test('本文の相対参照が配信 URL に解決される', async ({ page }) => {
    await page.goto(POST);
    const src = await page.getByAltText('サンプル画像').getAttribute('src');
    expect(src).toMatch(new RegExp(`^${MOUNT}/media/[^/]+/sample\\.png$`));
    expect(src).not.toContain('lily-media://');
  });
});

test.describe('コードハイライト', () => {
  // Shiki は色を書かず --shiki-light / --shiki-dark だけを出し、light-dark() が
  // どちらを使うか決める。テーマで色が変わらなければその配線が切れている。
  test('どちらのテーマでも地の文と違う色になる', async ({ page }) => {
    const colors = () =>
      page.evaluate(() => ({
        keyword: getComputedStyle(
          [...document.querySelectorAll('pre code span')].find((el) => el.textContent === 'export')!,
        ).color,
        body: getComputedStyle(document.body).color,
      }));

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(POST);

    // 片側だけ配線が切れると、そのテーマでだけ地の文の色を継いでしまう。
    // 「テーマ間で色が変わること」を見るだけでは、地の文の色も変わるので気付けない。
    const dark = await colors();
    expect(dark.keyword).not.toBe(dark.body);

    await page.locator('.theme-toggle').click();
    await expect.poll(async () => (await colors()).body, { timeout: 5_000 }).not.toBe(dark.body);

    const light = await colors();
    expect(light.keyword).not.toBe(light.body);
    expect(light.keyword).not.toBe(dark.keyword);
  });
});

// lily で足した口。Astro 版には無かった。
test.describe('タグ', () => {
  test('記事のタグからタグページへ行ける', async ({ page }) => {
    await page.goto(POST);
    await page.locator('.post-meta').getByRole('link', { name: 'sample' }).click();
    await expect(page).toHaveURL(url.tag('sample'));
  });

  test('そのタグの記事だけを並べる', async ({ page }) => {
    // sample が付いているのは描画サンプルだけ。fixture は全部 fixture タグを持つ。
    await page.goto(url.tag('sample'));
    await expect(page.locator('.post-list h2 a')).toHaveText([POST_TITLE]);

    await page.goto(url.tag('fixture'));
    await expect(page.locator('.post-list h2 a').first()).toHaveText(POST_TITLE);
    expect(await page.locator('.post-list h2 a').count()).toBeGreaterThan(1);
  });

  test('下書きはタグページにも出ない', async ({ page }) => {
    await page.goto(url.tag('fixture'));
    await expect(page.getByRole('link', { name: '下書きの例' })).toHaveCount(0);
  });
});

test.describe('配信物', () => {
  // 画面には出ないので目視では気付けない。名前の置き場所が 1 箇所に保たれて
  // いるかを見る (値そのものは好みなので、ずれていないことだけを検査する)。
  test('title と RSS の名前が揃っている', async ({ page, request }) => {
    await page.goto(url.index());
    await expect(page).toHaveTitle(SITE_NAME);

    await page.goto(POST);
    await expect(page).toHaveTitle(pageTitle(POST_TITLE));

    const xml = await (await request.get(url.asset('rss.xml'))).text();
    expect(xml).toContain(`<title>${SITE_NAME}</title>`);
  });

  test('og:image が実体を指していて、ブログ専用の絵が配られている', async ({ page, request }) => {
    // 画面に出ないので、配線が切れても消えても気付けない。
    await page.goto(url.index());
    const href = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(href).toBe(`${SITE_URL}${url.asset('ogp.png')}`);

    const res = await request.get(new URL(href!).pathname);
    expect(res.status()).toBe(200);

    // **ブログ専用の 1 枚**（「ふしはらねっとのぶろぐ」）であること。lilyAssets() は
    // 共有の shared/public を先に置いてから blog/public を被せている (static-assets.ts) ので、
    // 順序が入れ替わると本体の絵（「fushihara.net」）が黙って配られる。
    const served = new Uint8Array(await res.body());
    const own = new Uint8Array(await readFile(new URL('../public/ogp.png', import.meta.url)));
    const shared = new Uint8Array(
      await readFile(new URL('../../shared/public/ogp.png', import.meta.url)),
    );
    expect([...served]).toEqual([...own]);
    expect(own.byteLength).not.toBe(shared.byteLength);
  });

  test('RSS が絶対 URL の記事リンクを持つ', async ({ request }) => {
    const res = await request.get(url.asset('rss.xml'));
    expect(res.status()).toBe(200);
    const xml = await res.text();
    expect(xml).toContain(`<link>${SITE_URL}${POST}</link>`);
    expect(xml).toContain(`<title>${POST_TITLE}</title>`);
  });

  // CONTRACT.md の「RSS は全文を配る」。要約だけ配ると購読者がリーダーの中で
  // 記事を読めない。ページと同じ HTML を載せるので、ページ側では正しくても
  // リーダーの中では壊れる点を重点的に見る。
  test('RSS が本文を全文で配る', async ({ page, request }) => {
    const feed = await feedHtml(page, request, POST_TITLE);

    // description は要約のまま。本文は冒頭から末尾まで content:encoded 側に入る。
    expect(feed.text).toContain('見出し 2');
    expect(feed.text).toContain('displayDate');
    expect(feed.text).toContain('引用も使える');
  });

  test('RSS の本文に相対 URL が残らない', async ({ page, request }) => {
    // リーダーは記事の URL を起点に解決してくれないので、画像・記事内リンク・
    // 脚注のアンカーが相対のままだと全部壊れる。
    const feed = await feedHtml(page, request, POST_TITLE);

    expect(feed.urls.length, 'フィクスチャに画像とリンクがある').toBeGreaterThan(0);
    expect(feed.urls.filter((u) => !URL.canParse(u))).toEqual([]);

    // 画像が実際に取得できるところまで見る。ファイル名は生成器の都合なので固定しない。
    const image = feed.urls.find((u) => /\.(webp|png|jpe?g|svg|gif)$/i.test(u));
    expect(image, '本文の画像が絶対 URL で入っている').toBeDefined();

    // 絶対 URL は本番のホストを指すので、パスだけ取り出してテストサーバーに投げる
    // (そのまま request.get すると本番を叩いてしまう)。
    const target = new URL(image!);
    expect(target.origin, '絶対化の起点が配信するサイト').toBe(SITE_URL);
    expect((await request.get(target.pathname)).status()).toBe(200);
  });

  test('RSS の本文が CSS 変数に頼らない', async ({ page, request }) => {
    // リーダーはこのブログのスタイルシートを読まないので、カスタムプロパティに
    // 入れた色はどこにも解決されない。色は要素に直接書けていること。
    const feed = await feedHtml(page, request, POST_TITLE);

    expect(feed.styles.filter((s) => /(^|;)\s*--/.test(s) || s.includes('var('))).toEqual([]);
    expect(feed.styles.some((s) => /(^|;)\s*color:/.test(s)), 'コードに色が付く').toBe(true);
  });

  // 後処理が書き換えてよいのはタグの中の属性だけ。本文に書いた HTML まで書き換えると
  // 記事とリーダーで中身が食い違う。
  test('RSS が本文中の HTML を書き換えない', async ({ page, request }) => {
    const feed = await feedHtml(page, request, POST_TITLE);

    // インラインコードと、言語指定なしのコードブロック
    expect(feed.code).toContain('<img src="./dog.png">');
    expect(feed.code).toContain('<img src="./cat.png">');
  });

  test('RSS でもカードの絵が絶対 URL になる', async ({ page, request }) => {
    // カードは生 HTML なので、`./…` の解決も絶対化も**開始タグの書き換え**に
    // 乗っている。ここが外れると、リーダーの中でだけ絵が出なくなる。
    const feed = await feedHtml(page, request, 'リンクカードのある記事');

    const image = feed.urls.find((u) => u.includes('card-example-com'));
    expect(image, 'カードのサムネがフィードに入っている').toBeDefined();
    expect(new URL(image!).origin).toBe(SITE_URL);
    expect((await request.get(new URL(image!).pathname)).status()).toBe(200);
  });

  test('sitemap がある', async ({ request }) => {
    const res = await request.get(url.asset('sitemap-index.xml'));
    expect(res.status()).toBe(200);
  });

  /**
   * 本体サイトの Blog 付箋が読む口。**RSS を正規表現で解析するのをやめるための
   * 出力**なので、公開記事だけが新しい順に、canonical の絶対 URL で並ぶこと。
   */
  test('posts.json が公開記事を新しい順に返す', async ({ request }) => {
    const res = await request.get(url.asset('posts.json'));
    expect(res.status()).toBe(200);

    const { posts } = (await res.json()) as {
      posts: { id: string; title: string; url: string; published_at: string }[];
    };
    expect(posts.length).toBeGreaterThan(0);
    expect(posts[0]?.title).toBe(POST_TITLE);
    expect(posts[0]?.url).toBe(`${SITE_URL}${POST}`);
    expect(posts.map((post) => post.title)).not.toContain('下書きの例');

    // 新しい順。日付は UTC ISO8601 で、文字列のまま比べられる。
    const dates = posts.map((post) => post.published_at);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  // favicon の実体はリポジトリ直下の shared/public にあり、ビルドで dist に入る。
  // 本体サイトと 1 つのファイルを共有するための配線なので、設定を触ると link タグを
  // 残したまま実体だけが消える。
  test('favicon の link が 3 つとも実体を指している', async ({ page, request }) => {
    await page.goto(url.index());

    const bodies = new Map<string, Buffer>();
    await Promise.all(
      ICONS.map(async ({ href }) => {
        const res = await request.get(href);
        expect(res.status(), href).toBe(200);
        bodies.set(href, await res.body());
      }),
    );

    for (const { selector, href } of ICONS) {
      await expect(page.locator(selector)).toHaveAttribute('href', href);
      expect(bodies.get(href)?.byteLength, href).toBeGreaterThan(0);
    }

    // favicon.svg は XML なので、コメントにハイフン 2 個を書くだけで壊れる (実際に
    // 踏んだ)。壊れたファイルも 200 で配信されるので、パースが通ることまで見る。
    const root = await page.evaluate((src) => {
      const doc = new DOMParser().parseFromString(src, 'image/svg+xml');
      return doc.querySelector('parsererror') ? 'parsererror' : doc.documentElement.tagName;
    }, bodies.get(url.asset('favicon.svg'))!.toString());
    expect(root).toBe('svg');
  });

  test('一覧が RSS を autodiscovery で指す', async ({ page }) => {
    await page.goto(url.index());
    await expect(page.locator('link[type="application/rss+xml"]')).toHaveAttribute(
      'href',
      url.asset('rss.xml'),
    );
  });
});

/**
 * CONTRACT.md の「AI エージェント向け」。画面には何も出ないので、HTTP のヘッダーと
 * 本文だけで見る。
 */
test.describe('AI エージェント向け', () => {
  const MARKDOWN = { Accept: 'text/markdown' };
  const BROWSER = { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };

  test('記事は Accept: text/markdown に同じ URL で原本の Markdown を返す', async ({ request }) => {
    const res = await request.get(POST, { headers: MARKDOWN });
    const body = await res.text();

    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('text/markdown; charset=utf-8');
    expect(res.headers()['vary']).toContain('Accept');
    // エッジは Vary: Accept を見ないので、Markdown を共有キャッシュに載せない
    expect(res.headers()['cache-control']).toContain('private');
    expect(res.headers()['link']).toContain('rel="alternate"; type="text/html"');
    expect(body).toContain(`# ${POST_TITLE}`);
    // 原本の Markdown で、HTML への変換ではない
    expect(body).toContain('**E2E のフィクスチャ**');
    // 添付の相対参照は絶対 URL になる（エージェントは相対 URL を解決できないことがある）
    // リンク先を `(<URL>)` で包むかどうかは生成器の自由なので、URL だけを見る
    expect(body).not.toContain('./sample.png');
    expect(body).toMatch(new RegExp(`\\(<?${re(SITE_URL + MOUNT)}/media/[^)>]+/sample\\.png>?\\)`));
  });

  test('一覧は記事へのリンクの一覧を返す', async ({ request }) => {
    const res = await request.get(url.index(), { headers: MARKDOWN });
    const body = await res.text();

    expect(res.headers()['content-type']).toBe('text/markdown; charset=utf-8');
    // リンク先を `(<URL>)` で包むかどうかは生成器の自由なので、どちらも通す
    expect(body).toMatch(new RegExp(`\\[${re(POST_TITLE)}\\]\\(<?${re(SITE_URL + POST)}>?\\)`));
    expect(body).not.toContain('下書きの例');
  });

  test('ブラウザには HTML を返し、Markdown 版とサイトマップとフィードを Link で指す', async ({
    request,
  }) => {
    const res = await request.get(POST, { headers: BROWSER });
    const link = res.headers()['link'] ?? '';

    expect(res.headers()['content-type']).toContain('text/html');
    expect(res.headers()['vary']).toContain('Accept');
    expect(link).toContain('rel="alternate"; type="text/markdown"');
    expect(link).toContain('rel="sitemap"');
    expect(link).toContain('rel="alternate"; type="application/rss+xml"');
  });

  test('404 は Markdown でも 404 のまま', async ({ request }) => {
    const res = await request.get(url.post('no-such-post'), { headers: MARKDOWN });

    expect(res.status()).toBe(404);
    expect(res.headers()['content-type']).toBe('text/markdown; charset=utf-8');
  });

  test('search.json が公開記事だけを検索する', async ({ request }) => {
    const search = async (q: string) => {
      const res = await request.get(`${url.asset('search.json')}?q=${encodeURIComponent(q)}`);
      expect(res.status(), q).toBe(200);
      return ((await res.json()) as { posts: { title: string; url: string }[] }).posts;
    };

    const hits = await search(POST_TITLE);
    expect(hits.map((post) => post.title)).toContain(POST_TITLE);
    expect(hits.find((post) => post.title === POST_TITLE)?.url).toBe(`${SITE_URL}${POST}`);
    // 下書きの本文にしか無い語。下書きは索引に入らない
    expect(await search('プレビュー URL でだけ見える')).toEqual([]);
  });

  test('一覧と記事の Link が API Catalog を指し、カタログが検索と MCP を載せる', async ({
    request,
  }) => {
    const catalog = `${SITE_URL}${url.asset('.well-known/api-catalog')}`;
    for (const path of [url.index(), POST]) {
      expect((await request.get(path, { headers: BROWSER })).headers()['link'], path).toContain(
        `<${catalog}>; rel="api-catalog"`,
      );
    }

    const res = await request.get(url.asset('.well-known/api-catalog'));
    expect(res.headers()['content-type']).toContain('application/linkset+json');
    const { linkset } = (await res.json()) as { linkset: { anchor: string }[] };
    expect(linkset.map((entry) => entry.anchor)).toEqual(
      expect.arrayContaining([
        `${SITE_URL}${url.asset('search.json')}`,
        `${SITE_URL}${url.asset('mcp')}`,
      ]),
    );
    // RFC 9727 の 2 節。HEAD にも Link: rel="api-catalog" が要る
    const head = await request.head(url.asset('.well-known/api-catalog'));
    expect(head.headers()['link']).toContain('rel="api-catalog"');
  });

  test('MCP サーバーが読み取りの道具を 3 つ返し、Server Card が公開 URL を指す', async ({
    request,
  }) => {
    const res = await request.post(url.asset('mcp'), {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    });
    expect(res.status()).toBe(200);
    // 応答は JSON でも SSE（`data: {…}`）でもよい
    const text = await res.text();
    const json = text.trimStart().startsWith('{')
      ? text
      : text.split('\n').find((line) => line.startsWith('data: '))!.slice('data: '.length);
    const { result } = JSON.parse(json) as { result: { tools: { name: string }[] } };
    expect(result.tools.map((tool) => tool.name).sort()).toEqual([
      'get_post',
      'list_tags',
      'search_posts',
    ]);

    const card = (await (await request.get(url.asset('mcp/server-card'))).json()) as {
      remotes: { url: string }[];
    };
    expect(card.remotes[0]?.url).toBe(`${SITE_URL}${url.asset('mcp')}`);

    // AI Catalog は Server Card を指す。ARD はエントリの displayName を必須にしていて、
    // 無いと isitagentready の ard の検査が「有効なエントリが無い」と落とす（#59）
    const catalog = (await (await request.get(url.asset('.well-known/ai-catalog.json'))).json()) as {
      host?: { displayName?: string };
      entries: { displayName?: string; type: string; url?: string }[];
    };
    expect(catalog.host?.displayName).toBe(SITE_NAME);
    expect(catalog.entries[0]).toMatchObject({
      displayName: SITE_NAME,
      type: 'application/mcp-server-card+json',
      url: `${SITE_URL}${url.asset('mcp/server-card')}`,
    });
  });

  /**
   * WebMCP はテーマが置く（`src/site/layout.ts`）。置き忘れても画面は変わらないので、
   * `document.modelContext` を差し込んで登録された道具を数える。
   */
  test('記事と一覧で WebMCP の道具が登録され、404 では登録されない', async ({ page }) => {
    await page.addInitScript(() => {
      const tools: { name: string; execute: (input: unknown) => Promise<unknown> }[] = [];
      Object.assign(window, { __tools: tools });
      Object.defineProperty(document, 'modelContext', {
        value: { registerTool: (tool: (typeof tools)[number]) => void tools.push(tool) },
      });
    });
    const names = () =>
      page.evaluate(() =>
        (window as unknown as { __tools: { name: string }[] }).__tools.map((t) => t.name).sort(),
      );

    for (const path of [url.index(), POST]) {
      await page.goto(path);
      expect(await names(), path).toEqual(['get_post', 'search_posts']);
    }

    // 登録した道具が、そのページから実際に検索できる
    const found = await page.evaluate(async (q) => {
      const { __tools } = window as unknown as {
        __tools: { name: string; execute: (input: unknown) => Promise<unknown> }[];
      };
      return JSON.stringify(await __tools.find((t) => t.name === 'search_posts')!.execute({ query: q }));
    }, POST_TITLE);
    expect(found).toContain(POST_TITLE);

    await page.goto(url.post('no-such-post'));
    expect(await names()).toEqual([]);
  });

  test('記事と一覧の JSON-LD に、本体と同じ著者が載る', async ({ page }) => {
    const read = async () => {
      const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
      expect(scripts).toHaveLength(1);
      return JSON.parse(scripts[0]!) as {
        '@type': string;
        author?: { url?: string; sameAs?: string[] };
      };
    };

    await page.goto(POST);
    const post = await read();
    expect(post['@type']).toBe('BlogPosting');
    // 本体の rel="me" と JSON-LD と同じ一覧（shared/profile.ts）
    expect(post.author?.url).toBe(OWNER_URL);
    expect(post.author?.sameAs).toEqual(SOCIAL_URLS);

    await page.goto(url.index());
    expect((await read())['@type']).toBe('Blog');
  });
});

test.describe('下書き', () => {
  test('一覧に出ない', async ({ page }) => {
    await page.goto(url.index());
    await expect(page.getByRole('link', { name: '下書きの例' })).toHaveCount(0);
  });

  test('ページが出ない', async ({ page }) => {
    const res = await page.goto(url.post('draft-example'));
    expect(res?.status()).toBe(404);
  });

  test('RSS に載らない', async ({ request }) => {
    const xml = await (await request.get(url.asset('rss.xml'))).text();
    expect(xml).not.toContain('下書きの例');
  });

  test('sitemap に載らない', async ({ request }) => {
    const xml = await (await request.get(url.asset('sitemap-0.xml'))).text();
    expect(xml).not.toContain('draft-example');
  });
});

/**
 * プレビュー URL。**状態を変えるので 1 プロジェクトだけで走らせる**
 * (desktop と mobile は同じサーバーを共有していて、片方の失効がもう片方に効く)。
 */
test.describe('下書きのプレビュー', () => {
  // 条件付き skip はフィクスチャしか受け取らないので、testInfo が要るものは
  // beforeEach で判定する。
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      'トークンを発行・失効させるので、同じサーバーに 2 プロジェクトからは掛けない',
    );
  });

  /** 発行するたびに前のトークンは無効になる。生のトークンが返るのはこの 1 回だけ。 */
  async function issue(request: APIRequestContext): Promise<string> {
    const res = await request.post(`${MOUNT}/api/posts/${ID.draft}/preview`, {
      headers: { Origin: ORIGIN },
    });
    expect(res.status(), await res.text()).toBe(200);
    return ((await res.json()) as { path: string }).path;
  }

  test('発行した URL でだけ下書きが見える', async ({ page, request }) => {
    const path = await issue(request);
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('下書きの例');
  });

  test('プレビューは保存させず、検索にも載せない', async ({ page, request }) => {
    const path = await issue(request);
    const res = await request.get(path);

    expect(res.headers()['cache-control']).toContain('no-store');
    expect(res.headers()['x-robots-tag']).toContain('noindex');
    // ヘッダを落とす経路 (保存された HTML を共有される等) でも伝わるよう本文にも出す
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('失効させると開けなくなる', async ({ request }) => {
    const path = await issue(request);
    expect((await request.get(path)).status()).toBe(200);

    const revoked = await request.delete(`${MOUNT}/api/posts/${ID.draft}/preview`, {
      headers: { Origin: ORIGIN },
    });
    expect(revoked.status()).toBe(200);
    expect((await request.get(path)).status()).toBe(404);
  });
});

test.describe('テーマ', () => {
  test('既定はダーク', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(url.index());
    expect((await themeState(page)).attr).toBe('dark');
  });

  test('切り替えると背景色まで変わる', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(url.index());
    const before = await themeState(page);

    await page.locator('.theme-toggle').click();

    expect((await themeState(page)).attr).toBe('light');
    // 背景色には transition が乗っている。クリック直後に読むとまだ遷移前の値が返る。
    await expect
      .poll(async () => (await themeState(page)).bg, { timeout: 5_000 })
      .not.toBe(before.bg);
  });

  test('ラベルが押した先を伝える', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(url.index());
    const button = page.locator('.theme-toggle');

    // 静的 HTML の中立な文言は、読み込み後に方向つきへ差し替わる
    await expect(button).toHaveAttribute('aria-label', 'ライトテーマに切り替え');
    await button.click();
    await expect(button).toHaveAttribute('aria-label', 'ダークテーマに切り替え');
  });

  test('選択は本体サイトと同じキーに保存される', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(url.index());
    await page.locator('.theme-toggle').click();

    // キーがずれると / と /blog/ を行き来したときにテーマが引き継がれない
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBe('light');
  });

  test('保存した選択は再読み込みでも残り、JS を待たずに反映される', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript((k) => localStorage.setItem(k, 'light'), STORAGE_KEY);

    // head のインラインスクリプトの仕事なので、モジュールが動く前に確定していること
    await page.goto(url.index(), { waitUntil: 'commit' });
    await page.waitForFunction(() => document.body !== null);
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  });
});
