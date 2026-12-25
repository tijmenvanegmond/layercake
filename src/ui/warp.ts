// Bends a flat pixel strip (x = around the ring, y = outward) round the planet on the GPU: the strip is a tiny
// texture, and a fragment shader looks up, for every screen pixel, the strip pixel under it (nearest neighbour).
// Uploading the strip costs next to nothing, so animation frames are cheap. Falls back to a CPU lookup table
// when WebGL isn't available.
import type { Crop } from "./cam.ts";

/** Strip pixels per block, around the ring. */
export const TILE = 16;

const VS = `attribute vec2 a; uniform vec4 c; varying vec2 p; void main() { p = (c.xy + (a * vec2(0.5, -0.5) + 0.5) * c.zw) * 1000.0; gl_Position = vec4(a, 0.0, 1.0); }`;
const FS = `precision highp float;
uniform sampler2D s; uniform float n, W, H, r0, r1, k; varying vec2 p;
void main() {
  vec2 d = p - 500.0; float r = length(d);
  if (k > 0.0) r = k - r;
  if (r < r0 || r >= r1) discard;
  float x = mod((atan(d.y, d.x) / 6.28318530718 * n + n * 0.5 + 0.5) * ${TILE}.0, W);
  if (k > 0.0) { float t = floor(x / ${TILE}.0); x = t * ${TILE}.0 + (${TILE}.0 - 0.001 - (x - t * ${TILE}.0)); }
  float row = floor((r - r0) / ((r1 - r0) / H));
  vec4 c = texture2D(s, vec2((floor(x) + 0.5) / W, (H - 1.0 - row + 0.5) / H));
  if (c.a == 0.0) discard;
  gl_FragColor = vec4(c.rgb * c.a, c.a);
}`;

export interface Warp {
  draw(strip: Uint8Array | Uint8ClampedArray, n: number, rows: number): void;
  /** The whole picture's size, and the part of it the canvas shows (all of it when left out, or drawn on the CPU). */
  resize(size: number, crop?: Crop): void; crops: boolean }
/** Inside-out rings (ring habitats): radius r is drawn at inv - r, so the ground faces in. 0 = a planet. Set by the view. */
export const warpGeo = { inv: 0 };

/** A warp onto `canvas` for the ring band r0..r1 (in the 1000-unit view). */
export function makeWarp(canvas: HTMLCanvasElement, r0: number, r1: number): Warp {
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return cpuWarp(canvas, r0, r1);
  const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return cpuWarp(canvas, r0, r1);
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const u = (name: string) => gl.getUniformLocation(prog, name);
  gl.uniform1f(u("r0"), r0); gl.uniform1f(u("r1"), r1);
  return {
    crops: true,
    resize(size, c = { x: 0, y: 0, w: size, h: size }) {
      if (canvas.width !== c.w) canvas.width = c.w;
      if (canvas.height !== c.h) canvas.height = c.h;
      gl.viewport(0, 0, c.w, c.h);
      gl.uniform4f(u("c"), c.x / size, c.y / size, c.w / size, c.h / size);
    },
    draw(strip, n, rows) {
      const W = n * TILE;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, strip instanceof Uint8Array ? strip : new Uint8Array(strip.buffer, strip.byteOffset, strip.length));
      gl.uniform1f(u("n"), n); gl.uniform1f(u("W"), W); gl.uniform1f(u("H"), rows); gl.uniform1f(u("k"), warpGeo.inv);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}

/** The same, on the CPU: a lookup table from screen pixels to strip pixels, built once per size and ring. */
function cpuWarp(canvas: HTMLCanvasElement, r0: number, r1: number): Warp {
  let size = 0, lut: { n: number; rows: number; inv: number; dst: Uint32Array; src: Uint32Array } | null = null, img: ImageData | null = null;
  const g = canvas.getContext("2d")!;
  return {
    crops: false, // its lookup table would have to be made again at every pan
    resize(s) { s = Math.min(s, 1000); if (size !== s) { size = s; canvas.width = s; canvas.height = s; lut = null; img = g.createImageData(s, s); } },
    draw(strip, n, rows) {
      if (!img) return;
      if (!lut || lut.n !== n || lut.rows !== rows || lut.inv !== warpGeo.inv) {
        const W = n * TILE, k = size / 1000, dst: number[] = [], src: number[] = [];
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
          const dx = (x + 0.5) / k - 500, dy = (y + 0.5) / k - 500, r = warpGeo.inv ? warpGeo.inv - Math.hypot(dx, dy) : Math.hypot(dx, dy);
          if (r < r0 || r >= r1) continue;
          let th = ((Math.atan2(dy, dx) / (2 * Math.PI)) * n + n / 2 + 0.5) * TILE; th = ((th % W) + W) % W;
          if (warpGeo.inv) { const t = Math.floor(th / TILE); th = t * TILE + (TILE - 0.001 - (th - t * TILE)); }
          dst.push(y * size + x); src.push((rows - 1 - Math.min(rows - 1, (((r - r0) / (r1 - r0)) * rows) | 0)) * W + Math.min(W - 1, th | 0));
        }
        lut = { n, rows, inv: warpGeo.inv, dst: Uint32Array.from(dst), src: Uint32Array.from(src) };
      }
      const out = new Uint32Array(img.data.buffer), s32 = new Uint32Array(strip.buffer, strip.byteOffset, strip.length >> 2);
      out.fill(0);
      for (let k = 0; k < lut.dst.length; k++) out[lut.dst[k]] = s32[lut.src[k]];
      g.putImageData(img, 0, 0);
    },
  };
}
