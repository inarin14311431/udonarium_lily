# VRMモデルの配信(Cloudflare R2 + Worker)

R2 バケット `udonarium-models` を非公開のまま使い、合言葉を知っている人にだけ配ります。

## R2 に置くもの

- `models.json` … 登録済みモデルの一覧
- `*.vrm` … モデル本体(ファイル名は半角英数字と `-` `_` `.`)

```json
[
  { "id": "pluke", "name": "プルケ", "file": "pluke-v1.vrm", "size": 8000000, "hqFile": "pluke-v1-hq.vrm" }
]
```

| 項目 | 内容 |
| --- | --- |
| `id` | コマに保存される名前。後から変えない |
| `name` | 画面に出る名前 |
| `file` | コマの表示に使うVRM。軽量版(テクスチャ1024〜2048px)がおすすめ |
| `size` | `file` のバイト数(省略可。進み具合の表示に使う) |
| `hqFile` | 顔ウィンドウ用(省略可。省略すると `file` を使う)。元の解像度のVRMを指定すると顔がくっきり表示される |

モデルの中身を差し替えるときは、**ファイル名を変えて** `models.json` も直します(各ブラウザがファイル名ごとに保存するため)。

軽量版は `tools/shrink-vrm.mjs` で作れます。テクスチャだけを縮小し、作者や利用許諾などのメタ情報は変えません。出力先に同じ名前のファイルがあると上書きせずに止まります。

```
cd tools
npm install
node shrink-vrm.mjs 元.vrm pluke-v1.vrm 2048
```

## 合言葉なしで使えるようにする

`models.json` `effects.json` `actions.json` の項目に `"public": true` を付けると、その項目だけは合言葉なしでも一覧に出て、本体も取得できます。

```json
{ "id": "rock01", "name": "岩", "file": "props/rock01-small.glb", "kind": "prop", "public": true }
```

- 公開にしたファイルは、URLを知っていれば誰でもダウンロードできます。**配ってよい素材だけ**に付けてください(VRM は作者の利用条件を確認する)。
- 利用者が投稿したものは公開になりません(投稿時に `public` は保存されません)。
- 公開にしたモデルで使うアクションやエフェクトも、合言葉なしで出したいなら、そちらの項目にも付けます。

## 公開

1. Cloudflare の管理画面で R2 を有効にする(支払い方法の登録が必要になることがある)
2. バケット `udonarium-models` を作り、`models.json` と VRM をアップロードする。公開アクセスは有効にしない
3. このフォルダで `wrangler deploy`
4. `wrangler secret put ACCESS_KEY` で合言葉を登録する(推測されにくい長めのもの)
5. 本体の `assets/config.yaml` の `models.url` に Worker のURLを書いて公開し直す

## このPCで試す

`.dev.vars`(Git に入れない)に次を書きます。

```
ACCESS_KEY=ここに試験用の合言葉
ALLOW_ORIGINS=http://localhost:4200,https://localhost:4200
```

```
wrangler r2 object put udonarium-models/models.json --file models.json --local
wrangler r2 object put udonarium-models/pluke-v1.vrm --file プルケ.vrm --local
wrangler dev --port 8787
```

## アクション(VRMAモーション)

顔ウィンドウとコマで再生するモーションは、同じバケットに置きます。**1件足すだけで増え、コードの変更や公開し直しは不要です**。

- `actions.json` … アクションの一覧
- `actions/*.vrma` … モーション本体(ファイル名は半角英数字と `-` `_` `.`)

```json
[
  { "id": "draw", "label": "抜刀", "file": "actions/draw-v1.vrma", "end": "hold", "figure": true, "models": ["*"], "gesture": null, "view": "full" }
]
```

| 項目 | 内容 |
| --- | --- |
| `id` | 内部の名前。後から変えない |
| `label` | ボタンに出る名前。チャットの末尾に `@抜刀` と書いても出る |
| `file` | `actions/〜.vrma`。差し替えるときは名前を変える |
| `end` | `hold`: 最後の姿勢で止まる(押し直し・別のアクションやポーズ・移動で戻る) / `return`(省略時): 立ち姿に戻る |
| `figure` | 盤面のコマでも再生する(省略時 true) |
| `models` | 使えるモデルの `id`(省略時は全部 `["*"]`) |
| `gesture` | 手のジェスチャー(`Open_Palm` `Victory` `Thumb_Up` `Pointing_Up` `Closed_Fist` `Thumb_Down` `ILoveYou`)に割り当てる場合。割り当てると同じジェスチャーのポーズより優先 |
| `view` | 顔ウィンドウの構図。`full`(省略時): 全身 / `upper`: 腰から上 |

小物を出す表情(`saber` など)は、モデル側に同じ名前の表情が必要です。ないものは無視されます。

`node tools/vrma-info.mjs モーション.vrma 表示名` で、長さ・使っている表情とボーンと、`actions.json` の1件分が表示されます。

アップロード(このフォルダで。管理画面からでも同じ):

```
wrangler r2 object put udonarium-models/actions/draw-v1.vrma --file draw.vrma
wrangler r2 object put udonarium-models/actions.json --file actions.json
```

