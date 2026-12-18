// Siki site plugin for ニコニコ大百科 (dic.nicovideo.jp).
//
//   https://dic.nicovideo.jp/2ch/                       → board nico_dic (articles by latest post)
//   https://dic.nicovideo.jp/id/<id>[#n]                → thread <id> (an article's board)
//   https://dic.nicovideo.jp/a/<name>[#n]               → thread of that article (also /b/a/…/<n>-, /t/a/…)
//
// Board and thread keys are the built-in interpreter's (board nico_dic, the article id),
// so logs it stored still open. Posts are numbered as on the site, from 1.
//
// The first 1000 posts come from the article's dat (/2ch/dat/<id>.dat), all in one read.
// Later posts come from the board pages (/b/a/<name>/<n>-), 30 posts each, starting at
// 30k+1. Long boards are read in parts (siki.thread.partial): the article page gives the
// total and the latest posts, and Siki asks for the rest as the reader scrolls.
//
// Writing needs a niconico login, as on the site: the form at /p/b/<id> is read for its
// token (magic) and posted back to the same address, as the built-in interpreter did.

import type {
  BoardInfo, BoardRef, FetchResult, Post, PostContext, PostDraft, PostResult, SiteContext, SitePlugin,
  SiteRef, ThreadFetchOptions, ThreadPage, ThreadRef, ThreadRow,
} from '@romtenma/siki-site-plugin-sdk'

export const HOST = 'dic.nicovideo.jp'
const ORIGIN = `https://${HOST}`
/** The built-in interpreter's board key; every article's board is a thread of it. */
export const BOARD = 'nico_dic'
/** Posts the dat holds. */
export const DAT_LIMIT = 1000
/** Posts on a board page. */
export const PAGE_SIZE = 30
const NONAME = 'ななしのよっしん'
/** The built-in's readonly_num: article boards do not fill up. */
const THREAD_LIMIT = 1000000
/** Article paths kept in the store. */
const PATHS_KEPT = 300

const KEY_RE = /^\d{1,12}$/
/** An article's path: its kind (a word, v video, i product, l live, c community, u user) and name. */
const ARTICLE_RE = /^\/(?:[bt]\/)?([avilcu])\/([^/?#]+)/

const threadOk = (ref: ThreadRef) => ref.host === HOST && ref.board === BOARD && KEY_RE.test(ref.threadkey)

/** The first post of the board page holding post num. */
export const pageStart = (num: number) => Math.floor((Math.max(1, num) - 1) / PAGE_SIZE) * PAGE_SIZE + 1

export const datUrl = (key: string) => `${ORIGIN}/2ch/dat/${key}.dat`
export const articleUrl = (key: string) => `${ORIGIN}/id/${key}`
export const boardPageUrl = (path: string, start: number) => `${ORIGIN}/b${path}/${start}-`
export const postUrl = (key: string) => `${ORIGIN}/p/b/${key}`

const decodeEntities = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')

/** Plain text of an HTML fragment, on one line. */
export const plainText = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** "X" from the dat's and subject.txt's "Xについて語るスレ". */
const articleTitle = (title: string) => title.replace(/について語るスレ\s*$/, '').trim()

/**
 * Lines of HTML text as Siki's body: tags dropped (the text keeps its entities), lines
 * trimmed, blank lines at either end dropped, and a stray < or > escaped.
 */
function joinLines(lines: string[]): string {
  const kept = lines.map(line => line.replace(/<[^>]*>/g, '').replace(/[\t\r\n ]+/g, ' ').trim()
    .replace(/</g, '&lt;').replace(/>/g, '&gt;'))
  while (kept.length && !kept[0]) kept.shift()
  while (kept.length && !kept[kept.length - 1]) kept.pop()
  return kept.join('<br>')
}

/**
 * A dat body as Siki's HTML. A video the poster linked (">>sm9 （https://www.nicovideo.jp/watch/sm9）")
 * becomes its URL, as the built-in interpreter showed it.
 */
export function datBody(body: string): string {
  return joinLines(body.split(/<br\s*\/?>/i))
    .replace(/&gt;&gt;[a-z]{2}\d+ （(https?:\/\/[^\s<（）]+)）/g, '$1')
}

/** A board page's post body (the inside of bbs_resbody_inner) as the dat writes it. */
export function pageBody(html: string): string {
  const text = html
    // The page's layout; line breaks are <br>.
    .replace(/\s*[\r\n]+\s*/g, ' ')
    // A drawing (お絵カキコ) and a tune (ピコカキコ) end the post with their buttons.
    .replace(/<div id="oekaki\d+"[\s\S]*?<img\b[^>]*\ssrc="(https:\/\/dic\.nicovideo\.jp\/oekaki\/[^"]+)"[\s\S]*$/, 'お絵カキコ： $1')
    .replace(/<div id="pikobbs(\d+)"[\s\S]*$/, `<br>ピコカキコ： ${ORIGIN}/mml/$1`)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<a\b[^>]*\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
      const label = inner.replace(/<[^>]*>/g, '').trim()
      // A video the poster linked: its page, without the site's tracking query.
      if (/^&gt;&gt;[a-z]{2}\d+$/.test(label) && /^https?:\/\//.test(href)) return decodeEntities(href).replace(/\?nicopedia_[^#]*/, '')
      // Article links, anchors (>>n) and other links show their text; an outside link's text is its URL.
      return label
    })
  return joinLines(text.split(/<br\s*\/?>/i))
}

