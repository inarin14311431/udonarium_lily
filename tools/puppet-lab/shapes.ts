// 試験ページの「多視点形状(KF1)」欄。形状キーの JSON の照合と適用、9方向・走査、制御点と検査用の三角形の重ね描き。
// 計算は src/app/class/model/puppet-shape.ts。この欄の設定は「.p2d を書き出す」で config.lab に入り、ユドナリウム本体でも同じ動きになる。
import { FaceMotion } from '../../src/app/class/model/face-motion';
import { Puppet, PuppetLabSettings } from '../../src/app/class/model/puppet-format';
import { HAIR_WEIGHTS, PuppetRenderer } from '../../src/app/class/model/puppet-renderer';
import { parseShapeKeys } from '../../src/app/class/model/puppet-shape';
import { reportCsv, reportText, runE10 } from './e10';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const checked = (id: string) => ($(id) as HTMLInputElement).checked;
const value = (id: string) => Number(($(id) as HTMLInputElement).value);
// 耳と髪の調整(E8.1・E8.2)。設定の JSON の項目と、つまみの id。E8.2 の項目が無い JSON(E8.1 で保存)は、その項目を今のままにする
const TUNING: [string, string][] = [['earMode', 'kf1ear'], ['earKeep', 'kf1earkeep'], ['earLeast', 'kf1earleast'],
  ['root', 'kf1wroot'], ['front', 'kf1wfront'], ['side', 'kf1wside'], ['back', 'kf1wback'], ['shoulder', 'kf1wshoulder'],
  ['earDepth', 'kf1eardepth'], ['earLock', 'kf1earlock'], ['backDepth', 'kf1backdepth'], ['seamReach', 'kf1seamreach'], ['hairStick', 'kf1hairstick'], ['hairFeature', 'kf1hairfeature'], ['earNear', 'kf1earnear']];
const FLAGS: [string, string][] = [['hairFollow', 'kf1follow'], ['earFar', 'kf1earfar'], ['seams', 'kf1seams'], ['hairEar', 'kf1hairear']];

// おすすめ設定(カンナ R4 で、9 つの角度とも折れが出ず、髪と耳が頭から離れにくかった値)と、すべて切ったときの値(試験ページの初期値)
const RECOMMENDED: any = { format: 'p2d-shape-tuning', version: 1, hairFollow: true, earFar: true, seams: true, hairEar: true,
  earMode: 3, earKeep: 0.7, earLeast: 0.75, root: 1, front: 0.95, side: 0.8, back: 0.45, shoulder: 0.1,
  earDepth: 1.5, earLock: 0, backDepth: 0.6, seamReach: 60, hairStick: 0.6, hairFeature: 0.85, earNear: 0.5 };
const PLAIN: any = { format: 'p2d-shape-tuning', version: 1, hairFollow: false, earFar: false, seams: false, hairEar: false,
  earMode: 0, earKeep: 0.7, earLeast: 0.6, root: 1, front: 0.95, side: 0.8, back: 0.45, shoulder: 0.1,
  earDepth: 1, earLock: 0, backDepth: 1, seamReach: 60, hairStick: 0, hairFeature: 0, earNear: 0 };

// 耳と髪の調整の JSON か
export function isShapeTuning(source: any): boolean { return source?.format === 'p2d-shape-tuning'; }

export interface ShapeHost {
  setAngle(yaw: number, pitch: number): void; // エンジンの角度(度。pitch 正は下)になるよう、つまみを動かす
  message(text: string): void;
  download(blob: Blob, name: string): void;
  refresh(): void; // 研究欄の切り替えを描画器へ渡し直す
  depth(source: any): void; // 固有の奥行きを、並べて比べる描画器にも渡す
}

// このキャラの奥行き(E10)の JSON か
export function isDepthProfile(source: any): boolean { return source?.format === 'p2d-depth'; }

// 形状キーの JSON か
export function isShapeKeys(source: any): boolean {
  return typeof source?.schema === 'string' && /kf1\//.test(source.schema) || source?.format === 'p2d-shapes';
}

