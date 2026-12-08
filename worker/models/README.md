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
