// 2Dの顔を描くための、小さな WebGL2 の土台。格子状の網目に絵を貼り、頂点を動かして描く。
// WebGL の文脈は1つだけ作って全部の顔ウィンドウで共有し、描いた結果を各ウィンドウの 2D キャンバスへ写す。
import { PuppetBlend } from './puppet-format';

// 網目。頂点の位置は描くたびに変形して入れ直す
export class Mesh {
  readonly base: Float32Array;  // 変形前の位置(x, y の並び。キャンバス座標)
  readonly moved: Float32Array; // 変形後
  readonly uv: Float32Array;
  readonly index: Uint16Array;

  constructor(x: number, y: number, w: number, h: number, readonly columns: number, readonly rows: number) {
    let count = (columns + 1) * (rows + 1);
    this.base = new Float32Array(count * 2);
    this.moved = new Float32Array(count * 2);
    this.uv = new Float32Array(count * 2);
    this.index = new Uint16Array(columns * rows * 6);
    for (let row = 0, i = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++, i += 2) {
        this.uv[i] = column / columns;
        this.uv[i + 1] = row / rows;
        this.base[i] = x + w * column / columns;
        this.base[i + 1] = y + h * row / rows;
      }
    }
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i += 6) {
        let a = row * (columns + 1) + column, b = a + columns + 1;
        this.index.set([a, b, a + 1, a + 1, b, b + 1], i);
      }
    }
  }

  // warp は、点(x, y)の移動先を out に入れる
  deform(warp: (x: number, y: number, out: number[]) => void) {
    let out = [0, 0];
    for (let i = 0; i < this.base.length; i += 2) {
      warp(this.base[i], this.base[i + 1], out);
      this.moved[i] = out[0];
      this.moved[i + 1] = out[1];
    }
  }
}

const VERTEX = `#version 300 es
in vec2 position;
in vec2 uv;
in vec2 rest;        // 変形前の位置
uniform vec4 windowBox; // 見せる範囲の絵の置き場所(x, y, 幅, 高さ)
uniform vec4 view; // x' = x * view.x + view.z, y' = y * view.y + view.w
out vec2 coord;
out vec2 windowCoord;
void main() {
  coord = uv;
  windowCoord = (rest - windowBox.xy) / windowBox.zw;
  gl_Position = vec4(position * view.xy + view.zw, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec2 coord;
in vec2 windowCoord;
uniform sampler2D image;
uniform sampler2D windowImage; // 見せる範囲(透明度が濃さ)
uniform float windowed;
uniform float opacity;
uniform float cut; // これより薄い画素は捨てる(切り抜きの型を作るとき)
out vec4 color;
void main() {
  vec4 texel = texture(image, coord);
  if (0.5 < windowed) {
    vec2 inside = step(vec2(0.0), windowCoord) * step(windowCoord, vec2(1.0));
    texel *= texture(windowImage, windowCoord).a * inside.x * inside.y;
  }
  if (texel.a < cut) discard;
  color = texel * opacity;
}`;

// 2枚の絵を、同じ網目の上で混ぜる(視点別素材)。絵の範囲の外は透明
const MIX_VERTEX = `#version 300 es
in vec2 position;
in vec2 uvA;
in vec2 uvB;
uniform vec4 view;
out vec2 coordA;
out vec2 coordB;
void main() {
  coordA = uvA;
  coordB = uvB;
  gl_Position = vec4(position * view.xy + view.zw, 0.0, 1.0);
}`;

const MIX_FRAGMENT = `#version 300 es
precision highp float;
in vec2 coordA;
in vec2 coordB;
uniform sampler2D imageA;
uniform sampler2D imageB;
uniform vec2 amounts;
out vec4 color;
vec4 read(sampler2D image, vec2 coord) {
  vec4 texel = texture(image, coord);
  vec2 inside = step(vec2(0.0), coord) * step(coord, vec2(1.0));
  return texel * inside.x * inside.y;
}
void main() {
  color = read(imageA, coordA) * amounts.x + read(imageB, coordB) * amounts.y;
}`;