// ファイルの SHA-256(16進)
export async function sha256(data: ArrayBuffer): Promise<string> {
  let digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

export class ShapeStudy {
  private renderer: PuppetRenderer = null;
  private puppet: Puppet = null;
  private source: any = null; // 最後に選んだ形状キーの JSON(同じ PSD を開き直したときに使い直す)
  private triangles: { group: string, ids: string[] }[] = [];
  private notes = '';
  private scanStart = 0;
  private asked = { yaw: 0, pitch: 0 }; // つまみ・動きで頼んだ角度(可動範囲の制限をかける前)
  private report: any = null;

  constructor(private host: ShapeHost) {
    $('kf1only').onchange = () => this.host.refresh();
    $('kf1mode').onchange = () => { if (this.mode === '2') this.needDepth(); this.host.refresh(); };
    for (let id of ['compare', 'comparemode']) $(id).addEventListener('change', () => { if (checked('compare') && ($('comparemode') as HTMLSelectElement).value === 'e10') this.needDepth(); });
    $('depthmake').onclick = () => { if (this.makeDepth()) this.host.message('奥行きを求めました。「動かし方」で「形状キー＋このキャラの奥行き」を選ぶと使います'); };
    $('depthsave').onclick = () => {
      let profile = this.renderer?.depthProfile;
      if (!profile) { this.host.message('保存する奥行きがありません。先に「奥行きを求め直す」を押してください'); return; }
      this.host.download(new Blob([JSON.stringify(profile, null, 1)], { type: 'application/json' }), 'p2d-depth.json');
    };
    $('depthload').onclick = () => $('depthfile').click();
    ($('depthfile') as HTMLInputElement).onchange = async () => {
      let file = ($('depthfile') as HTMLInputElement).files[0];
      if (!file) return;
      try { this.loadDepth(JSON.parse(await file.text())); } catch (e) { this.host.message(`${file.name} を読めませんでした: ${(e as Error).message}`); }
      ($('depthfile') as HTMLInputElement).value = '';
    };
    $('e10run').onclick = () => this.measure();
    $('e10json').onclick = () => this.host.download(new Blob([JSON.stringify(this.report, null, 1)], { type: 'application/json' }), 'e10-report.json');
    $('e10csv').onclick = () => this.host.download(new Blob(['\ufeff' + reportCsv(this.report)], { type: 'text/csv' }), 'e10-report.csv');
    $('kf1hair').oninput = () => { $('kf1hairvalue').textContent = ($('kf1hair') as HTMLInputElement).value; this.host.refresh(); };
    $('kf1scan').onchange = () => { this.scanStart = performance.now(); if (($('kf1scan') as HTMLSelectElement).value) this.freeLimit(); };
    for (let pitch of [10, 0, -10]) for (let yaw of [-20, 0, 20]) {
      let button = document.createElement('button');
      button.textContent = `${pitch ? (0 < pitch ? '上' : '下') : ''}${yaw ? (0 < yaw ? '右' : '左') : ''}` || '正面';
      button.title = `左右 ${yaw}°・上下 ${pitch}°(形状キーの角度。上が正)`;
      button.onclick = () => { this.freeLimit(); this.host.setAngle(yaw, -pitch); };
      $('kf1dirs').append(button);
    }
    for (let [, id] of TUNING) $(id).oninput = $(id).onchange = () => this.changed(id);
    for (let [, id] of FLAGS) $(id).onchange = () => this.host.refresh();
    $('kf1hide').onchange = () => this.host.refresh();
    $('recommend').onclick = () => this.recommend();
    $('plain').onclick = () => {
      ($('kf1mode') as HTMLSelectElement).value = '0';
      this.setControls(PLAIN, 0);
      this.host.message('すべて切りました(標準の動き)');
      this.host.refresh();
    };
    $('kf1save').onclick = () => this.host.download(new Blob([JSON.stringify(this.tuning(), null, 2)], { type: 'application/json' }), 'kf1-tuning.json');
    $('kf1load').onclick = () => $('kf1loadfile').click();
    ($('kf1loadfile') as HTMLInputElement).onchange = async () => {
      let file = ($('kf1loadfile') as HTMLInputElement).files[0];
      if (!file) return;
      try { this.loadTuning(JSON.parse(await file.text())); } catch (e) { this.host.message(`${file.name} を読めませんでした: ${(e as Error).message}`); }
      ($('kf1loadfile') as HTMLInputElement).value = '';
    };
  }

  private get mode(): string { return ($('kf1mode') as HTMLSelectElement).value; }

  // ---- このキャラの奥行き(E10) ----

  // まだ無ければ求める。形状キーが無いときは、何もしない(理由は「いまの動かし方」に出る)
  private needDepth() { if (this.renderer?.shapeKeys && !this.renderer.depthProfile) this.makeDepth(); }

  private makeDepth(): boolean {
    let found = this.renderer?.estimateDepth();
    if (!found) { this.host.message('奥行きは、形状キーの JSON から求めます。形状キーのある絵を開いてください'); return false; }
    this.useDepth(found.profile, `求めた奥行き: 点 ${found.profile.points.length}、奥行きだけで動かしたときの、角度ごとの絵とのずれ 平均 ${found.rms.toFixed(1)}px(残ったずれは、角度ごとの補正で埋めます)`);
    return true;
  }

  // 保存した奥行きを読む。合わなければ使わず、理由を出す
  loadDepth(source: any) {
    if (!this.renderer) { this.host.message('奥行きの JSON は、先に PSD か .p2d を開いてから読み込んでください'); return; }
    let error = this.useDepth(source, '読み込んだ奥行きを使います');
    this.host.message(error ? `奥行きの JSON を使えません: ${error}` : '奥行きを読み込みました');
  }

  private useDepth(source: any, note: string): string {
    let error = this.renderer.setDepthProfile(source);
    if (error) delete this.puppet.header.depth;
    else this.puppet.header.depth = source;
    this.host.depth(error ? null : source);
    $('depthstatus').textContent = error ? `使えません: ${error}` : note;
    this.host.refresh();
    return error;
  }

  // A・B・C を、いまの髪と耳の設定のまま測る
  private async measure() {
    if (!this.puppet) { this.host.message('先に PSD か .p2d を開いてください'); return; }
    let button = $('e10run') as HTMLButtonElement, { shapes, hybrid, only, hide, ...study } = this.switches;
    button.disabled = true;
    try {
      this.report = await runE10(this.puppet, study, text => $('e10out').textContent = text, value('e10step'));
      $('e10out').textContent = reportText(this.report);
      ($('e10json') as HTMLButtonElement).disabled = ($('e10csv') as HTMLButtonElement).disabled = false;
    } catch (e) {
      console.error(e);
      $('e10out').textContent = '測れませんでした: ' + (e as Error).message;
    } finally { button.disabled = false; }
  }

  // いまの動かし方と角度(頼んだ角度と、可動範囲の制限をかけた実際の角度)
  private showUsed() {
    let { asked, used, reason } = this.renderer.deformation, pose = this.renderer.pose;
    let names: any = { A: '標準', B: '形状キー', C: '形状キー＋このキャラの奥行き' }, angle = (yaw: number, pitch: number) => `左右 ${yaw.toFixed(1)}°・上下 ${pitch.toFixed(1)}°`;
    $('kf1used').textContent = `いまの動かし方: ${names[used]}` + (asked === used ? '' : `(${names[asked]} は使えません: ${reason})`)
      + ` ／ 頼んだ角度 ${angle(this.asked.yaw, this.asked.pitch)} → 実際の角度 ${angle(pose.yaw, -pose.pitch)}(上が正)`;
  }

  private drawDepth(context: CanvasRenderingContext2D, to: (x: number, y: number) => [number, number]) {
    let kind = ($('depthshow') as HTMLSelectElement).value, keys = this.renderer.shapeKeys;
    if (!kind || !keys || !this.renderer.depthProfile) return;
    let face = this.puppet.header.layers.find(layer => layer.role === 'face' && !layer.hidden), step = Math.max(6, Math.round(face.w / 40)), size = step * 0.8 * this.renderer.pose.scale, off = [0, 0], mesh = this.renderer.meshes.find(item => item.layer === face);
    for (let y = face.y + step / 2; y < face.y + face.h; y += step) for (let x = face.x + step / 2; x < face.x + face.w; x += step) {
      if (!mesh.visible(x, y)) continue;
      let { own, generic } = this.renderer.surfaceDepth(x, y), depth = kind === 'gap' ? (own - generic) / 0.3 : (own - 0.35) / 0.45, t = Math.min(1, Math.max(-1, depth));
      if (this.renderer.study.shapes) keys.move('face', x, y, off);
      let [px, py] = to(x + off[0], y + off[1]);
      context.fillStyle = 0 < t ? `rgba(230, 40, 40, ${0.08 + 0.7 * t})` : `rgba(40, 90, 230, ${0.08 - 0.7 * t})`;
      context.fillRect(px - size / 2, py - size / 2, size, size);
    }
  }

  private changed(id: string) {
    let output = $(id + 'value');
    if (output) output.textContent = ($(id) as HTMLInputElement).value;
    this.host.refresh();
  }

  // 耳と髪の調整(保存する形)
  tuning(): any {
    let out: any = { format: 'p2d-shape-tuning', version: 1 };
    for (let [name, id] of FLAGS) out[name] = checked(id);
    for (let [name, id] of TUNING) out[name] = value(id);
    return out;
  }

  // おすすめ設定にする。形状キーが無いと、髪と耳の設定は効かない
  recommend() {
    if (!this.renderer) { this.host.message('先に PSD か .p2d を開いてください'); return; }
    this.setControls(RECOMMENDED, 0);
    if (this.renderer.shapeKeys) {
      if (this.mode === '0') ($('kf1mode') as HTMLSelectElement).value = '1';
      this.host.message('おすすめ設定にしました。気になる角度があれば「確認」タブの「角度の格子を作る」で見てください');
    } else this.host.message('おすすめ設定にしましたが、形状キーが無いので、頭の向きは標準の動きのままです(髪と耳の設定は、形状キーがあるときに効きます)');
    this.host.refresh();
  }

  // .p2d に入れる設定(描く範囲・描かないレイヤーは研究用なので入れない)
  labSettings(): PuppetLabSettings {
    let now = this.switches;
    return {
      shapes: now.shapes, ...(now.hybrid ? { hybrid: true } : {}), shapeHair: now.shapeHair, earMode: now.earMode, earKeep: now.earKeep, earLeast: now.earLeast, earLock: now.earLock,
      earDepth: now.earDepth, earFar: now.earFar, earNear: now.earNear, hairFollow: now.hairFollow, hairWeights: { ...now.hairWeights },
      hairEar: now.hairEar, hairStick: now.hairStick, hairFeature: now.hairFeature, seams: now.seams, seamReach: now.seamReach, backDepth: now.backDepth,
    };
  }

  // .p2d に入っていた設定を、つまみに出す
  private loadLab(lab: PuppetLabSettings) {
    let weights: any = lab.hairWeights || {};
    this.setControls({ ...lab, earFar: !!lab.earFar, root: weights.root, front: weights.front, side: weights.side, back: weights.back, shoulder: weights.shoulder }, lab.shapeHair);
    if (typeof lab.shapes === 'boolean') ($('kf1mode') as HTMLSelectElement).value = !lab.shapes ? '0' : lab.hybrid ? '2' : '1';
  }

  // つまみに値を出す。数でない項目・無い項目は今のまま
  private setControls(source: any, shapeHair: number) {
    for (let [name, id] of TUNING) {
      let input = $(id) as HTMLInputElement, item = source[name];
      if (typeof item !== 'number' || !Number.isFinite(item)) continue;
      input.value = String(Math.min(Number(input.max ?? 3) || 3, Math.max(Number(input.min) || 0, item)));
      let output = $(id + 'value');
      if (output) output.textContent = input.value;
    }
    for (let [name, id] of FLAGS) if (typeof source[name] === 'boolean') ($(id) as HTMLInputElement).checked = source[name];
    if (typeof shapeHair === 'number' && Number.isFinite(shapeHair)) { ($('kf1hair') as HTMLInputElement).value = String(shapeHair); $('kf1hairvalue').textContent = String(shapeHair); }
  }

  // 保存した調整を読む。読めない項目は今のまま
  loadTuning(source: any) {
    if (!isShapeTuning(source) || source.version !== 1) { this.host.message('耳と髪の調整の JSON ではありません(format: p2d-shape-tuning、version 1)'); return; }
    this.setControls(source, null);
    this.host.message('耳と髪の調整を読み込みました');
    this.host.refresh();
  }

  // 研究欄で選んでいる切り替え(描画器の study に足す)
  get switches(): Partial<PuppetRenderer['study']> {
    return {
      shapes: this.mode !== '0', hybrid: this.mode === '2',
      shapeHair: Number(($('kf1hair') as HTMLInputElement).value),
      only: ($('kf1only') as HTMLSelectElement).value as PuppetRenderer['study']['only'],
      earMode: value('kf1ear'), earKeep: value('kf1earkeep'), earLeast: value('kf1earleast'), hairFollow: checked('kf1follow'),
      earFar: checked('kf1earfar') ? 1 : 0, earDepth: value('kf1eardepth'), earLock: value('kf1earlock'),
      backDepth: value('kf1backdepth'), hairEar: checked('kf1hairear'), hairStick: value('kf1hairstick'), hairFeature: value('kf1hairfeature'), earNear: value('kf1earnear'), seams: checked('kf1seams'), seamReach: value('kf1seamreach'), hide: ($('kf1hide') as HTMLSelectElement).value,
      hairWeights: { ...HAIR_WEIGHTS, root: value('kf1wroot'), front: value('kf1wfront'), side: value('kf1wside'), back: value('kf1wback'), shoulder: value('kf1wshoulder') },
    };
  }

  // 指定の角度ちょうどにするため、可動範囲の制限(端でゆっくり止まる)を外す
  private freeLimit() {
    let limit = $('uselimit') as HTMLInputElement;
    if (!limit.checked) return;
    limit.checked = false;
    limit.onchange(null);
  }

  // 選んだ形状キーの JSON を覚える(続けて開くファイルで照合する)
  select(source: any) { this.source = source; }

  // 新しいファイルを開いた。psd: PSD のファイルの SHA-256(.p2d なら '')
  opened(renderer: PuppetRenderer, puppet: Puppet, psd: string, manifest: string) {
    this.renderer = renderer;
    this.puppet = puppet;
    // 描かないレイヤーの選択肢(髪・耳)
    let hide = $('kf1hide') as HTMLSelectElement, kept = hide.value;
    hide.replaceChildren(new Option('(すべて描く)', ''));
    for (let layer of puppet.header.layers) if (!layer.hidden && /^(hair|ear)/.test(layer.role)) hide.append(new Option(layer.name, layer.name));
    hide.value = [...hide.options].some(option => option.value === kept) ? kept : '';
    if (puppet.header.shapes) this.notes = '.p2d に入っていた形状キーを使います(PSD との照合は、書き出したときに済んでいます)';
    else if (this.source) this.apply(this.source, psd, manifest);
    else this.notes = '';
    if (renderer.shapeKeys && this.mode === '0' && !puppet.header.shapes) ($('kf1mode') as HTMLSelectElement).value = '1';
    // .p2d に設定が入っていれば、それを出す(ユドナリウムでの動きと同じにする)
    let lab = puppet.header.config?.lab;
    if (lab) { this.loadLab(lab); this.notes += (this.notes ? ' / ' : '') + '.p2d に入っていた頭の向きの設定を使います'; }
    $('depthstatus').textContent = renderer.depthProfile ? '.p2d に入っていた奥行きを使います' : puppet.header.depth ? `.p2d の奥行きは使えません: ${renderer.setDepthProfile(puppet.header.depth)}` : 'まだ求めていません';
    if (this.mode === '2' && !puppet.header.depth) this.needDepth();
    this.report = null;
    ($('e10json') as HTMLButtonElement).disabled = ($('e10csv') as HTMLButtonElement).disabled = true;
    $('e10out').textContent = '';
    this.show();
    this.host.refresh();
  }

  // 形状キーの JSON を、開いている絵と照合して使う。合わなければ使わず、理由を出す
  apply(source: any, psd: string, manifest: string): boolean {
    this.source = source;
    this.triangles = (Array.isArray(source?.validationMeshes) ? source.validationMeshes : []).flatMap((mesh: any) =>
      (Array.isArray(mesh?.triangles) ? mesh.triangles : []).filter((ids: any) => Array.isArray(ids) && ids.length === 3 && ids.every((id: any) => typeof id === 'string'))
        .map((ids: string[]) => ({ group: String(mesh.group), ids: ids })));
    if (!this.renderer) { this.notes = '形状キーは、PSD を開いたときに照合します'; this.show(); return false; }
    let { width, height } = this.puppet.header;
    let { data, warnings, error } = parseShapeKeys(source, { width: width, height: height, psd: psd || undefined, manifest: manifest || undefined });
    delete this.puppet.header.shapes;
    delete this.puppet.header.depth;
    this.renderer.setShapeKeys(null);
    this.host.depth(null);
    $('depthstatus').textContent = 'まだ求めていません';
    if (!data) {
      this.notes = `使いません: ${error}(従来の変形のままです)`;
      ($('kf1mode') as HTMLSelectElement).value = '0';
    } else {
      this.puppet.header.shapes = data; // 比べる描画器と、書き出す .p2d にも入る
      this.renderer.setShapeKeys(data);
      this.notes = `${data.schema}: 制御点 ${data.points.length}、キー ${data.keys.length}(左右 ${data.yaws.join('/')}・上下 ${data.pitches.join('/')})${psd ? '、PSD の SHA-256 一致' : ''}`
        + (warnings.length ? ` / 注意: ${warnings.join(' / ')}` : '');
      ($('kf1mode') as HTMLSelectElement).value = '1';
    }
    this.show();
    this.host.refresh();
    return !!data;
  }

  private show() {
    $('kf1status').textContent = this.notes || (this.renderer?.shapeKeys ? '' : '形状キーなし。PSD・manifest.json・形状キーの JSON(schema が 〜-kf1/1)を一緒に選んでください');
  }

  // 走査: 左右と上下を別々の周期で動かし、全体をなめる。roll では首の傾きも足す
  drive(motion: FaceMotion, now: number) {
    let mode = ($('kf1scan') as HTMLSelectElement).value, pose = this.renderer?.pose;
    if (!mode || !pose) return;
    let t = (now - this.scanStart) / 1000;
    motion.headYaw = 20 * Math.sin(t * Math.PI * 2 / 6) / pose.yawMax * 30;
    motion.headPitch = -10 * Math.sin(t * Math.PI * 2 / 2.3) / pose.pitchMax * 20;
    if (mode === 'roll') motion.headRoll = 10 * Math.sin(t * Math.PI * 2 / 3.7);
  }

  // 頼まれた角度を覚える(画面に出す用)
  note(motion: FaceMotion) {
    let pose = this.renderer?.pose;
    if (pose) this.asked = { yaw: motion.headYaw / 30 * pose.yawMax, pitch: -motion.headPitch / 20 * pose.pitchMax };
  }

  // 重ね描きと、いまの状態の表示
  draw(context: CanvasRenderingContext2D) {
    if (this.renderer && checked('chestshow')) {
      // 体の呼吸(E9)の胸の範囲と、肩(上の線)・腰(下の線。ここから下は動かさない)
      let pose = this.renderer.pose, ratio = window.devicePixelRatio || 1, guide = this.renderer.chestGuide;
      let at = (x: number, y: number): [number, number] => [pose.x + x * pose.scale, pose.y + y * pose.scale];
      context.strokeStyle = '#ff8800'; context.lineWidth = 1.5 * ratio;
      for (let [x, y] of guide.centers) { context.beginPath(); context.arc(...at(x, y), guide.r * pose.scale, 0, Math.PI * 2); context.stroke(); }
      for (let y of [guide.shoulder, guide.waist]) { context.beginPath(); context.moveTo(0, at(0, y)[1]); context.lineTo(context.canvas.width, at(0, y)[1]); context.stroke(); }
    }
    if (this.renderer) this.showUsed();
    let keys = this.renderer?.shapeKeys;
    if (!keys) { $('kf1now').textContent = ''; return; }
    let pose = this.renderer.pose, ratio = window.devicePixelRatio || 1, on = this.renderer.study.shapes;
    let data = keys.data, names = (index: number) => `左右${data.keys[index].yaw}・上下${data.keys[index].pitch}`;
    $('kf1now').textContent = `${on ? '適用中' : '使っていません(現行の変形)'} — エンジン 左右 ${pose.yaw.toFixed(1)}°・上下 ${(-pose.pitch).toFixed(1)}°(上が正)`
      + ` → キーの角度 左右 ${keys.yaw.toFixed(1)}°・上下 ${keys.pitch.toFixed(1)}° / `
      + keys.weights.filter(item => 0.0005 < item.weight).map(item => `${names(item.key)} ${Math.round(item.weight * 1000) / 10}%`).join('、');
    let to = (x: number, y: number): [number, number] => [pose.x + x * pose.scale, pose.y + y * pose.scale];
    this.drawDepth(context, to);
    let now = keys.targetsNow(), index = new Map(data.points.map((point, i) => [point.id, i]));
    if (checked('kf1tris')) {
      let flipped = 0;
      for (let { ids } of this.triangles) {
        let found = ids.map(id => index.get(id));
        if (found.some(i => i === undefined)) continue;
        let area = (list: [number, number][]) => (list[1][0] - list[0][0]) * (list[2][1] - list[0][1]) - (list[2][0] - list[0][0]) * (list[1][1] - list[0][1]);
        let before = area(found.map(i => data.points[i].source)), after = area(found.map(i => now[i]));
        let bad = before * after <= 0;
        if (bad) flipped++;
        context.strokeStyle = bad ? '#ff2020' : 'rgba(0, 200, 120, .85)';
        context.fillStyle = bad ? 'rgba(255, 0, 0, .3)' : 'rgba(0, 200, 120, .08)';
        context.lineWidth = 1.2 * ratio;
        context.beginPath();
        found.forEach((i, k) => k ? context.lineTo(...to(...now[i])) : context.moveTo(...to(...now[i])));
        context.closePath(); context.fill(); context.stroke();
      }
      $('kf1now').textContent += ` / 検査用の三角形 ${this.triangles.length}、裏返り ${flipped}`;
    }
    if (checked('kf1weights') && on) {
      for (let { x, y, w } of this.renderer.hairWeightPoints(10)) {
        context.fillStyle = `hsla(${Math.round(240 * (1 - Math.min(1, Math.max(0, w))))}, 90%, 50%, .75)`;
        context.fillRect(...to(x - 3, y - 3), 6 * pose.scale + ratio, 6 * pose.scale + ratio);
      }
    }
    if (checked('kf1seamshow') && on) {
      context.strokeStyle = '#ff00ff'; context.lineWidth = 2 * ratio;
      for (let [x0, y0, x1, y1] of this.renderer.seamsNow()) {
        context.beginPath(); context.moveTo(...to(x0, y0)); context.lineTo(...to(x1, y1)); context.stroke();
      }
    }
    if (checked('kf1holes') && on) {
      let { total, holes } = this.renderer.holeProbe($('stage') as HTMLCanvasElement);
      context.fillStyle = '#ff0000';
      for (let hole of holes) context.fillRect(...to(hole.x - 3, hole.y - 3), 6 * pose.scale + ratio, 6 * pose.scale + ratio);
      $('kf1now').textContent += ` / 髪の芯の点 ${total} のうち、透けている点 ${holes.length}`;
    }
    if (checked('kf1roots') && on) {
      for (let { roots, now, guessed } of this.renderer.earRoots) roots.forEach((root, i) => {
        let from = to(root[0], root[1]), at = to(now[i][0], now[i][1]), r = 6 * ratio;
        context.strokeStyle = '#00d0ff'; context.lineWidth = 1.5 * ratio;
        context.beginPath(); context.moveTo(...from); context.lineTo(...at); context.stroke();
        context.beginPath(); context.moveTo(at[0], at[1] - r); context.lineTo(at[0] + r, at[1]); context.lineTo(at[0], at[1] + r); context.lineTo(at[0] - r, at[1]); context.closePath();
        context.fillStyle = '#00d0ff';
        if (guessed) { context.fillStyle = '#ffffff'; context.fill(); context.stroke(); } else context.fill();
      });
    }
    if (checked('kf1points')) {
      data.points.forEach((point, i) => {
        let from = to(point.source[0] * keys.scale, point.source[1] * keys.scale), at = to(...now[i]);
        let color = point.group === 'neck' ? '#ffb000' : point.group.startsWith('ear') ? '#b06bff' : '#ff3a6e';
        context.strokeStyle = color; context.lineWidth = 1.2 * ratio;
        context.beginPath(); context.moveTo(...from); context.lineTo(...at); context.stroke();
        context.beginPath(); context.arc(...from, 3.5 * ratio, 0, Math.PI * 2); context.stroke();
        context.fillStyle = color;
        context.beginPath(); context.arc(...at, (point.fixed ? 5 : 4) * ratio, 0, Math.PI * 2); context.fill();
      });
    }
  }
}
