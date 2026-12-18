import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import { createTestContext, readManifest, runReply, runResolveUrl, runThread, runThreadList } from '@romtenma/siki-site-plugin-sdk/testing'
import plugin, { boardPageUrl, datBody, DAT_LIMIT, pageBody, pageStart, parseDat, postTime, postUrl } from '../src/index'

// Pages are built here in the shape of dic.nicovideo.jp's pages (December 2026) rather
// than copied, so the tests hold no one's posts.

const { manifest } = readManifest(join(__dirname, '..'))
const domains = manifest?.domains ?? []
const O = 'https://dic.nicovideo.jp'
const KEY = '4709817'
const PATH = '/a/kbtit'
const thread = { type: 'thread', host: 'dic.nicovideo.jp', board: 'nico_dic', threadkey: KEY } as const
const board = { type: 'board', host: 'dic.nicovideo.jp', board: 'nico_dic' } as const

const datLine = (n: number, body = `post ${n}`) =>
  `ななしのよっしん<><>2026/04/18(土) 02:12:${String(n % 60).padStart(2, '0')} ID:id${n}<>${body}<>${n === 1 ? 'KBTITについて語るスレ' : ''}`
const dat = (count: number, body?: (n: number) => string) =>
  Array.from({ length: count }, (_, i) => datLine(i + 1, body?.(i + 1))).join('\n') + '\n'

const res = (n: number, inner = `post ${n}`) => `
<dl>
  <dt class="st-bbs_reshead" data-article_id="${KEY}" data-res_no="${n}" data-id_hash="id${n}" data-res_hidden="0" data-idhash_hidden="0">
    <a name="${n}" class="resnumhead"></a>
    <span class="st-bbs_resNo">${n}</span>
    <span class="st-bbs_name bbs_name" >ななしのよっしん</span>
    <span class="st-bbs_name bbs_name_hidden" style="display:none;">非表示</span>
    <div class="st-bbs_resInfo">
      <span class="bbs_resInfo_resTime" >2026/12/12(土) 01:05:58</span>
      ID: id${n}
    </div>
  </dt>
  <dd class="st-bbs_resbody" data-article_id="${KEY}" data-res_no="${n}" data-id_hash="id${n}">
    <div class="bbs_resbody_inner" >
      ${inner}
    </div>
  </dd>
  <dd id="bbs_res_reaction_${n}" class="res_reaction"><span class="res_reaction_good_count">0</span></dd>
</dl>`

const page = (nums: number[]) => `<!DOCTYPE html><html><head>
<title>KBTITとは (タクヤとは) [単語記事] - ニコニコ大百科</title>
<meta property="og:url" content="https://dic.nicovideo.jp/id/${KEY}" />
</head><body>${nums.map(n => res(n)).join('\n')}</body></html>`

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

test('the manifest declares the site, sign-in, replies and partial threads', () => {
  assert.ok(manifest, 'valid manifest')
  assert.deepEqual(manifest.domains, ['dic.nicovideo.jp'])
  assert.equal(manifest.login?.[0].url, 'https://account.nicovideo.jp/my/account')
  assert.deepEqual(manifest.post, { reply: true })
  assert.deepEqual(manifest.thread, { partial: true })
})

test('URLs resolve to the built-in keys, looking up an article name once', async () => {
  const ctx = createTestContext({ routes: { [`${O}${PATH}`]: { text: page([47901, 47902]), url: `${O}${PATH}` } } })
  assert.deepEqual((await runResolveUrl(plugin, `${O}/2ch/`, ctx, domains)).ref, board)
  assert.deepEqual((await runResolveUrl(plugin, `${O}/id/${KEY}#25`, ctx, domains)).ref, { ...thread, res: 25 })
  const byName = await runResolveUrl(plugin, `${O}${PATH}#7`, ctx, domains)
  assert.deepEqual(byName, { ref: { ...thread, res: 7 }, error: undefined })
  assert.deepEqual((await runResolveUrl(plugin, `${O}/b${PATH}/47881-`, ctx, domains)).ref, { ...thread, res: 47881 })
  assert.deepEqual((await runResolveUrl(plugin, `${O}/b${PATH}/47881-#47890`, ctx, domains)).ref, { ...thread, res: 47890 })
  assert.equal(ctx.requests.length, 1, 'the name is kept')
  assert.equal((await runResolveUrl(plugin, `${O}/p/b/${KEY}`, ctx, domains)).ref, null)
  assert.equal((await runResolveUrl(plugin, `${O}/m/n/mml/1-`, ctx, domains)).ref, null)
  assert.equal((await runResolveUrl(plugin, `${O}/a/missing`, ctx, domains)).ref, null)
  assert.equal(plugin.buildUrl({ ...thread, res: 25 }), `${O}/id/${KEY}#25`)
  assert.equal(plugin.buildUrl(board), `${O}/2ch/`)
})