// 口の差分を、同じ網目の上で最大4枚まで混ぜる。絵の中の位置は、絵ごとに違う
const BLEND_VERTEX = `#version 300 es
in vec2 position;
in vec4 uvAB;
in vec4 uvCD;
in vec4 amount;
uniform vec4 view;
out vec4 coordAB;
out vec4 coordCD;
out vec4 amounts;
void main() {
  amounts = amount;
  coordAB = uvAB;
  coordCD = uvCD;
  gl_Position = vec4(position * view.xy + view.zw, 0.0, 1.0);
}`;

const BLEND_FRAGMENT = `#version 300 es
precision highp float;
in vec4 coordAB;
in vec4 coordCD;
in vec4 amounts;
uniform sampler2D images[4];
out vec4 color;
vec4 read(sampler2D image, vec2 coord) {
  vec4 texel = texture(image, coord);
  vec2 inside = step(vec2(0.0), coord) * step(coord, vec2(1.0));
  return texel * inside.x * inside.y;
}
void main() {
  color = read(images[0], coordAB.xy) * amounts.x + read(images[1], coordAB.zw) * amounts.y
    + read(images[2], coordCD.xy) * amounts.z + read(images[3], coordCD.zw) * amounts.w;
}`;

// 見せる範囲。dx, dy は、絵だけが範囲に対して動いた量(瞳の移動など)。at は、網目の点ごとに、範囲のどこを見るかを決めるとき(瞳の変形)
export interface PuppetWindow { texture: WebGLTexture; x: number; y: number; w: number; h: number; dx?: number; dy?: number; at?: Float32Array; }

export class PuppetGL {
  private static _instance: PuppetGL;
  static get instance(): PuppetGL {
    if (!PuppetGL._instance) PuppetGL._instance = new PuppetGL();
    return PuppetGL._instance;
  }

  readonly canvas = document.createElement('canvas');
  gl: WebGL2RenderingContext = null;
  generation = 0; // 文脈が作り直されたら増える(絵の入れ直しが必要)

  private program: WebGLProgram;
  private buffers: { position: WebGLBuffer, uv: WebGLBuffer, rest: WebGLBuffer, amount: WebGLBuffer, index: WebGLBuffer };
  private attributes: { position: number, uv: number, rest: number };
  private white: WebGLTexture;
  private mixer: { program: WebGLProgram, position: number, uvA: number, uvB: number, view: WebGLUniformLocation, imageA: WebGLUniformLocation, imageB: WebGLUniformLocation, amounts: WebGLUniformLocation };
  private blender: { program: WebGLProgram, position: number, uvAB: number, uvCD: number, amount: number, view: WebGLUniformLocation, images: WebGLUniformLocation };
  private view = [1, 1, 0, 0];
  private uniforms: { view: WebGLUniformLocation, opacity: WebGLUniformLocation, cut: WebGLUniformLocation, windowed: WebGLUniformLocation, windowBox: WebGLUniformLocation, windowImage: WebGLUniformLocation };

