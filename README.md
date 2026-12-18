# ニコニコ大百科 サイトプラグイン（Siki）

Siki で [ニコニコ大百科](https://dic.nicovideo.jp/) の記事の掲示板を閲覧し、レスを書き込むためのサイトプラグインです。お絵カキコ・ピコカキコの投稿と、レスの評価（高評価・低評価）はできません。

> **注意**: サイトプラグインは Siki 本体と同じ権限で動作します。このプラグインが通信する先は dic.nicovideo.jp だけです。ファイル操作や子プロセスの起動はしません。

## 導入

Siki の「設定 › プラグイン › サイトプラグイン」の「登録一覧」から「ニコニコ大百科」を導入します。

以前の Siki に内蔵されていたニコニコ大百科の対応は、このプラグインに置き換わりました。内蔵の対応で保存したログは、そのまま開けます。

閲覧にログインは要りません。書き込むには、スレッドのログインのメニューからニコニコにログインします（Siki のブラウザで `https://account.nicovideo.jp/my/account` を開きます。ログインの状態は Cookie の `user_session` で確かめます）。

## 書き込むもの

書き込みは、利用者が Siki で書き込みの操作をしたときだけ行います。

| 操作 | 送る先 | 送る項目 |
| --- | --- | --- |
| レス | 記事の掲示板の書き込みのページ（`POST https://dic.nicovideo.jp/p/b/<記事の id>`） | 書き込みのページの隠し項目（トークン `magic` など）、名前（`FROM`）、本文（`MESSAGE`）、`bbs`（`nico_dic`）、`key`（記事の id）、`time`、`submit`（以前の内蔵の対応と同じ項目） |

- 送る前に書き込みのページ（`https://dic.nicovideo.jp/p/b/<記事の id>`）を読み、トークンを取ります。ログインしていないとサイトはログインのページへ移すので、Siki がログインを促します。
- サイトが返したエラー（連続投稿など）は、その文を Siki のエラーとして表示します。

## 対応する URL

| URL | 開くもの |
| --- | --- |
| `https://dic.nicovideo.jp/2ch/` | 記事の掲示板の一覧（最近書き込まれた記事。板 `nico_dic`） |
| `https://dic.nicovideo.jp/id/<id>` | 記事の掲示板（スレッド `<id>`） |
| `https://dic.nicovideo.jp/a/<記事名>`（動画 `/v/`、商品 `/i/`、生放送 `/l/`、コミュニティ `/c/`、ユーザー `/u/` も） | その記事の掲示板。記事のページを一度読んで id を調べます |
| `https://dic.nicovideo.jp/b/a/<記事名>/<n>-` | 記事の掲示板の n 番から |
| 上の URL の `#<n>` | 指定したレス |

板とスレッドのキーは、以前の内蔵の対応と同じです（板 `nico_dic`、スレッドは記事の id）。レスの番号はサイトと同じです。

## 動作

- 一覧はサイトの `subject.txt` を読みます。題名の「について語るスレ」は省きます。
- 1000 番までのレスは、記事の dat（`/2ch/dat/<id>.dat`）を一度に読みます。それより後のレスは、掲示板のページ（`/b/a/<記事名>/<n>-`、30 件ずつ。n は 1、31、61、…）を読みます。
- レスが 1000 件より多い記事は、表示しているところだけを読みます（Siki の部分取得。manifest の `siki.thread.partial`）。初めて開いたときは、dat と記事のページ（レスの総数と最新の 10 件ほど）を読みます。読んでいないレスは「読み込み中」と表示し、そこまでスクロールすると、そのレスのページを読みます。更新では、記事のページと、まだ読んでいない最初のレスのページを読みます。
- 記事名は記事の id ごとに覚えておきます（300 件まで）。記事の名前が変わってページが見つからないときは、記事のページを読み直して名前を調べ直します。
- 本文の動画（`>>sm9`）は動画の URL に、お絵カキコとピコカキコは「お絵カキコ： URL」「ピコカキコ： URL」にします（dat と同じ形）。Siki が URL をリンクにします。記事へのリンクは文字だけにします。
- 削除されたレスは、サイトの表示のとおり「削除しました」と表示します。
- 時刻は日本時間として読みます。

## 開発

Node.js 20 以降が必要です。

| コマンド | 内容 |
| --- | --- |
| `npm test` | `test/` の試験を実行します。サイトと同じ形のページを試験の中で作り、ネットワークには接続しません。 |
| `npm run typecheck` | TypeScript の型を検査します。 |
| `npm run build` | `dist/index.js` を作ります。 |
| `npm run validate` | ビルドしたうえで、package.json と `dist/index.js` を Siki と同じ規則で検査します。 |
| `npm run pack` | 配布用の `release/dic-nicovideo-<version>.siki-site.zip` を作り、SHA-256 を表示します。 |

`v1.0.0` のようなタグを push すると、GitHub Actions（`release.yml`）が zip を作って Release に添付します。新しい版は、登録一覧（[sikiapp/siki-site-plugins](https://github.com/sikiapp/siki-site-plugins)）の `index.json` の `versions` に追加します。書き込みの宣言（`siki.post`）を変えたときは、登録一覧の `post` も合わせます。

SDK は npm の [`@romtenma/siki-site-plugin-sdk`](https://www.npmjs.com/package/@romtenma/siki-site-plugin-sdk) を使います。プラグインが SDK から使うのは型だけで、`dist/index.js` には `src/index.ts` のコードだけが入ります。ログインのページ（`account.nicovideo.jp`）を検査で通すには、`siki.login` を同じ登録可能なドメインまで許す版の SDK が要ります。

## ライセンス

MIT