test('the board lists articles from subject.txt without "について語るスレ"', async () => {
  const ctx = createTestContext({ routes: { [`${O}/2ch/subject.txt`]: `5730891.dat<>ウルトラマンテオについて語るスレ (792)\n${KEY}.dat<>KBTITについて語るスレ (47902)\nbroken line\n` } })
  const { rows } = await runThreadList(plugin, board, ctx)
  assert.deepEqual(rows, [
    { threadkey: '5730891', title: 'ウルトラマンテオ', resCount: 792 },
    { threadkey: KEY, title: 'KBTIT', resCount: 47902 },
  ])
  assert.equal(ctx.requests[0].init.encoding, 'cp932')
})

test('a thread within the dat is read whole from it', async () => {
  const ctx = createTestContext({ routes: { [`${O}/2ch/dat/${KEY}.dat`]: dat(3) } })
  const { page: result, text } = await runThread(plugin, thread, ctx)
  assert.equal(result.title, 'KBTIT')
  assert.equal(result.total, 3)
  assert.deepEqual(result.posts.map(p => p.num), [1, 2, 3])
  assert.deepEqual(result.posts[1], {
    num: 2, name: 'ななしのよっしん', body: 'post 2', dateText: '2026/04/18(土) 02:12:02',
    postedAt: Date.UTC(2026, 3, 17, 17, 12, 2), id: 'id2',
  })
  assert.match(text, /^1<>ななしのよっしん<><>2026\/04\/18\(土\) 02:12:01 ID:id1<>post 1<>KBTIT/)
  assert.deepEqual(ctx.requests.map(r => r.url), [`${O}/2ch/dat/${KEY}.dat`])
})

test('a long thread opens with the dat, the latest posts and the total', async () => {
  const ctx = createTestContext({
    routes: {
      [`${O}/2ch/dat/${KEY}.dat`]: dat(DAT_LIMIT),
      [`${O}/id/${KEY}`]: { text: page(range(47893, 47902)), url: `${O}${PATH}` },
    },
  })
  const { page: result } = await runThread(plugin, thread, ctx)
  assert.equal(result.total, 47902)
  assert.equal(result.posts.length, DAT_LIMIT + 10)
  assert.deepEqual(result.posts.slice(DAT_LIMIT - 1, DAT_LIMIT + 1).map(p => p.num), [1000, 47893])
  assert.deepEqual(ctx.storeData().paths, { [KEY]: { path: PATH, at: (ctx.storeData().paths as any)[KEY].at } })
})

test('scrolling reads the dat or the board page that holds the first missing post', async () => {
  const ctx = createTestContext({
    store: { paths: { [KEY]: { path: PATH, at: 1 } } },
    routes: {
      [`${O}/2ch/dat/${KEY}.dat`]: dat(DAT_LIMIT),
      [boardPageUrl(PATH, 991)]: page(range(991, 1020)),
      [boardPageUrl(PATH, 2011)]: page(range(2011, 2040)),
    },
  })
  const low = await runThread(plugin, thread, ctx, { knownCount: 47902, range: { from: 400, to: 420 } })
  assert.equal(low.page.posts.length, DAT_LIMIT)
  assert.equal(low.page.total, undefined, 'a full dat does not tell the total')
  const edge = await runThread(plugin, thread, ctx, { knownCount: 47902, range: { from: 1001, to: 1030 } })
  assert.deepEqual(edge.page.posts.map(p => p.num), range(991, 1020))
  const far = await runThread(plugin, thread, ctx, { knownCount: 47902, range: { from: 2025, to: 2060 } })
  assert.deepEqual(far.page.posts.map(p => [p.num, p.id]).slice(0, 1), [[2011, 'id2011']])
  assert.deepEqual(ctx.requests.map(r => r.url.replace(O, '')), [`/2ch/dat/${KEY}.dat`, `/b${PATH}/991-`, `/b${PATH}/2011-`])
  assert.equal(pageStart(1), 1)
  assert.equal(pageStart(30), 1)
  assert.equal(pageStart(31), 31)
  assert.equal(pageStart(1001), 991)
})