## 置物(骨のない GLB)

岩・車・動かないモブなどは、同じ `models.json` に `kind: "prop"` を付けて登録します。歩かず、顔ウィンドウ・ポーズ・アクションの対象になりません。

- `props/*.glb` … 置物のファイル(ファイル名は半角英数字と `-` `_` `.`)

```json
{ "id": "rock01", "name": "岩", "file": "props/rock01-small.glb", "size": 1500000, "kind": "prop", "height": 0.6 }
```

| 項目 | 内容 |
| --- | --- |
| `height` | 台座の大きさ1のときの高さ(マス。省略時 1)。コマごとの「大きさ」でさらに調整できる |
| `turn` | 向きの補正(度)。横向きに作られたモデルは `90` か `-90`。前後が逆なだけなら、キャラクターシートの「正面を反転」でもよい |

大きさと原点は自動で合わせるので、モデル側でそろえる必要はありません。

軽くする(最初の1回だけ `tools` フォルダで `npm install`):

```
node shrink-glb.mjs rock01.glb rock01-small.glb 1024 --faces 30000 --name 岩 --height 0.6
```

テクスチャを縮め、`--faces` を付けたときだけポリゴンを減らします。表示される1件分を `models.json` に足し、`props/rock01-small.glb` としてアップロードします。Draco 圧縮の GLB には対応していません。

## エフェクト(炎・爆発・魔法陣・火花)

盤面に置く・発言で出すエフェクトも、同じバケットに置きます。**1件足すだけで増え、コードの変更や公開し直しは不要です**。

- `effects.json` … エフェクトの一覧
- `effects/*.webp` `*.png` `*.gif` … 素材(ファイル名は半角英数字と `-` `_` `.`)。透明な動く画像(動くWebP・APNG・GIF)か、横に並べたスプライトシート

```json
[
  { "id": "spark", "label": "火花", "file": "effects/spark-v1.webp", "mode": "stand", "life": "once", "seconds": 0.8, "size": 1, "loop": false, "blend": "add" },
  { "id": "flame", "label": "炎", "file": "effects/flame-v1.webp", "mode": "stand", "life": "stay", "seconds": 1.2, "size": 1, "loop": true, "blend": "add", "frames": 12, "columns": 4, "fps": 10 }
]
```

| 項目 | 内容 |
| --- | --- |
| `id` | 内部の名前。後から変えない |
| `label` | メニューに出る名前。チャットの `@火花` でも呼べる |
| `file` | `effects/〜`。差し替えるときは名前を変える |
| `mode` | `floor`: 床に平らに貼る(斜めから描かれた輪は縦を伸ばして円に戻す) / `stand`: 地面に垂直に立てて、視点の向きにだけ正面を向ける(足元がマスの中央) / `attach`: コマに付いて動く(立て方は `stand` と同じ) |
| `life` | `stay`: 置いたまま(ルームの保存に入る) / `once`: 1回再生して消える(保存されない) |
| `seconds` | 1回の長さ(秒)。省略すると素材の長さ |
| `size` | 置いたときの大きさ(マス)。置いたあとに右クリックで変えられる |
| `loop` | くり返す(省略時 true。`once` は 1回だけ) |
| `blend` | `add`: 背景に足して明るくする(**床に貼るエフェクトだけ**。立てるものは通常の重ね方なので、光は素材の側で作る) / `normal` |
| `lift` | 出したときの地面からの高さ(マス)。頭の上に出す絵なら 1。置いたあとは右クリックの「高さ」で変えられる |
| `pixel` | `true`: ドット絵。拡大してもぼかさない |
| `footY` | 足元の高さ(絵の上端 0・下端 1)。省略すると、全コマで一番下にある絵の行から自動で求める |
| `floorAspect` | 床に貼るとき、縦をこの倍率で伸ばす(例 2)。省略すると、絵の範囲の幅÷高さ(1〜3)から自動で求める |
| `frames` `columns` `fps` | スプライトシートのとき、コマ数・列数・毎秒のコマ数。省略すると動く画像として読む |

使い方:

- 盤面の右クリック → 「エフェクトを置く」(床・立てるもの)。コマの右クリック → 「エフェクト」(そのコマのマスに出す。`attach` はコマに付く)
- 発言: `@火花 ゴブリン`(そのコマのマスに)、`@火花`(発言したコマのマスに)。1つの発言に表情・アクション・エフェクト・カットインを続けて書ける: `いくよ！ @抜刀 @火花 ゴブリン 斬撃`
- 一瞬かずっとかは、出すときに選べる(`life` は既定値)。右クリックでは、エフェクト名の下の「一瞬」「ずっと」(既定値に ◉)。発言では呼び名の直後に `!`(ずっと)か `?`(一瞬): `@毒! ゴブリン` `@たき火? ゴブリン`。`！` `？` が呼び名の一部として登録されているエフェクトは、そのままの名前を優先する
- 呼び名が表情・アクションと同じなら、`@名前` のあとにコマの名前が続くときだけエフェクト、そうでなければ表情・アクションが先