  private constructor() {
    this.canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); this.gl = null; });
    this.canvas.addEventListener('webglcontextrestored', () => this.setup());
    this.setup();
  }

  private setup() {
    let gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, stencil: true });
    if (!gl) return;
    let shader = (type: number, source: string) => {
      let item = gl.createShader(type);
      gl.shaderSource(item, source);
      gl.compileShader(item);
      if (!gl.getShaderParameter(item, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(item));
      return item;
    };
    let link = (vertex: string, fragment: string) => {
      let item = gl.createProgram();
      gl.attachShader(item, shader(gl.VERTEX_SHADER, vertex));
      gl.attachShader(item, shader(gl.FRAGMENT_SHADER, fragment));
      gl.linkProgram(item);
      return item;
    };
    let program = link(VERTEX, FRAGMENT), mix = link(MIX_VERTEX, MIX_FRAGMENT);
    this.mixer = {
      program: mix, position: gl.getAttribLocation(mix, 'position'), uvA: gl.getAttribLocation(mix, 'uvA'), uvB: gl.getAttribLocation(mix, 'uvB'),
      view: gl.getUniformLocation(mix, 'view'), imageA: gl.getUniformLocation(mix, 'imageA'), imageB: gl.getUniformLocation(mix, 'imageB'),
      amounts: gl.getUniformLocation(mix, 'amounts'),
    };
    let blend = link(BLEND_VERTEX, BLEND_FRAGMENT);
    this.blender = {
      program: blend, position: gl.getAttribLocation(blend, 'position'), uvAB: gl.getAttribLocation(blend, 'uvAB'), uvCD: gl.getAttribLocation(blend, 'uvCD'), amount: gl.getAttribLocation(blend, 'amount'),
      view: gl.getUniformLocation(blend, 'view'), images: gl.getUniformLocation(blend, 'images'),
    };
    this.program = program;
    this.buffers = { position: gl.createBuffer(), uv: gl.createBuffer(), rest: gl.createBuffer(), amount: gl.createBuffer(), index: gl.createBuffer() };
    this.attributes = { position: gl.getAttribLocation(program, 'position'), uv: gl.getAttribLocation(program, 'uv'), rest: gl.getAttribLocation(program, 'rest') };
    this.uniforms = {
      view: gl.getUniformLocation(program, 'view'),
      opacity: gl.getUniformLocation(program, 'opacity'),
      cut: gl.getUniformLocation(program, 'cut'),
      windowed: gl.getUniformLocation(program, 'windowed'),
      windowBox: gl.getUniformLocation(program, 'windowBox'),
      windowImage: gl.getUniformLocation(program, 'windowImage'),
    };
    this.gl = gl;
    let white = document.createElement('canvas');
    white.width = white.height = 1;
    this.white = this.texture(white);
    this.generation++;
  }

  texture(source: ImageBitmap | HTMLCanvasElement): WebGLTexture {
    let gl = this.gl;
    // ImageBitmap を直接渡すと透明度の扱いがブラウザで変わるので、一度キャンバスに描いてから渡す
    let canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext('2d').drawImage(source, 0, 0);
    let texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  // width × height の範囲に描き始める。scale と x, y はキャンバス座標から画素への変換
  begin(width: number, height: number, scale: number, x: number, y: number) {
    let gl = this.gl;
    if (this.canvas.width < width) this.canvas.width = width;
    if (this.canvas.height < height) this.canvas.height = height;
    // 2D キャンバスへ写しやすいように、左上に寄せて描く
    gl.viewport(0, this.canvas.height - height, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.stencilMask(0xff);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniform1i(this.uniforms.windowImage, 1);
    gl.enable(gl.BLEND);
    gl.disable(gl.STENCIL_TEST);
    this.view = [2 * scale / width, -2 * scale / height, 2 * x / width - 1, 1 - 2 * y / height];
    gl.uniform4fv(this.uniforms.view, this.view);
  }

  draw(mesh: Mesh, texture: WebGLTexture, blend: PuppetBlend, opacity = 1, cut = 0, window: PuppetWindow = null) {
    let gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, window?.texture || this.white);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(this.uniforms.windowed, window ? 1 : 0);
    gl.uniform4f(this.uniforms.windowBox, (window?.x || 0) - (window?.dx || 0), (window?.y || 0) - (window?.dy || 0), window?.w || 1, window?.h || 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.rest);
    gl.bufferData(gl.ARRAY_BUFFER, window?.at || mesh.base, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(this.attributes.rest);
    gl.vertexAttribPointer(this.attributes.rest, 2, gl.FLOAT, false, 0, 0);
    // 絵は「透明度を掛けた色」で持っている。乗算などは下の透明度を変えない
    if (blend === 'multiply') gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    else if (blend === 'add') gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    else if (blend === 'screen') gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ZERO, gl.ONE);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1f(this.uniforms.opacity, opacity);
    gl.uniform1f(this.uniforms.cut, cut);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.position);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.moved, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(this.attributes.position);
    gl.vertexAttribPointer(this.attributes.position, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.uv);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.uv, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(this.attributes.uv);
    gl.vertexAttribPointer(this.attributes.uv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers.index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STREAM_DRAW);
    gl.drawElements(gl.TRIANGLES, mesh.index.length, gl.UNSIGNED_SHORT, 0);
  }

  // 絵 a と b を、それぞれの濃さで混ぜて描く。uvA・uvB は、網目の点ごとの、絵の中の位置
  drawMix(mesh: Mesh, a: WebGLTexture, uvA: Float32Array, amountA: number, b: WebGLTexture, uvB: Float32Array, amountB: number) {
    let gl = this.gl, mixer = this.mixer;
    gl.useProgram(mixer.program);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform4fv(mixer.view, this.view);
    gl.uniform1i(mixer.imageA, 0);
    gl.uniform1i(mixer.imageB, 1);
    gl.uniform2f(mixer.amounts, amountA, amountB);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, b);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, a);
    for (let [buffer, data, attribute] of [[this.buffers.position, mesh.moved, mixer.position], [this.buffers.uv, uvA, mixer.uvA], [this.buffers.rest, uvB, mixer.uvB]] as [WebGLBuffer, Float32Array, number][]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers.index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STREAM_DRAW);
    gl.drawElements(gl.TRIANGLES, mesh.index.length, gl.UNSIGNED_SHORT, 0);
    gl.useProgram(this.program);
  }

  // 絵を最大4枚、混ぜて描く。items の uv は、網目の点ごとの絵の中の位置、amount は点ごとの濃さ
  drawBlend(mesh: Mesh, items: { texture: WebGLTexture, uv: Float32Array, amount: Float32Array }[]) {
    let gl = this.gl, blender = this.blender, count = mesh.moved.length / 2;
    let pairs = [new Float32Array(count * 4), new Float32Array(count * 4)], amounts = new Float32Array(count * 4);
    items.slice(0, 4).forEach((item, index) => {
      let target = pairs[index >> 1], shift = (index & 1) * 2;
      for (let i = 0; i < count; i++) { target[i * 4 + shift] = item.uv[i * 2]; target[i * 4 + shift + 1] = item.uv[i * 2 + 1]; amounts[i * 4 + index] = item.amount[i]; }
    });
    gl.useProgram(blender.program);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform4fv(blender.view, this.view);
    gl.uniform1iv(blender.images, [0, 1, 2, 3]);
    for (let index = 3; 0 <= index; index--) {
      gl.activeTexture(gl.TEXTURE0 + index);
      gl.bindTexture(gl.TEXTURE_2D, items[index]?.texture || this.white);
    }
    for (let [buffer, data, attribute, size] of [[this.buffers.position, mesh.moved, blender.position, 2], [this.buffers.uv, pairs[0], blender.uvAB, 4], [this.buffers.rest, pairs[1], blender.uvCD, 4], [this.buffers.amount, amounts, blender.amount, 4]] as [WebGLBuffer, Float32Array, number, number][]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, size, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers.index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STREAM_DRAW);
    gl.drawElements(gl.TRIANGLES, mesh.index.length, gl.UNSIGNED_SHORT, 0);
    gl.useProgram(this.program);
  }

  // shape で描く形を、切り抜きの型(stencil の bit)に書く。inside を指定すると、その型の内側だけに書く
  mask(bit: number, inside: number, shape: () => void) {
    let gl = this.gl;
    gl.enable(gl.STENCIL_TEST);
    gl.colorMask(false, false, false, false);
    gl.stencilMask(bit);
    gl.stencilFunc(inside ? gl.EQUAL : gl.ALWAYS, bit | inside, inside);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    shape();
    gl.colorMask(true, true, true, true);
    gl.disable(gl.STENCIL_TEST);
  }

  // bit の型の内側だけに描く
  clipped(bit: number, paint: () => void) {
    let gl = this.gl;
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0);
    gl.stencilFunc(gl.EQUAL, bit, bit);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    paint();
    gl.disable(gl.STENCIL_TEST);
  }

  clearMasks() {
    this.gl.stencilMask(0xff);
    this.gl.clear(this.gl.STENCIL_BUFFER_BIT);
  }
}