test('an update past the dat reads the latest posts and the page of the first new one', async () => {
  const ctx = createTestContext({
    store: { paths: { [KEY]: { path: PATH, at: 1 } } },
    routes: {
      [`${O}/id/${KEY}`]: { text: page(range(47893, 47902)), url: `${O}${PATH}` },
      [boardPageUrl(PATH, 47851)]: page(range(47851, 47880)),
    },
  })
  const { page: result } = await runThread(plugin, thread, ctx, { knownCount: 47860 })
  assert.equal(result.total, 47902)
  assert.deepEqual(result.posts.map(p => p.num), [...range(47851, 47880), ...range(47893, 47902)])
  assert.deepEqual(ctx.requests.map(r => r.url.replace(O, '')), [`/id/${KEY}`, `/b${PATH}/47851-`])

  // Nothing between the stored posts and the latest ones: the article page is enough.
  const near = createTestContext({ routes: { [`${O}/id/${KEY}`]: { text: page(range(47893, 47902)), url: `${O}${PATH}` } } })
  const quiet = await runThread(plugin, thread, near, { knownCount: 47895 })
  assert.deepEqual(quiet.page.posts.map(p => p.num), range(47893, 47902))
  assert.equal(near.requests.length, 1)
})

test('a renamed article is looked up again', async () => {
  const ctx = createTestContext({
    store: { paths: { [KEY]: { path: '/a/old', at: 1 } } },
    routes: {
      [`${O}/id/${KEY}`]: { text: page([47902]), url: `${O}${PATH}` },
      [boardPageUrl(PATH, 2011)]: page(range(2011, 2040)),
    },
  })
  const { page: result } = await runThread(plugin, thread, ctx, { knownCount: 47902, range: { from: 2011, to: 2020 } })
  assert.equal(result.posts.length, 30)
  assert.equal((ctx.storeData().paths as any)[KEY].path, PATH)
})

test('a missing article is not found', async () => {
  const ctx = createTestContext()
  await assert.rejects(runThread(plugin, thread, ctx), /not_found/)
})

test('bodies read the same from the dat and from a board page', () => {
  assert.equal(datBody('&gt;&gt;3<br />本文<br /><br />続き'), '&gt;&gt;3<br>本文<br><br>続き')
  assert.equal(datBody('　 <br /> お絵カキコ： https://dic.nicovideo.jp/oekaki/562024.png'), 'お絵カキコ： https://dic.nicovideo.jp/oekaki/562024.png')
  assert.equal(datBody('見て<br />&gt;&gt;sm18076609 （https://www.nicovideo.jp/watch/sm18076609）'), '見て<br>https://www.nicovideo.jp/watch/sm18076609')
  assert.equal(datBody('a < b'), 'a &lt; b')

  assert.equal(pageBody(`<a href="/b/a/kbtit/47851-#47879" rel="nofollow" target="_blank" class="dic">&gt;&gt;47879</a><br><a class="auto" href="/a/%E8%AA%B0">誰</a>かさん`), '&gt;&gt;47879<br>誰かさん')
  assert.equal(pageBody(`見て<br><a href="https://www.nicovideo.jp/watch/sm18076609?nicopedia_from=nicopedia_bbs_body_pc&amp;nicopedia_article_id=1" target="_blank">&gt;&gt;sm18076609<img src="/img/ext_nico.webp" class="link-icon" alt="exit_nicovideo"></a><br><iframe class="nicovideo" src="" data-src="https://ext.nicovideo.jp/thumb/sm18076609">sm18076609</iframe>`),
    '見て<br>https://www.nicovideo.jp/watch/sm18076609')
  assert.equal(pageBody(`<a href="https://example.com/a" rel="nofollow" target="_blank">https://<wbr></wbr>example.<wbr></wbr>com/a<img src="/img/ext.webp" class="link-icon" alt="exit"></a>`), 'https://example.com/a')
  assert.equal(pageBody(`
        <br>
        <div id="oekaki562024" class="st-bbs_contents-oekaki">
          <img src="https://dic.nicovideo.jp/oekaki/562024.png" alt="x" width="317" height="317" loading="lazy" />
        </div>
        <div class="st-bbs_contentsTitle">タイトル:x</div>
        <div class="st-bbsArea_buttons"><button type="button">ほめる</button></div>
        <input type="text" value="https://dic.nicovideo.jp/oekaki/562024.png" readonly="readonly"><br>`), 'お絵カキコ： https://dic.nicovideo.jp/oekaki/562024.png')
  assert.equal(pageBody(`じてんしゃ
        <!-- <img src="/img/pikokakiko.webp" width="81" height="11">  -->
        <div id="pikobbs24631" class="st-space_top-middle FlMMLPlayer">
          <img src="/img/pikoplayer.webp" alt="" loading="lazy">
        </div>
        <p class="st-bbs_contentsTitle">タイトル:サイクリング</p>
        <form action="/p/mml/765420" method="post" target="_blank"><input type="hidden" name="mml_id" value="24631"></form>`),
    'じてんしゃ<br>ピコカキコ： https://dic.nicovideo.jp/mml/24631')
  assert.equal(pageBody('削除しました'), '削除しました')
})

