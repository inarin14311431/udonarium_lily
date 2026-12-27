# 環境構成と公開手順（Cloudflare・SkyWay・各リポジトリ）

作成：2026-12-24。ユドナリウムリリィ（`udonarium_lily`）の、動かす場所・つながり・公開の手順を、1 か所にまとめたものです。
**秘密の値（合言葉・キー・トークン）は、ここに書きません。** どこに登録してあるかだけを書きます。
編集する AI 向けの約束は `AGENTS.md`、素材配信の詳細は `worker/models/README.md` です。

---

## 1. 全体図

```
利用者のブラウザ ──(HTML/JS)──▶ Cloudflare Pages「udonarium-lily」
   │                              https://udonarium-lily-gl5.pages.dev   （本体、/lab/ は試験ページ）
   │
   ├─(部屋の作成・参加の認証)──▶ Cloudflare Workers「udonarium-backend」
   │                              https://udonarium-backend.inarin1431.workers.dev
   │                              └ SkyWay（P2P 通信）の認証トークンを発行
   │
   ├─(素材の一覧・取得・投稿)──▶ Cloudflare Workers「udonarium-models」
   │                              https://udonarium-models.inarin1431.workers.dev
   │                              └ R2 バケット「udonarium-models」（非公開）
   │
   └─(ほかの参加者と直接)──────▶ SkyWay（P2P）。部屋のデータは各ブラウザが持つ
```

| 部品 | 置き場所 | 役目 |
|---|---|---|
| 本体（Angular 22） | Cloudflare Pages プロジェクト `udonarium-lily` | 画面。`/lab/` に、2D の顔の試験ページ |
| API バックエンド | Cloudflare Workers `udonarium-backend` | SkyWay の認証、ロビー（既存の部屋の探索） |
| 素材配信 | Cloudflare Workers `udonarium-models` ＋ R2 `udonarium-models` | VRM・置物・エフェクト・アクション（VRMA）の配信と、投稿の受け付け |
| 通信 | SkyWay（skyway2023） | 参加者どうしの P2P。サーバーは部屋のデータを持たない |

## 2. リポジトリ

| 名前 | 場所 | 中身 |
|---|---|---|
| `udonarium_lily` | `C:\Users\inari\GitHub\udonarium_lily` | 本体、`worker/models/`（素材配信の Worker）、`tools/puppet-lab/`（試験ページ・PSD マニュアル）。原本 `entyu/udonarium_lily`、作業用 `inarin14311431/udonarium_lily`、ブランチ `master` |
| `udonarium-backend` | `C:\Users\inari\GitHub\udonarium-backend` | API バックエンドの原本（`TK11235/udonarium-backend`、ブランチ `main`）。`packages/backend/cloudflare-workers` が、Cloudflare Workers 版 |

- バックエンドの**公開用の設定** `packages/backend/cloudflare-workers/wrangler.production.toml` は、**このパソコンだけで使い、コミットしない**（Git に未追跡のまま）。中身：`name = "udonarium-backend"`、`ACCESS_CONTROL_ALLOW_ORIGIN` に本体の公開 URL、`SKYWAY_UDONARIUM_LOBBY_SIZE = 4`。SkyWay のアプリ ID とシークレットは、Cloudflare の Secret として登録してある（値は、ここにも、リポジトリにも、書かない）。
- 別名の `wrangler.toml` は、原本のまま（サンプル値）。

## 3. 設定ファイル `config.yaml`

`src/assets/config.yaml`（リポジトリには、**ローカル値のままコミット**）：

| 項目 | リポジトリの値（ローカル用） | 公開用に置き換える値 |
|---|---|---|
| `backend.url` | `http://localhost:3000` | `https://udonarium-backend.inarin1431.workers.dev` |
| `models.url` | `http://localhost:8787` | `https://udonarium-models.inarin1431.workers.dev` |
| `backend.mode` | `skyway2023` | そのまま |

- **公開用の置き換えは、`dist/` の中のコピーだけ**に行う。`src/assets/config.yaml` は、書き換えない。
- 置き換えを忘れると、公開サイトが、利用者の手元の `localhost` へ接続して、壊れる。
- 旧 SkyWay（`webrtc.key`）は、使えない。ダミーの値が残っているだけ。

## 4. 公開の手順（ユーザーが「公開する」と言ったときだけ）

### 4.1 サイト（Cloudflare Pages）
`push しても、自動では公開されない。` 次を、順に実行する（このリポジトリのフォルダで）。

```
git fetch -q origin && git status -sb | head -1        # 手元が最新か確認
git push -q origin master                               # 先に push
export CI=true && npx ng build                          # dist/udonarium_lily を作る
node tools/puppet-lab/build.mjs                         # 試験ページをビルド
sed -i 's#http://localhost:3000#https://udonarium-backend.inarin1431.workers.dev#g; s#http://localhost:8787#https://udonarium-models.inarin1431.workers.dev#g' dist/udonarium_lily/assets/config.yaml
grep -c localhost dist/udonarium_lily/assets/config.yaml   # 0 であること
node tools/meimei-lab/scripts/install.cjs
wrangler pages deploy dist/udonarium_lily --project-name udonarium-lily --branch master
```

