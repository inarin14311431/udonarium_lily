# ユドナリウムリリィ(udonarium_lily)を編集するAIへ

このリポジトリは、ブラウザで動くボードゲーム支援ツール「ユドナリウム(Udonarium)」の分岐版です。
AI(Claude Code など)が編集するときの前提・構成・約束ごとをまとめます。人間向けの説明は `README.md` です。

## 1. 先に知っておくこと

| 項目 | 内容 |
| --- | --- |
| 言語・環境 | Angular 22 / TypeScript 6 / Node.js(動作確認は Node 24)。元のユドナリウムは Angular 13 だったので、古い解説の書き方をそのまま使わない。`npm install` のあと `npx ng build` / `npx ng serve --port 4200` |
| 3D・顔 | three 0.160、`@pixiv/three-vrm` 3.6.1、`@pixiv/three-vrm-animation`(VRMA)、MediaPipe tasks-vision 0.10.35(**版を上げない**。`src/assets/mediapipe/README.md`)、PSD 読込は `ag-psd` |
| 通信 | SkyWay(P2P)。部屋のデータは各ブラウザが持ち、イベントとオブジェクト同期で配る |
| 素材の配信 | `worker/models/`(Cloudflare Worker + R2 バケット `udonarium-models`) |
| 公開先 | Cloudflare Pages プロジェクト `udonarium-lily`(https://udonarium-lily-gl5.pages.dev)。**push しても自動では公開されない** |
| 既定のブランチ | `master`(原本は `entyu/udonarium_lily`、作業用は `inarin14311431/udonarium_lily`) |
| 画面の言語 | 日本語。コメントも日本語で、「何をするか」より「なぜそうするか」を書く |
| 言語の使い分け | ユーザーへの報告・コミットメッセージは日本語 |

パスの別名(`tsconfig.json`): `@udonarium/*` → `src/app/class/*`、`component/*`、`service/*`、`directive/*`、`pipe/*`。

## 2. 元のユドナリウムの構成(触るときの基本)

- `src/app/class/` … データ(モデル)。`GameCharacter`(キャラクター)、`GameTable`、`ChatMessage` など。`@SyncVar()` を付けた項目が、同じ部屋の全員に同期され、保存データ(ZIP)にも入る。
  - 同期の仕組みは `class/core/synchronize-object/`(`ObjectStore`、`GameObject`、`@SyncVar`)。`class/core/system/` の `EventSystem` は、保存も同期もしない**一時的なイベント**(`call` で全員へ、`trigger` で自分だけへ)。
- `src/app/component/` … 画面部品(Angular コンポーネント)。`app.module.ts` の `declarations` へ登録が必要。
- `src/app/service/` … 共有サービス(`PanelService` はウィンドウを開く、`ChatMessageService` は発言の処理、など)。
- `src/app/app.component.ts` … 起動時に各機能の `listen()` を登録する場所(下の「イベントの受け口」)。
- `src/assets/config.yaml` … 接続先の設定。**ローカル検証用の値が入っている**(§8)。
- 互換の約束: 保存データ(ZIP)や、既に同期されている項目の名前・型を、むやみに変えない。新しい項目は足すだけにして、古いデータで落ちないようにする。

## 3. 後から足した機能(VRM・2Dの顔・素材投稿)の地図

すべて `src/app/class/model/` と、それを使う画面部品にある。**three.js を読み込む部分(`*-engine.ts`)は `import()` で分割され、必要になった時だけ読む**。`three.js を読み込まない部分` と書いたファイルから three を import しないこと(最初の読み込みが重くなる)。

### 素材の一覧と取得

| ファイル | 役割 |
| --- | --- |
| `model-catalog.ts` | Worker の `models.json` を取り、状態(`disabled`/`locked`/`loading`/`ready`/`error`)を持つ。合言葉の保存、投稿(`upload`)と削除。`ModelEntry.kind` は `prop`(置物GLB)・`face2d`(2Dの顔)・省略=VRM |
| `action.ts` | `actions.json`(VRMA のアクション)の一覧と、再生中の状態(`ActionSource`) |
| `effect.ts` / `effect-launch.ts` | `effects.json`(エフェクト画像)の一覧、読み込み、発言「@名前」での発動 |
| `model-store.ts` | VRM・置物の取得・Cache Storage への保存・読み込み。同じモデルは何体でも1回だけ読む |
| `puppet-store.ts` | 2Dの顔(.p2d)の取得と読み込み。**描画器は顔ウィンドウごとに作る**(髪の揺れの状態を持つため) |

### 3D(VRM・置物)

| ファイル | 役割 |
| --- | --- |
| `model-engine.ts` | VRM と置物の読み込み・描画(three) |
| `prop-engine.ts` | 置物(骨のない GLB) |
| `figure-view.ts` / `component/vrm-figure/` | 盤面のコマとしての見え方。コマの移動に合わせて歩く・走る(`piece-motion.ts` の `MOTION_TUNE` を直すと調整できる) |
| `face-engine.ts` | 顔ウィンドウの VRM 描画。頭の角度は `FaceMotion` から設定する |
| `pose.ts` / `pose-engine.ts` | 手のポーズ(`POSES` を直すと増減)。ジェスチャーとの対応は `GESTURE_POSES` |
| `action-engine.ts` | VRMA を骨と表情に当てる。AnimationMixer は使わず、再生位置を指定して毎回当て直す |
| `face-expression.ts` / `face-mix.ts` | 表情の分類・選び方と、カメラと手動表情の重ね方。プリセットは `pose` で頭の向き・視線・落ち着いたまばたきを持てる(カメラで動かす間は使わない。`face-motion.ts` の `PoseBlend` でなめらかに足す) |

### 2Dの顔(.p2d)

| ファイル | 役割 |
| --- | --- |
| `puppet-expression.ts` | 2Dの顔で選べる表情と、表情名から顔の形への変換(three を使わない。VRM と同じ `faceExpression` の選択・同期をそのまま使う)。`*.spec.ts` にテストがある |
| `puppet-format.ts` | 独自形式 `.p2d` の定義(three を使わない)。`PuppetRole` はレイヤー名から決める役割(`roleOf`) |
| `psd-to-puppet.ts` | PSD → `.p2d`。**ブラウザの中だけで変換**し、元の PSD は送らない。レイヤーマスクとクリッピングは、**絵に焼き込まず**別に持つ(`PuppetLayer.mask` / `clip`)。瞳を動かしたときに、マスクの外の描き足しが要るため。フォルダのマスクには未対応 |
| `puppet-window.ts` | マスクとクリッピングを、レイヤーごとの「見せる範囲」の絵にまとめる。描画では瞳だけが動き、範囲(目の開口部)は動かない |
| `puppet-gl.ts` | WebGL2 の共有コンテキスト、メッシュ(格子)の変形、テクスチャ、ステンシルのマスク |
| `puppet-renderer.ts` | 2Dの顔の描画。顔の向きは `puppet-head.ts` の立体に絵をのせて回す。立体・補正・素材の**基準の角度**は yaw 28°・pitch 14°(`config.yaw/pitch`)、**実際に動かす範囲**は既定で 20°・10°(`config.yawLimit/pitchLimit`、`softLimit` で端ほどゆるやかに止める)。範囲を狭めるときに基準の角度を変えないこと(補正と素材がずれる)。顎の下の自動の影は `config.chinShadow`(0〜1)。役割ごとの奥行きは `DEPTH`。首は上端が頭・下端が体に付き、髪は毛束(レイヤー)ごとの振り子で揺れる。呼び出しは `renderer.draw(canvas, motion, {zoom, time, delta})` |
| `puppet-head.ts` | 顔の特徴を持たない汎用の頭の立体(純粋な計算)。顔の絵の輪郭を行ごとに測り、中心線と輪郭の線の奥行き(`CENTER` / `EDGE`)から面を作る。**キャラクター専用の数値を入れない**。面が裏返らないことを `*.spec.ts` で確かめている。面の傾きを、最大角(左右と上下を同時に回した場合)でも裏返らない上限(`slopeLimit`)に抑える |
| `puppet-tuning.ts` | 動きの調整値(視線・瞳孔・ハイライト・まぶた・前髪・胴体の呼吸・首の範囲・体の呼吸(E9: 肩と胸が息で上がる・胸の膨らみと遅れてついてくる揺れ・肩が首についてくる。既定は 0 で動かさない))の既定と範囲。manifest の `config.tuning` に書いた項目だけが変わる。`"legacy": true` で、調整値を入れる前(E5)の動きに戻る。**新しい動きは、ここに項目を足し、`LEGACY_TUNING` に以前と同じになる値を書く** |
| `puppet-eye.ts` | 瞳の動き(純粋な計算)。移動量は白目と虹彩の大きさから目ごとに決め、両目で割合をそろえる。白目が塗り足りない・虹彩の縁の線が残っている素材では、以前の移動量に抑える。**両目の向きがずれないこと、正面で絵が変わらないこと**を `*.spec.ts` で確かめている |
| `puppet-mesh-check.ts` | 網目の三角形の、裏返りと潰れの検査(純粋な計算)。テストと試験ページで使う |
| `puppet-keyform.ts` | キャラクター固有の角度別の補正(キーフォーム)。標準の変形の後に足す。データが無ければ標準のまま。書き方は `tools/puppet-lab/KEYFORMS.md` |
| `puppet-view.ts` | 視点別の描画素材(横向き用に描いた顔・鼻)の読み込みと、途中の角度の対応・混ぜ方の計算。**研究用**で、`renderer.study.views` が true のときだけ使う(本体では使わない)。目・口の差分とは別に `header.views` に持つ |
| `puppet-variant.ts` | 描き込み済みの差分(`mouth__closed`、`eye_L__half` など)を、口と目の開きから選ぶ。口は、次の連続補間が使えないとき(`mouth__closed` が無い、`mouthMode` が 0)だけこちら |
| `puppet-shape.ts` | 多視点の形状キー(KF1。キャラクター固有の、左右3×上下3の角度での制御点の位置)の読み込み・照合と、途中の角度の形の計算。**研究用**で、`renderer.study.shapes` が true のときだけ、顔・耳・首の向きの変形を汎用の頭の立体の代わりにこれで行う(髪・帽子は従来のまま。`shapeHair` で根元を顔に合わせる)。角度は囲む4キーの双線形、点の間は区分線形(既定)か薄板スプライン。目・眉・口・鼻は局所の枠の1次変換。PSD の SHA-256・キャンバスが合わないデータは拒否して従来の変形に戻す。`header.shapes` に入れると .p2d にも入る。本体で使うのは、.p2d の `config.lab`(試験ページの「.p2d を書き出す」が入れる、形状キー・髪・耳の設定。`labSettingsOf` で範囲に収めて study へ)で `shapes` が true のときだけ。`config.lab` が無ければ従来の変形のまま。E8.1: 耳の写し方 `earMap`(`study.earMode` 0 現行・1 付け根を顔に固定・2 ＋形を保つ・3 ＋奥の耳は縮めずに顔の下へ。付け根は role が attachment の点、無ければ描画器が PSD の顔と耳の重なりから推定)と、髪の追従(`study.hairFollow`。毛束の根元〜毛先で `hairWeights` の重みに移し、顎〜首の下端で肩の重みへ下げる。根元補正も同じ重みで掛け、汎用の頭の回転と二重にしない)。E8.2(研究用・既定は切): 耳の付け根の参考値 `guides`(provenance の `r4_ear_attachment_guides_psd_px`。制御点ではなく、いまの位置は顔の場で決める)、奥の耳を向きの角度で決める `earFar`・顔の下へ滑らせる量 `earDepth`・付け根を留める率 `earLock`、水平に切り分けた毛束の境目合わせ `seams`(下の毛束を上のレイヤーに合わせ、切り口を数 px 不透明に延ばす)、後ろ髪の視差の倍率 `backDepth`、描かないレイヤー `hide`、穴の検査 `holeProbe` |
| `puppet-depth.ts` | キャラクター固有の奥行き(E10)。形状キーから点ごとの奥行きを推定し、「固有の面を回した位置＋形状キーとの差」で動かす。**研究用**で、`renderer.study.hybrid` が true のときだけ使う(初期値 false)。仕様は `tools/puppet-lab/DEPTH.md` |
| `puppet-mouth.ts` | 口の差分を、切り替えずに連続でつなぐ計算。差分の絵から、口角・輪郭・歯・舌の境目を列ごとに読み取り、中間の形を作る。奥(口内・舌・下の歯)と手前(上の歯)の2枚の網目に分け、絵を形に合わせてから最大4枚を混ぜる(`puppet-gl.ts` の `drawBlend`)。**見本そのものの形では、絵を動かさない**(差分の絵の品質を保つ)ことを spec で確かめている。読み違えは manifest の `mouth` で直す |
| `puppet-manifest.ts` | PSD に添える manifest.json(任意)の読み込み。`replace_ids`・`group`(head/neck/body)・`depth`・`follow`・`root_anchor`(毛束の根元)・`sway`(strand/common/none)・`config` |

PSD のレイヤー名の規約(例): `白目_向かって左`、`上まつ毛_向かって右`、`口_上唇ライン`、`前髪`、`顔ベース`。名前から役割を判定するので、新しい部位を足すなら `roleOf` と `DEPTH` の両方を直す。

**試験ページ**: `tools/puppet-lab/`(`node tools/puppet-lab/build.mjs` で `out/index.html` ができる)。本体と同じエンジンで PSD / .p2d を読み、点検・レイヤー一覧・スライダー操作ができる。エンジンを直したら、いくつかの PSD でここで確かめる。
詳しくない人も使うので、項目名はふだんの言葉にし、何が変わるかの一言を添える。よく使う設定は「おすすめ設定にする」で入り、細かいつまみは「詳しい設定」に畳む。
レイヤーごとの調整(`PuppetLayer` の `follow`・`depth`・`sway`・`swing`・`bone`・`paint`。`bone` は長い髪の節のある骨(`bone.joints` で節の数 3〜12、省略は 4)で、無ければ従来の 1 本の骨。`paint` は塗った「頭と一緒に動く量」の格子で、`paintedFollow` が自動の量に混ぜる。無ければ従来どおり)、頭の向きの設定(`config.lab`)、目印の点(`config.marks`: 顎・首の付け根・首をかしげる中心・耳の付け根。PSD の座標。`marksOf` で検査し、書いた点だけ自動の位置の代わりに使う)は、「.p2d を書き出す」で .p2d に入り、本体の描画も同じになる。

#### PSD の作り方(2Dの顔の元絵を作る・頼むときの規則)

判定の本体は `puppet-format.ts` の `RULES` / `roleOf`、変換は `psd-to-puppet.ts`。**名前で役割を決め、並び順で重なりを決める**。

- **並び順**: PSD の並びがそのまま描画順(下が奥、上が手前)。ツールで書き出した PSD には手前から奥の順に書かれたものがあるので、変換時に前髪・目・眉・唇と、後ろ髪・首・体の前後関係から並びを自動で判定し、逆なら反転する(`isFrontFirst` / `flattenPsdLayers`、変換の警告に出る)。**ag-psd の children を無条件に反転しない**(奥から手前の PSD が崩れる)。奥から手前へ、後ろ髪 → 体・首 → 耳 → 顔 → 頬 → 鼻 → 口の中(口内・舌・下の歯・上の歯) → 唇(下・上) → 白目 → 虹彩 → 瞳孔 → 瞳ハイライト → 二重・下まつ毛 → 上まつ毛 → 眉 → 横髪 → 前髪 → 髪の影・髪ハイライト → 帽子・髪飾り。非表示のレイヤーは無視(名前が `系統__差分` の表情差分だけは読む)。乗算・スクリーン・加算と不透明度は引き継がれる。
- **名前**(`RULES` を上から順に試し、最初に当たったものを採用。全角半角は NFKC でそろえる): 瞳ハイライト / 髪ハイライト(天使の輪) / 前髪の影・髪の影 / 瞳孔 / 虹彩(瞳) / 白目 / 下まつ毛(涙袋) / 上まつ毛(アイライン) / 二重 / 眉 / 下の歯 / 歯 / 舌 / 口内 / 下唇 / 上唇 / 頬(チーク) / 鼻 / 耳 / 帽子 / 後ろ髪 / 横髪 / 前髪(頭頂・アホ毛・髪) / 首(顎) / 顔(輪郭)。英語名(sclera, iris, lash, brow, lip, teeth, tongue, bang, neck, face など)も可。どれにも当たらなければ `body`(ほとんど動かない)。
- **左右**: 目・眉・まつ毛・耳は左右を別のレイヤーにし、名前に `向かって左` / `向かって右`(または `_L` / `_R`)を付ける。**向かって = 見る人から見た側**で、キャラクター本人の左右ではない。
- **必須**: 顔(輪郭)、白目(左右)、唇(上・下)。無いと、顔の動きが小さくなる・まばたきが下まつ毛だけになる・口が動かなくなる(変換後の警告に出る)。閉じ目や口の形の絵は要らない(描画側が曲線と口の開きで作る)。
- **前髪の下地**(任意): 前髪の毛束の隙間から後ろ髪が見えるときは、`hair_front_base`・`hair_bang_under`・`hair_contact_fill_L/R` の名前で、塗り足した絵を**前髪の毛束の奥**に置く。毛束ごとには揺れず、前髪全体の動きにだけ付く。ほかの名前なら manifest に `"sway": "common"` と書く。
- **瞳を大きく動かすために**: 白目は虹彩の下まで塗り、虹彩の縁の線を残さない。虹彩はまぶたで切らずに丸ごと描く。半目の差分に虹彩まで描くと視線が固定されるので、視線を外したときは曲線で作った半目に切り替わる。まぶたと肌だけの半目にして、manifest の `replace_ids` から虹彩・瞳孔・白目・ハイライトを外すと、描いた半目のまま視線が動く。
- **避けること**: フォルダ名に役割の言葉(顔・髪・目・口など)を入れない(中のレイヤーは `フォルダ名/レイヤー名` でつながって判定され、取り違える)。1枚に複数の部位を混ぜない。顔のレイヤーに目の穴を開けない(白目が顔の上に重なる前提)。長辺 2048px 超は縮められ、レイヤーは 512 枚まで。
- **判定の癖**: 「首元・リボン・襟」と「首の影」は、名前に「首」があっても体。「顔」は最後に判定されるので、名前に「顔」を含む別の部位(顔の影など)は、先に当たる言葉が無いと顔になってしまう。
- 変換の警告(「顔・白目・唇が見つかりません」)は、名前の付け方を見直す合図。

### 顔の動き・カメラ・ジェスチャー

| ファイル | 役割 |
| --- | --- |
| `face-motion.ts` | `FaceMotion`(`blinkLeft/Right`、`expressions`、`eyeYaw/Pitch`、`headYaw/Pitch/Roll`。`headPitch` は下向きが正)。`FaceMotionSource`(カメラから受けた値。1秒で古くなる)、`IdleMotion`(何も来ないときの揺れ) |
| `face-camera.ts` / `face-tracker.ts` / `face-tracking-map.ts` | 自分のカメラで自分のキャラを動かす。**映像はそのブラウザの外へ出さず、数値だけ送る**。対応表の調整は `face-tracking-map.ts` だけ |
| `gesture-tracker.ts` | 手のジェスチャー認識(使う人だけ読み込む) |
| `face-link.ts` | 顔の動きを 15 バイトほどの配列にして送受信(`EXPRESSIONS` の並びは全員が同じ版でないと壊れる) |
| `head-gesture.ts` | 「うなずく」「首を振る」。首の角度に短い動きを足すだけで、VRM でも 2D でも同じ。`HEAD_GESTURES` に足すと増える |
| `face-chat.ts` | 発言の「@うなずく」「@表情名」「@アクション名」を処理(`chat-message.service.ts` から呼ばれる) |
| `face-owner.ts` | キャラクターの持ち主(ブラウザごとの `udonarium-player-id`)。認証ではなく、操作の取り違えを防ぐ目印 |

### イベントの受け口と持ち主の確認

`EventSystem.call(EVENT, {...})` で全員に送り、`listen()` で受ける型が共通している。`ActionLink` / `PoseLink` / `HeadGestures` を手本にする。

- イベント名: `CHARACTER_ACTION`、`CHARACTER_POSE`、`CHARACTER_HEAD`、`FACE_MOTION`
- キャラクターに `ownerId` があるときは、**持ち主から届いたものだけ**を使う(`event.isSendFromSelf ? myPlayerId() : PeerCursor.findByPeerId(event.sendFrom)?.playerId`)。
- 新しい `listen()` は `app.component.ts` の `FaceLink.listen(); PoseLink.listen(); ...` の並びに足す。
- 状態は同期しない(各ブラウザが自分の画面で再生する)。開始時刻は受け取った時に決める(人によって時計が違うため)。

### 画面

- `component/face-window/` … 顔ウィンドウ。キャラクターごとに何枚でも開ける。**描画の繰り返し(`requestAnimationFrame`)は全部の窓で1つ**。2Dの顔(`faceIdentifier`)があれば VRM より優先する。
- `component/model-selector/`、`component/prop-picker/` … VRM・置物・2Dの顔の割り当て。
- `component/upload-window/` … 素材投稿(VRM・置物・エフェクト・アクション・2Dの顔)。
- `component/effect-*` … 盤面のエフェクト。

### キャラクター(`GameCharacter`)の項目

`modelIdentifier`(VRM/置物)、`modelScale`、`modelFlip`、`faceIdentifier`(2Dの顔)、`faceExpression`、`faceExpressionWeight`、`ownerId`、`ownerName`。どれも `@SyncVar`。

## 4. 素材の配信 Worker(`worker/models/`)

- 詳細は `worker/models/README.md`。R2 の中身: `models.json`、`effects.json`、`actions.json`、`*.vrm`、`props/*.glb`、`effects/*`、`actions/*.vrma`、`faces/*.p2d`、投稿分は `user/` 以下。
- 認証は合言葉(`X-Model-Key`)。合言葉なしの GET には、一覧で `"public": true` の項目だけを返す。**投稿されたものは公開にならない**。
- `POST /upload?kind=model|prop|effect|action|face2d`、`DELETE /uploads/<id>`。上限(`LIMITS`): VRM 50MB、置物 30MB、エフェクト 3MB、アクション 10MB、2Dの顔 20MB。1人 40 件、全体 600 件。投稿者は `X-Owner-Token` のハッシュで見分け、本人だけが削除できる。
- 種類を増やすときは、Worker(`LIMITS`、`upload`、`withUploads` の kinds)・`model-catalog.ts`(`UploadKind`)・`upload-window`・`ACCEPT/LIMIT_MB` を揃えて直す。
- Worker を直したら、利用者のブラウザが古い画面のままでも動くか(後方互換)を確かめる。
- ファイル名は半角英数字と `-` `_` `.`。中身を差し替えるときは**ファイル名を変える**(ブラウザがファイル名ごとに保存するため)。

## 5. 守ること(約束)

1. **秘密情報をリポジトリに書かない**。SkyWay のアプリケーションID・シークレット、素材の合言葉(`ACCESS_KEY`)、トークン、`.env*`、`.dev.vars`。ローカル検証用の設定は `.gitignore` に入れる。画面・ログ・報告にも出さない。
2. **GitHub への push と、`master` への取り込みは、ユーザーに確認してから**。確認なしに公開(Pages・Worker のデプロイ、R2 への書き込み)をしない。
3. **R2 の中身を勝手に消さない・書き換えない**。既存の素材と一覧(`models.json` / `effects.json` / `actions.json`)は触らない。同じ名前のファイルを上書きしない(同名があれば `-v12` のように名前を変えて報告する)。
4. **素材の権利**: ユーザーが自作したもの、または**利用条件を確認した配布素材**だけを使う。配布サイトから素材を勝手にダウンロードしない。VRM のメタ情報(作者・利用許諾)は読み取るだけで、改変しない。外部のコードは、ライセンス(AGPL など)を確認し、MIT のこのリポジトリへコピーしない(考え方を参考にして自作する)。
5. **テスト用の素材をリポジトリに入れない**。試験用のモデルや PSD は、リポジトリの外(作業用の一時フォルダ)に置く。
6. **カメラの映像は外へ出さない**。送るのは顔の動きの数値だけ。この性質を壊す変更をしない。MediaPipe の版は上げない(新しい版は利用状況を外部へ送る)。
7. 自分が起動したプログラム(開発サーバ・ローカル Worker)だけを、自分のタスク ID・プロセス ID で止める。他の人のプロセスを止めない。
8. 指示のない範囲に手を広げない。気づいた別の問題は、直さずに報告に書く。

## 6. 開発・確認の手順

```
npm install
npx ng serve --port 4200     # http://localhost:4200
npx ng build                 # 公開用ビルド(dist/udonarium_lily)
npx tsc -p tsconfig.app.json --noEmit   # 型だけ速く確認
```

- ビルドが `ag-psd` などの不足で落ちたら `npm install`。`package-lock.json` が1行変わったら、意図しない変更なので `git checkout -- package-lock.json` で戻す。
- 画面の確認は、実際にブラウザで動かして見る(型検査とビルドが通っただけで「動く」と報告しない)。確かめていない範囲は、報告で「未確認」と書く。
- 素材配信まで含めた確認は、ローカルで Worker を立てる。`worker/models/.dev.vars`(Git に入れない)に試験用の `ACCESS_KEY` と `ALLOW_ORIGINS` を書き、`wrangler dev --port 8787`、データは `wrangler r2 object put ... --local`。**本番の合言葉は使わない**。`.dev.vars` を読み出して表示しない。
- ローカル Worker は、本物のフォルダの `.dev.vars` を汚さないよう、作業用フォルダにコピーして別の試験用合言葉で動かすと安全。
- esbuild で一部だけを束ねて試すときは、`NODE_PATH` にこのリポジトリの `node_modules` を指定し、`--external:util` を付ける。
- ブラウザでの確認は、描画の「前と後」を同じ条件で並べて比べると、直したかどうかが分かりやすい。

## 7. コーディングの作法(このリポジトリの流儀)

- コメントは日本語。見た目の調整値は、ファイル先頭の定数(`MOTION_TUNE`、`YAW`、`PITCH`、`DEPTH` など)に集め、そこだけ直せば調整できるようにする。
- three を使う処理は `*-engine.ts` に置き、使わない部分(一覧・状態・計算)と分ける。計算は three なしで試せる形にする。
- 重い部品(`ag-psd`、MediaPipe、three)は `import()` で、使う人だけが読み込む。
- 新しい `@SyncVar` や、送るイベントの形を変えるときは、古い版のブラウザが同じ部屋にいても壊れないかを考える(全員が同じ版を使う前提の箇所は、コメントで明記する)。
- 改行コードは、Windows の作業コピーで CRLF に見える警告が出るが、中身を勝手に変換しない(差分が全行になる)。
- コミットは、変更したファイルだけを `git add` する。メッセージは日本語で「何ができるようになったか」を書く。

## 8. 公開(デプロイ)の手順 — ユーザーが「公開する」と言ったときだけ

**サイト(Cloudflare Pages)**

1. `master` で `npx ng build`
2. `dist/udonarium_lily/assets/config.yaml` の接続先を**本番の値に直す**(必須)。`http://localhost:3000` → 本番の API バックエンドのURL、`http://localhost:8787` → 本番の Worker のURL。`url:` の行に `localhost` が残っていないことを確認する。**この直しを忘れると、公開サイトがローカルへ接続しようとして壊れる**。リポジトリの `src/assets/config.yaml` は、ローカル値のままコミットする。
3. 試験ページも一緒に公開する(同じ Pages の `/lab/`)。`node tools/puppet-lab/build.mjs` のあと、`tools/puppet-lab/out/` の `index.html` と `lab.js` を `dist/udonarium_lily/lab/` へコピーしてから、デプロイする(`ng build` は `dist` を作り直すので、**毎回コピーが要る**)。
   `wrangler pages deploy dist/udonarium_lily --project-name udonarium-lily --branch master`
4. 配られている `main.*.js` のハッシュが、ビルドしたものと同じか確認する。公開直後は、前の版が少し配られたり、1回目の読み込みだけ失敗する(`Now Loading` のまま)ことがある。再読み込みで直る。

**Worker**: `cd worker/models && wrangler deploy`。`wrangler.toml` の `ALLOW_ORIGINS` とバケット名は変えない。合言葉は `wrangler secret put` で登録済みのものを使い、再登録・表示をしない。ログインが要るときは、ユーザーに頼んで待つ。

公開後は、公開URLで画面が開くこと、新しい機能が動くこと、(Worker なら)合言葉なしの `GET /models.json` が 200、合言葉なしの `POST /upload` が 401 を確認して報告する。

## 9. 今の状態(メモ)

- 素材は、**数日間の予定で、すべて合言葉なしで公開している**(ユーザーの判断)。「公開をやめて」と言われたら、元の一覧(`*-before.json` の控え)を R2 へ戻す。投稿されたものは元々公開にならない。
- 2Dの顔は、PSD(レイヤー名で役割を判定)から作る。閉じ目・口の形の絵が PSD に無い場合は、描画側が曲線や口の開きを作る。口の差分(`mouth__closed` と、`slight_open`・`a`・`wide_open`・`i`・`u`・`e`・`o`)があれば、その間をつないで動かす。
- 顔ウィンドウの「うなずく」「首を振る」は、盤面のコマには出ない(顔ウィンドウだけ)。
- カメラでの追従・他の参加者への反映・スマホでの表示は、手元の確認が少ない。変更するときは、可能な範囲で実機で確かめる。