/** "2011/08/29(月) 09:59:33" in Japan time. */
export function postTime(text: string): number | undefined {
  const m = text.match(/^(\d{4})\/(\d{2})\/(\d{2})\([^)]*\)\s+(\d{2}):(\d{2}):(\d{2})/)
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +m[6]) : undefined
}

/** A post from its parts as the site shows them; deleted posts keep the site's text. */
function makePost(num: number, name: string, mail: string, date: string, id: string | undefined, body: string): Post {
  const post: Post = { num, name: name || NONAME, body }
  if (mail) post.mail = mail
  if (date) post.dateText = date
  const postedAt = postTime(date)
  if (postedAt !== undefined) post.postedAt = postedAt
  if (id) post.id = id
  return post
}

export type DatData = { title?: string, posts: Post[] }

/** The dat: name<>mail<>date ID:id<>body<>title (on the first line). */
export function parseDat(text: string): DatData {
  const data: DatData = { posts: [] }
  const lines = text.split('\n')
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  lines.forEach((line, i) => {
    const f = line.split('<>')
    if (f.length < 4) return
    if (i === 0 && f[4]) data.title = articleTitle(decodeEntities(f[4]))
    const m = f[2].match(/^(.*?)\s*ID:\s*(\S+)\s*$/)
    data.posts.push(makePost(i + 1, f[0], f[1], (m ? m[1] : f[2]).trim(), m?.[2], datBody(f[3])))
  })
  return data
}

export type BoardPageData = { posts: Post[], last: number }

/** Posts on a board page or an article page (its latest posts), and the highest number. */
export function parseBoardPage(html: string): BoardPageData {
  const data: BoardPageData = { posts: [], last: 0 }
  const seen = new Set<number>()
  for (const chunk of html.split(/(?=<dt class="st-bbs_reshead")/).slice(1)) {
    const num = Number(chunk.match(/^<dt class="st-bbs_reshead"[^>]*\sdata-res_no="(\d+)"/)?.[1] ?? NaN)
    if (!Number.isInteger(num) || num < 1 || seen.has(num)) continue
    seen.add(num)
    const id = chunk.match(/^<dt\b[^>]*\sdata-id_hash="([^"]*)"/)?.[1]
    const name = escapeHtml(plainText(chunk.match(/<span class="st-bbs_name bbs_name"\s*>([\s\S]*?)<\/span>/)?.[1] ?? ''))
    const date = plainText(chunk.match(/<span class="bbs_resInfo_resTime"\s*>([\s\S]*?)<\/span>/)?.[1] ?? '')
    const open = chunk.search(/<div class="bbs_resbody_inner"/)
    let inner = ''
    if (open >= 0) {
      const start = chunk.indexOf('>', open) + 1
      const end = chunk.indexOf('</dd>', start)
      inner = chunk.slice(start, end < 0 ? undefined : end).replace(/<\/div>\s*$/, '')
    }
    data.posts.push(makePost(num, name, '', date, id ? decodeEntities(id) : undefined, pageBody(inner)))
    data.last = Math.max(data.last, num)
  }
  data.posts.sort((a, b) => a.num - b.num)
  return data
}