素材は小さく(数百KB以内)作ってください。表示は最大512pxに縮めて使い、ブラウザごとに1回だけ読み込んで保存します。

`node tools/effect-info.mjs 素材.webp 表示名 [--mode floor] [--life once] [--size 1.5] [--blend add]` で、大きさ・コマ数・長さを確認して `effects.json` の1件分を出せます(スプライトシートは `--frames 12 --columns 4 --fps 10` を付ける)。動作確認用の素材は `node tools/make-test-effects.mjs 出力フォルダ` でコードから作れます(外部の素材は使いません)。素材は自作するか、利用条件を確認した配布素材を使ってください。

アップロード(このフォルダで。管理画面からでも同じ):

```
wrangler r2 object put udonarium-models/effects/spark-v1.webp --file spark-v1.webp
wrangler r2 object put udonarium-models/effects.json --file effects.json
```

## 各自のアップロード(VRM・置物・エフェクト・アクション・2Dの顔)

合言葉を知っている人は、アプリの左メニュー「素材投稿」から、自分のファイルを登録できます。R2 に手で置く必要はなく、登録するとみんなの一覧に出ます。

| 種類 | ファイル | 上限 | 確認 |
| --- | --- | --- | --- |
| VRM | `.vrm` | 50MB | glTF 2.0 で VRM の拡張があること |
| 置物 | `.glb` | 30MB | glTF 2.0 であること(Draco 圧縮は不可) |
| エフェクト | PNG・動くWebP・GIF | 3MB | 画像の先頭のバイトで判定。名前は空白と `@` 不可・重複不可 |
| アクション | `.vrma` | 10MB | glTF 2.0 で VRMAnimation の拡張があること。名前は空白と `@` 不可・重複不可 |
| 2Dの顔 | `.p2d` | 20MB | 先頭が `P2D1`。PSD はブラウザの中で `.p2d` に変換してから送る(PSD 自体は送らない) |

- 投稿は `POST /upload?kind=model|prop|effect|action|face2d`(本体を送り、設定は `X-Upload-Meta` に URL エンコードした JSON)。保存先は `u-<乱数>.vrm` / `props/u-<乱数>.glb` / `effects/u-<乱数>.<拡張子>` / `actions/u-<乱数>.vrma` / `faces/u-<乱数>.p2d`、一覧に足す1件分は `user/u-<乱数>` の customMetadata に入る。`models.json` `effects.json` `actions.json` は、基本の一覧にこれを足して返すので、投稿が重なっても壊れない。
- 投稿者の目印は、ブラウザが作る乱数(`X-Owner-Token`、localStorage)。Worker にはそのハッシュだけを保存する。本人のブラウザだけが `DELETE /uploads/<id>` で消せる(一覧の `mine`)。ブラウザのデータを消すと自分では消せなくなるので、そのときは管理者が `wrangler r2 object delete` で `user/<id>` と本体を消す。
- 1人40件、全体600件まで。VRM の作者や利用条件の情報には触れず、そのまま保存する。
- 操作する人の合言葉は共通なので、「合言葉を知っている人は信頼できる」前提の仕組み。荒らされたときは合言葉を変える。
- 2Dの顔は `models.json` に `kind: "face2d"` で入り、`/files/faces/〜.p2d` で配る。キャラクターシートの「2Dの顔」で選ぶと、顔ウィンドウだけがそれを使う(盤面のコマはVRMか画像のまま)。

### 2Dの顔(.p2d)の形式とPSDのレイヤー名

- `.p2d` = `P2D1`(4バイト)+見出しの長さ(uint32 リトルエンディアン)+見出しの JSON+各レイヤーの画像(WebP か PNG)を順につなげたもの。見出しは `{ format: "p2d", version: 1, name, width, height, layers: [{ name, role, side, blend, opacity, x, y, w, h, offset, length, mime }] }`。
- PSD のレイヤー名から役割を決める(フォルダの中も見る。非表示のレイヤーは使わない)。左右は「向かって左」を `_L` または「向かって左」、右を `_R` または「向かって右」で書く。
  - 目: `白目` `虹彩`(または `瞳`) `瞳孔` `瞳ハイライト` `上まつ毛` `下まつ毛` `二重` `眉`
  - 口: `口_上唇` `口_下唇` `口_上の歯` `口_下の歯` `口_舌` `口_口内`
  - 顔: `顔ベース`(必須に近い) `頬チーク` `鼻` `耳` `首` `影_顎`
  - 髪: `前髪` `横髪` `後ろ髪` `頭頂部` `髪ハイライト` `影_前髪`、帽子は `帽子` `ベレー`
  - それ以外(`胴体` `ケープ` `首元リボン` など)は体として動かさない
- 乗算・スクリーン・覆い焼き(加算)のレイヤーはその合成のまま描く。白目のレイヤーで虹彩・瞳孔を切り抜くので、虹彩は白目の外にはみ出してかまわない。
- 公開するには、このフォルダで `wrangler deploy`(Worker の更新)と、本体の公開し直しが必要。