test('deleted posts keep the site\'s text, and dates are Japan time', () => {
  const { posts } = parseDat('削除しました<><>削除しました ID:9L5MIrzv+q<>削除しました<>X について語るスレ\n')
  assert.deepEqual(posts[0], { num: 1, name: '削除しました', body: '削除しました', dateText: '削除しました', id: '9L5MIrzv+q' })
  assert.equal(postTime('2026/12/12(土) 01:05:58'), Date.UTC(2026, 11, 11, 16, 5, 58))
  assert.equal(postTime('削除しました'), undefined)
})

const replyForm = `<html><head><title>掲示板に書き込む - ニコニコ大百科</title></head><body>
<form method="post" action="/p/b/${KEY}">
  <input type="hidden" name="magic" value="m-a&amp;gic">
  <input type="hidden" name="extra" value="1">
  <input type="text" name="FROM" value="">
  <textarea name="MESSAGE"></textarea>
  <input type="submit" value="書き込む">
</form></body></html>`

test('a reply posts the form back with its token', async () => {
  const ctx = createTestContext({
    domains,
    routes: {
      [postUrl(KEY)]: replyForm,
      [`POST ${postUrl(KEY)}`]: '<html><head><title>投稿ありがとうございます！ - ニコニコ大百科</title></head></html>',
    },
  })
  const result = await runReply(plugin, thread, ctx, { name: '名無し', message: '>>3\nこんにちは\n' })
  assert.deepEqual(result.result, { status: 'posted' })
  assert.equal(ctx.sends.length, 1)
  const { url, init } = ctx.sends[0]
  assert.equal(url, postUrl(KEY))
  const body = init.body as Record<string, string>
  assert.equal(body.magic, 'm-a&gic')
  assert.equal(body.extra, '1')
  assert.equal(body.FROM, '名無し')
  assert.equal(body.MESSAGE, '>>3\nこんにちは\n')
  assert.equal(body.bbs, 'nico_dic')
  assert.equal(body.key, KEY)
  assert.equal(body.submit, '書き込む')
})

test('a signed-out reply asks for the login, and the site\'s errors are shown', async () => {
  const out = createTestContext({ domains, routes: { [postUrl(KEY)]: { text: '<title>ログイン - ニコニコ</title>', url: `https://account.nicovideo.jp/login?site=nicodic&next_url=p%2Fb%2F${KEY}` } } })
  assert.equal((await runReply(plugin, thread, out, { message: 'x' })).result?.status, 'login')
  assert.equal(out.sends.length, 0)

  const redirect = createTestContext({ domains, routes: { [postUrl(KEY)]: { status: 303, text: '', headers: { location: 'https://account.nicovideo.jp/login?site=nicodic' } } } })
  assert.equal((await runReply(plugin, thread, redirect, { message: 'x' })).result?.status, 'login')

  const refused = createTestContext({
    domains,
    routes: {
      [postUrl(KEY)]: replyForm,
      [`POST ${postUrl(KEY)}`]: '<html><head><title>エラー</title></head><body><div class="st-box_contents">\n連続投稿はできません\n</div></body></html>',
    },
  })
  assert.deepEqual((await runReply(plugin, thread, refused, { message: 'x' })).result, { status: 'error', message: '連続投稿はできません' })

  const odd = createTestContext({ domains, routes: { [postUrl(KEY)]: replyForm, [`POST ${postUrl(KEY)}`]: '<html><head><title>何か</title></head></html>' } })
  assert.equal((await runReply(plugin, thread, odd, { message: 'x' })).result?.status, 'error')
  assert.ok(odd.logs.some(l => String(l.args[0]).includes('post answer')))
})