type StoredPaths = Record<string, { path: string, at: number }>

/** The article path (/a/<name>) of a thread, from the store. */
async function storedPath(ctx: SiteContext, key: string): Promise<string | undefined> {
  return (await ctx.store.get<StoredPaths>('paths'))?.[key]?.path
}

async function savePath(ctx: SiteContext, key: string, path: string) {
  const paths = (await ctx.store.get<StoredPaths>('paths')) ?? {}
  if (paths[key]?.path === path) return
  paths[key] = { path, at: Date.now() }
  const keys = Object.keys(paths).sort((a, b) => paths[b].at - paths[a].at)
  for (const old of keys.slice(PATHS_KEPT)) delete paths[old]
  await ctx.store.set('paths', paths)
}

/** An article page's path, as /a/<name> (the name as the site encodes it). */
const articlePath = (url: string) => {
  try {
    const u = new URL(url)
    if (u.hostname !== HOST) return
    const m = u.pathname.match(ARTICLE_RE)
    return m ? `/${m[1]}/${m[2]}` : undefined
  } catch {
    return undefined
  }
}

const fail = (ctx: SiteContext, res: FetchResult) => res.status === 404 || res.status === 410
  ? ctx.errors.notFound()
  : new Error(`HTTP ${res.status}`)

export type ArticleData = BoardPageData & { path?: string }

/** The article page (/id/<id> moves to /a/<name>): its path and latest posts. */
async function readArticle(ctx: SiteContext, key: string): Promise<ArticleData> {
  const res = await ctx.fetch(articleUrl(key))
  if (res.status !== 200) throw fail(ctx, res)
  const path = articlePath(res.url)
  if (path) await savePath(ctx, key, path)
  return { ...parseBoardPage(res.text), path }
}

async function readDat(ctx: SiteContext, key: string): Promise<DatData> {
  const res = await ctx.fetch(datUrl(key), { encoding: 'cp932' })
  if (res.status !== 200) throw fail(ctx, res)
  return parseDat(res.text)
}

/** The board page starting at `start`. A stored path that no longer works is looked up again. */
async function readBoardPage(ctx: SiteContext, key: string, start: number): Promise<BoardPageData> {
  let path = await storedPath(ctx, key)
  const fromStore = !!path
  if (!path) path = (await readArticle(ctx, key)).path
  if (!path) throw new Error(`no article page for ${key}`)
  let res = await ctx.fetch(boardPageUrl(path, start))
  if (res.status === 404 && fromStore) {
    // The article was renamed.
    const fresh = (await readArticle(ctx, key)).path
    if (fresh && fresh !== path) res = await ctx.fetch(boardPageUrl(fresh, start))
  }
  if (res.status !== 200) throw fail(ctx, res)
  return parseBoardPage(res.text)
}

/** Posts in number order, the first of each number kept. */
function merge(...lists: Post[][]): Post[] {
  const byNum = new Map<number, Post>()
  for (const list of lists) for (const p of list) if (!byNum.has(p.num)) byNum.set(p.num, p)
  return [...byNum.values()].sort((a, b) => a.num - b.num)
}