- `ng build` は `dist` を作り直すので、**毎回、`lab/` のコピーと、`config.yaml` の置き換えが要る**。
- wrangler は、このパソコンでは、`udonarium-backend` の `node_modules/wrangler/bin/wrangler.js` を、`node` で実行している。ログインが切れたときは、ユーザーに、ログインを頼んで待つ。

### 4.2 公開後の確認（ハッシュの比較）
公開が反映されるまで、20 秒ほど待つ。`dist/udonarium_lily` で、次のファイルについて、公開サイトと手元の MD5（先頭 8 文字）を、比べる。

| ファイル | 公開 URL（`?x=乱数` を付けて、キャッシュを避ける） |
|---|---|
| `index.html` | `/` |
| `main.*.js` | `/main.<ハッシュ>.js` |
| `lab/lab.js` | `/lab/lab.js` |
| `lab/index.html` | `/lab/` （シラモ・メイメイ共通） |
| `lab/meimei/index.html` | `/lab/meimei/` （メイメイ専用） |
| `lab/research/index.html` | `/lab/research/` |
| `lab/classic/index.html` | `/lab/classic/` |
| `assets/config.yaml` | `/assets/config.yaml` |

さらに、`git ls-remote origin refs/heads/master` と、`git rev-parse HEAD` の先頭 8 文字が、同じことを確認する。
**公開直後は、前の版が少し配られたり、1 回目の読み込みだけ失敗する（`Now Loading` のまま）ことがある。** 再読み込みで直る。

### 4.3 素材配信の Worker
```
cd worker/models
wrangler deploy
```
- `wrangler.toml` の `ALLOW_ORIGINS`（本体の公開 URL とローカル）と、バケット名は、変えない。
- 合言葉 `ACCESS_KEY` は、`wrangler secret put ACCESS_KEY` で登録済みのものを使う。**再登録・表示をしない。**
- 公開後の確認：合言葉なしの `GET /models.json` が 200、合言葉なしの `POST /upload` が 401。

### 4.4 API バックエンド（SkyWay 認証）
```
cd C:\Users\inari\GitHub\udonarium-backend\packages\backend\cloudflare-workers
wrangler deploy --minify src/index.ts -c wrangler.production.toml
```
- **設定ファイルの指定（`-c wrangler.production.toml`）と、実際の公開コマンドは、この資料の作成時には、実行して確かめていない。** 初めて公開し直すときは、設定の中身（本体の公開 URL、ロビーの大きさ）と、Secret の登録を、先に確かめる。
- 本体の公開 URL を変えたときは、`ACCESS_CONTROL_ALLOW_ORIGIN` も直して、公開し直す。

## 5. このパソコンで動かす（ローカル）

| 目的 | コマンド |
|---|---|
| 本体 | `npm install` → `npx ng serve --port 4200`（http://localhost:4200） |
| 型だけ確認 | `npx tsc --noEmit -p tsconfig.app.json` |
| 試験ページ | `node tools/puppet-lab/build.mjs` → `tools/puppet-lab/out/` を、静止ファイルの簡易サーバーで配る |
| 素材配信 | `worker/models/.dev.vars`（Git に入れない）に、試験用の `ACCESS_KEY` と `ALLOW_ORIGINS` を書き、`wrangler dev --port 8787`。データは `wrangler r2 object put ... --local` |

- **ローカルの試験では、本番の合言葉を使わない。** `.dev.vars` の中身を、画面に出さない。
- ローカルの Worker は、本物のフォルダの `.dev.vars` を汚さないよう、作業用フォルダにコピーして、別の試験用合言葉で動かすと安全。

## 6. 素材の公開範囲

- 素材（`models.json` `effects.json` `actions.json` の項目）に `"public": true` を付けると、合言葉なしでも、一覧に出て、本体も取得できる。**配ってよい素材だけ**に付ける（VRM は作者の利用条件を確認する）。
- 利用者が投稿したものは、公開にならない（投稿時に `public` は保存されない）。
- AGENTS.md の記録：素材を、数日間の予定で、すべて合言葉なしで公開した時期がある（ユーザーの判断）。「公開をやめて」と言われたら、元の一覧（`*-before.json` の控え）を R2 へ戻す。

## 7. 注意（事故を避けるために）

- **秘密の値は、リポジトリ・この資料・会話に書かない：** Cloudflare の API トークン、`ACCESS_KEY`、SkyWay のシークレット。
- **公開（デプロイ）は、ユーザーが「公開する」と言ったときだけ。** push と公開は別。
- `wrangler.production.toml` は、コミットしない。
- 保存データ（ZIP）や、同期されている項目の名前・型を、むやみに変えない（古い版のブラウザが、同じ部屋にいても、壊れないように）。

## 8. 未確認のこと（正直な記録）

- Cloudflare 側の、プロジェクトの設定（カスタムドメイン、環境変数、R2 の細かい設定）は、管理画面で確かめていない。この資料は、リポジトリと、公開時に使ったコマンドから、書いた。
- `udonarium-backend` の公開手順（4.4）は、上のとおり、未実行。
- SkyWay のアプリの設定（ダッシュボード側）は、この資料には含まれない。