const plugin: SitePlugin = {
  async resolveUrl(url: URL, ctx: SiteContext): Promise<SiteRef | null> {
    if (url.hostname !== HOST) return null
    if (/^\/2ch\/?$/.test(url.pathname)) return { type: 'board', host: HOST, board: BOARD }
    // A board page (/b/a/<name>/<n>-) opens at its first post unless the URL names one.
    const res = url.hash.match(/^#(\d{1,7})$/)?.[1] ?? url.pathname.match(/^\/b\/[avilcu]\/[^/]+\/(\d{1,7})-\/?$/)?.[1]
    const thread = (key: string): ThreadRef => ({ type: 'thread', host: HOST, board: BOARD, threadkey: key, ...(res ? { res: Number(res) } : {}) })
    const id = url.pathname.match(/^\/id\/(\d{1,12})\/?$/)?.[1]
    if (id) return thread(id)
    const m = url.pathname.match(ARTICLE_RE)
    if (!m) return null
    const path = `/${m[1]}/${m[2]}`
    const paths = (await ctx.store.get<StoredPaths>('paths')) ?? {}
    const known = Object.keys(paths).find(k => paths[k].path === path)
    if (known) return thread(known)
    // The article page names its id.
    const page = await ctx.fetch(`${ORIGIN}${path}`)
    if (page.status !== 200) return null
    const key = page.text.match(/<meta property="og:url" content="https:\/\/dic\.nicovideo\.jp\/id\/(\d{1,12})"/)?.[1]
    if (!key) return null
    await savePath(ctx, key, articlePath(page.url) ?? path)
    return thread(key)
  },

  buildUrl(ref: SiteRef): string {
    if (ref.type === 'board') return `${ORIGIN}/2ch/`
    // The built-in interpreter's forms, so stored and synced URLs keep their shape.
    return `${articleUrl(ref.threadkey)}${ref.res ? `#${ref.res}` : ''}`
  },

  async getBoardInfo(): Promise<BoardInfo> {
    return { title: 'ニコニコ大百科', noname: NONAME, threadLimit: THREAD_LIMIT }
  },

  async getThreadList(ref: BoardRef, ctx: SiteContext): Promise<ThreadRow[]> {
    if (ref.host !== HOST || ref.board !== BOARD) throw ctx.errors.notFound(`no board ${ref.board}`)
    const res = await ctx.fetch(`${ORIGIN}/2ch/subject.txt`, { encoding: 'cp932' })
    if (res.status !== 200) throw fail(ctx, res)
    return parseSubject(res.text)
  },

  async getThread(ref: ThreadRef, opts: ThreadFetchOptions, ctx: SiteContext): Promise<ThreadPage> {
    if (!threadOk(ref)) throw ctx.errors.notFound()
    const key = ref.threadkey
    const withTitle = (title: string | undefined, page: ThreadPage): ThreadPage => title ? { title, ...page } : page

    // The reader scrolled to posts not loaded (siki.thread.partial).
    if (opts.range) {
      if (opts.range.from <= DAT_LIMIT) {
        const dat = await readDat(ctx, key)
        return withTitle(dat.title, { posts: dat.posts, ...(dat.posts.length < DAT_LIMIT ? { total: dat.posts.length } : {}) })
      }
      const page = await readBoardPage(ctx, key, pageStart(opts.range.from))
      return { posts: page.posts }
    }

    // Opening, an update or a retry. The dat while the thread is within it; past it, the
    // article page for the total and the latest posts, and the page of the first new post.
    // Pages between show as not loaded until the reader scrolls to them.
    const known = opts.retry ? 0 : opts.knownCount
    let dat: DatData | undefined
    if (known < DAT_LIMIT) {
      dat = await readDat(ctx, key)
      if (dat.posts.length < DAT_LIMIT) {
        if (!dat.posts.length && known === 0) throw ctx.errors.notFound('no posts')
        return withTitle(dat.title, { posts: dat.posts, total: dat.posts.length })
      }
    }
    const article = await readArticle(ctx, key)
    const total = Math.max(article.last, dat?.posts.length ?? 0)
    const lists = [dat?.posts ?? [], article.posts]
    const next = known + 1
    if (known >= DAT_LIMIT && next <= total && next < (article.posts[0]?.num ?? Infinity)) {
      try {
        lists.push((await readBoardPage(ctx, key, pageStart(next))).posts)
      } catch (e) {
        // The latest posts are read; the rest loads as the reader scrolls.
        ctx.log.warn(`page ${pageStart(next)} of ${key}: ${e instanceof Error ? e.message : e}`)
      }
    }
    return withTitle(dat?.title, { posts: merge(...lists), total })
  },

  post: {
    async reply(ref: ThreadRef, draft: PostDraft, ctx: PostContext): Promise<PostResult> {
      if (!threadOk(ref)) return { status: 'error', message: 'スレッドの URL が正しくありません' }
      const url = postUrl(ref.threadkey)
      const page = await ctx.fetch(url)
      if (signInPage(page)) return { status: 'login', message: 'ニコニコにログインしてください' }
      const form = parseForm(page.text, ref.threadkey)
      if (!form?.fields.magic) return { status: 'error', message: siteMessage(page.text) ?? 'この記事の掲示板の書き込み欄が見つかりませんでした' }
      // The fields the built-in interpreter sent, and the form's own hidden ones.
      const fields: Record<string, string> = {
        submit: '書き込む',
        time: String(Math.floor(Date.now() / 1000) - 60),
        bbs: BOARD,
        key: ref.threadkey,
        ...form.fields,
        FROM: draft.name,
        MESSAGE: draft.message,
      }
      const res = await ctx.send(url, { method: 'POST', headers: { referer: url, origin: ORIGIN }, body: fields })
      const answer = readAnswer(res)
      if (answer.status === 'posted') return { status: 'posted' }
      if (answer.status === 'error' && answer.unknown) {
        ctx.log.info(`post answer: HTTP ${res.status} at ${res.url}: ${plainText(res.text.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').slice(0, 100)}`)
      }
      return answer.status === 'login' ? { status: 'login', message: 'ニコニコにログインしてください' } : { status: 'error', message: answer.message }
    },
  },
}

export default plugin

/** "<id>.dat<>Xについて語るスレ (N)" lines. */
export function parseSubject(text: string): ThreadRow[] {
  const rows: ThreadRow[] = []
  for (const line of text.split('\n')) {
    const m = line.match(/^(\d{1,12})\.dat<>(.+?)\s*\((\d+)\)\s*$/)
    if (!m) continue
    const title = articleTitle(decodeEntities(m[2]))
    if (title) rows.push({ threadkey: m[1], title, resCount: Number(m[3]) })
  }
  return rows
}

/** The sign-in page the site sends a signed-out writer to. */
function signInPage(res: FetchResult): boolean {
  let host = ''
  try { host = new URL(res.url).hostname } catch {}
  if (res.status >= 300 && res.status < 400 && /^https:\/\/account\.nicovideo\.jp\//.test(res.headers.location ?? '')) return true
  return host === 'account.nicovideo.jp' || /<title>[^<]*ログイン - ニコニコ/.test(res.text)
}

/** The message in the site's notice box. */
const siteMessage = (html: string) => {
  const m = html.match(/<div class="st-box_contents">\s*([\s\S]*?)\s*<\/div>/)?.[1]
  return m ? plainText(m) || undefined : undefined
}

export type SiteForm = { fields: Record<string, string> }

/** The hidden fields of the reply form, which posts back to /p/b/<id>. */
export function parseForm(html: string, key: string): SiteForm | undefined {
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)) {
    const action = m[1].match(/\saction="([^"]*)"/)?.[1]
    if (!/\smethod="post"/i.test(m[1]) || !action || !new RegExp(`^(?:https://dic\\.nicovideo\\.jp)?/p/b/${key}/?$`).test(decodeEntities(action))) continue
    return { fields: hiddenFields(m[2]) }
  }
  // The token alone, wherever the page puts it.
  const magic = html.match(/name="magic" value="([^"]+)"/)?.[1]
  return magic ? { fields: { magic: decodeEntities(magic) } } : undefined
}

function hiddenFields(html: string): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const input of html.matchAll(/<input\b([^>]*)>/g)) {
    const attr = (name: string) => input[1].match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
    if (attr('type') !== 'hidden') continue
    const name = attr('name')
    if (name) fields[name] = decodeEntities(attr('value') ?? '')
  }
  return fields
}

export type Answer = { status: 'posted' } | { status: 'login' } | { status: 'error', message: string, unknown?: boolean }

/** What the site's answer to a post means, read as the built-in interpreter did. */
export function readAnswer(res: FetchResult): Answer {
  if (signInPage(res)) return { status: 'login' }
  if (res.status >= 400) return { status: 'error', message: `書き込めませんでした（HTTP ${res.status}）` }
  if (/<title>\s*投稿ありがとうございます！/.test(res.text) || !res.text.trim()) return { status: 'posted' }
  const message = siteMessage(res.text)
  if (message) return { status: 'error', message }
  return { status: 'error', message: '書き込めたか確かめられませんでした。掲示板を読み直してください', unknown: true }
}
