// 鹊楼 · 原生 WebGL 柔性算力小票（零依赖、离线可用、CSP 友好）
// 说明：overview 跑在本地 pageservice 的 CSP 沙箱里（script-src 'self'），
// 不能从 CDN 取 Three.js；603KB 的 three.min.js 也会打破 npm 包 <1MB 的硬线。
// 因此这里用原生 WebGL 手写渲染层，复用 receipt3d.mjs 的数据与 PNG 导出，
// 物理内核同为 Verlet 粒子约束：顶部整行固定、下半段柔软、可拖拽弯曲折叠甩动。
import { el } from "./components.mjs";
import { buildReceiptModel, renderReceiptCanvas } from "./receipt3d.mjs";
import { playSound } from "./sound.mjs";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ─────────────────────────────────────────────────────────────
// 极简 mat4（列主序）：只需透视 + lookAt + 相乘，供顶点着色器用
// ─────────────────────────────────────────────────────────────
function m4Perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}
function m4LookAt(ex, ey, ez, cx, cy, cz, ux, uy, uz) {
  let zx = ex - cx, zy = ey - cy, zz = ez - cz;
  let zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
  let xx = uy * zz - uz * zy, xy = uz * zx - ux * zz, xz = ux * zy - uy * zx;
  let xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * ex + xy * ey + xz * ez), -(yx * ex + yy * ey + yz * ez), -(zx * ex + zy * ey + zz * ez), 1,
  ]);
}
function m4Mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}

// 着色器：顶点传法线，片元做兰伯特漫反射 + 轻微高光；热敏纸哑光而非塑料/金属
const VS = `
attribute vec3 aPos;
attribute vec2 aUV;
attribute vec3 aNormal;
uniform mat4 uVP;
uniform vec3 uLight;
varying vec2 vUV;
varying float vDiff;
varying float vSpec;
void main() {
  vUV = aUV;
  vec3 n = normalize(aNormal);
  vDiff = max(dot(n, uLight), 0.0);
  vec3 h = normalize(uLight + vec3(0.0, 0.0, 1.0));
  vSpec = pow(max(dot(n, h), 0.0), 20.0) * 0.10;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;
const FS = `
precision mediump float;
uniform sampler2D uTex;
uniform float uCyber;
varying vec2 vUV;
varying float vDiff;
varying float vSpec;
void main() {
  vec4 c = texture2D(uTex, vUV);
  float lit = 0.80 + 0.20 * vDiff;
  c.rgb = c.rgb * lit + vSpec * (1.0 - uCyber * 0.6);
  gl_FragColor = vec4(c.rgb, 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader compile");
  return s;
}
function makeProgram(gl) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "program link");
  return p;
}

// 复用 PNG 导出逻辑生成贴图画布：裁掉深色外框、等比缩放票纸、居中留白，
// 这样 3D 票面与导出的 PNG 完全一致，文字不会被拉伸变形。
function renderReceiptFace(model) {
  const src = renderReceiptCanvas(model);
  const SS = 2, CW = 360, CH = 900;
  const face = document.createElement("canvas");
  face.width = CW * SS; face.height = CH * SS;
  const g = face.getContext("2d");
  g.fillStyle = model.theme === "cyber" ? "#111827" : "#faf7f0";
  g.fillRect(0, 0, face.width, face.height);
  const sx = 28, sy = 28;                       // renderReceiptCanvas 的 px/py=14，按 2x 换算
  const sw = src.width - sx * 2, sh = src.height - sy * 2;
  const scale = Math.min(face.width / sw, face.height / sh);
  const dw = sw * scale, dh = sh * scale;
  g.drawImage(src, sx, sy, sw, sh, (face.width - dw) / 2, (face.height - dh) / 2, dw, dh);
  return face;
}

// 一次性注入本组件专用样式（CSP 允许 style-src 'unsafe-inline'），不改共享 app.css
function ensureStyle() {
  if (document.getElementById("rc-gl-style")) return;
  const st = document.createElement("style");
  st.id = "rc-gl-style";
  st.textContent = `
  .rc-gl-stage{position:relative;display:flex;flex-direction:column;align-items:center;
    padding:14px 12px 26px;border-radius:var(--r-md);
    background:radial-gradient(circle at 50% 0%,rgba(99,132,255,.1),transparent 68%),var(--card-2);
    border:1px solid var(--line);overflow:hidden}
  .rc-gl-canvas-wrap{position:relative;width:min(420px,100%);height:clamp(340px,50vh,500px);margin-top:-4px}
  .rc-gl-canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none;
    filter:drop-shadow(0 14px 11px rgba(0,0,0,.34));user-select:none}
  .rc-gl-canvas.grabbing{cursor:grabbing}
  .rc-gl-hint{position:absolute;left:12px;bottom:8px;right:12px;font:10px/1.6 var(--mono);
    color:var(--muted);pointer-events:none;text-align:center}
  .rc-gl-zoom{display:flex;align-items:center;gap:4px}
  .rc-gl-zoom button{min-width:28px;padding:5px 7px;font-size:14px}
  .rc-gl-readout{min-width:46px;text-align:center;font-variant-numeric:tabular-nums}
  @media print{
    body.printing-receipt-gl *{visibility:hidden!important}
    body.printing-receipt-gl .rc-print-img{visibility:visible!important;position:fixed!important;
      left:50%!important;top:24px!important;transform:translateX(-50%)!important;width:368px!important}
  }`;
  document.head.appendChild(st);
}

// ─────────────────────────────────────────────────────────────
// 挂载 / 原地更新。对外契约与旧版一致，view-overview 只改 import 路径即可。
// 后台轮询更新数据时只换纹理与按钮文案，绝不重建 WebGL 实例与物理状态，
// 保证正在进行的拖拽手感零打断。
// ─────────────────────────────────────────────────────────────
export function mountOrUpdate3DReceipt(container, props) {
  if (!container) return container;
  ensureStyle();
  let ctrl = container.__rcGLCtrl;
  const model = buildReceiptModel(props);

  if (!ctrl || !container.contains(ctrl.wrap)) {
    const wrap = el("section", "card receipt-card");
    const head = el("div", "card-head");
    const titleWrap = el("div", "rc-head-left");
    titleWrap.append(el("h2", "", "3D 柔性算力小票"), el("span", "mh-pill live", "WebGL · 真纸张物理"));

    const ctrls = el("div", "rc-top-ctrls");
    const scopeSeg = el("div", "seg");
    const periodSeg = el("div", "seg");
    const themeBtn = el("button", "mh-btn xs");
    themeBtn.type = "button";
    const zoomGroup = el("div", "rc-gl-zoom");
    const zoomOutBtn = el("button", "mh-btn xs", "−");
    const zoomReadout = el("span", "mh-pill rc-gl-readout", "100%");
    const zoomInBtn = el("button", "mh-btn xs", "+");
    const zoomResetBtn = el("button", "mh-btn xs", "复位");
    for (const b of [zoomOutBtn, zoomInBtn, zoomResetBtn]) b.type = "button";
    zoomGroup.append(zoomOutBtn, zoomReadout, zoomInBtn, zoomResetBtn);
    ctrls.append(scopeSeg, periodSeg, themeBtn, zoomGroup);
    head.append(titleWrap, ctrls);

    const stage = el("div", "rc-gl-stage");
    const slot = el("div", "rc-slot");
    slot.append(el("span", "rc-slot-led"), el("span", "rc-slot-lbl", "MAGPIE THERMAL · DRAG & FLICK"));
    const canvasWrap = el("div", "rc-gl-canvas-wrap");
    const canvas = el("canvas", "rc-gl-canvas");
    canvasWrap.append(canvas);
    const hint = el("div", "rc-gl-hint", "左键拖拽弯曲 · 松手甩动 · 滚轮/按钮缩放 · 顶部整行固定笔直");
    stage.append(slot, canvasWrap, hint);

    const acts = el("div", "rc-actions");
    const statusEl = el("span", "rc-status muted");
    const reprintBtn = el("button", "mh-btn ghost xs", "重新出纸");
    const copyBtn = el("button", "mh-btn primary xs", "复制 3D 图片");
    const saveBtn = el("button", "mh-btn xs", "保存清单 PNG");
    const printBtn = el("button", "mh-btn xs", "打印小票");
    for (const b of [reprintBtn, copyBtn, saveBtn, printBtn]) b.type = "button";
    acts.append(reprintBtn, copyBtn, saveBtn, printBtn);
    wrap.append(head, stage, acts, statusEl);
    container.replaceChildren(wrap);

    // ── WebGL 上下文与资源 ──
    // alpha:true + 透明清屏：让卡片渐变背景透出，drop-shadow 才能沿纸张真实轮廓投影，
    // 而不是给一个不透明黑矩形加阴影。
    const gl = canvas.getContext("webgl", {
      alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance",
    });
    if (!gl) {
      canvasWrap.replaceChildren(el("div", "empty-box", "当前环境不支持 WebGL，无法显示 3D 小票。"));
      return container;
    }
    const prog = makeProgram(gl);
    gl.useProgram(prog);
    const loc = {
      pos: gl.getAttribLocation(prog, "aPos"),
      uv: gl.getAttribLocation(prog, "aUV"),
      normal: gl.getAttribLocation(prog, "aNormal"),
      vp: gl.getUniformLocation(prog, "uVP"),
      light: gl.getUniformLocation(prog, "uLight"),
      tex: gl.getUniformLocation(prog, "uTex"),
      cyber: gl.getUniformLocation(prog, "uCyber"),
    };

    // ── 粒子网格（Verlet：位置 + 上一帧位置，不存速度）──
    const COLS = 9, ROWS = 28, N = COLS * ROWS;
    const PAPER_W = 3.6, PAPER_H = 9.0;
    const pos = new Float32Array(N * 3);
    const prev = new Float32Array(N * 3);
    const pin = new Uint8Array(N);
    const topY = new Float32Array(N);
    const normal = new Float32Array(N * 3);
    const uv = new Float32Array(N * 2);
    const idxArr = [];
    const idx = (r, c) => r * COLS + c;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const i = idx(r, c), o = i * 3;
      const x = (c / (COLS - 1) - 0.5) * PAPER_W;
      const y = -(r / (ROWS - 1)) * PAPER_H + (r === ROWS - 1 ? (c % 2 ? 0.05 : -0.05) : 0);
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = 0;
      prev[o] = x - 0.30 * (r / (ROWS - 1)); prev[o + 1] = y; prev[o + 2] = 0;
      if (r === 0) { pin[i] = 1; topY[i] = y; }
      uv[i * 2] = c / (COLS - 1);
      // UNPACK_FLIP_Y_WEBGL=true 时 v=1 对应图像顶部：纸张顶行(r=0)必须取 v=1，
      // 否则票头会被贴到纸底、条码贴到纸顶，整张票面上下颠倒。
      uv[i * 2 + 1] = 1 - r / (ROWS - 1);
      if (r + 1 < ROWS && c + 1 < COLS) {
        const a = i, b = idx(r, c + 1), d = idx(r + 1, c), e = idx(r + 1, c + 1);
        idxArr.push(a, d, b, b, d, e);
      }
    }

    // ── 约束：结构 + 剪切 + 弯曲（弯曲约束赋予纸张抗弯刚度，区别于布料）──
    const cons = [];
    const dist = (a, b) => Math.hypot(pos[b*3]-pos[a*3], pos[b*3+1]-pos[a*3+1], pos[b*3+2]-pos[a*3+2]);
    const addCons = (a, b, stiff) => cons.push({ a, b, rest: dist(a, b), stiff });
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (c + 1 < COLS) addCons(idx(r, c), idx(r, c + 1), 1.0);
      if (r + 1 < ROWS) addCons(idx(r, c), idx(r + 1, c), 1.0);
      if (r + 1 < ROWS && c + 1 < COLS) {
        addCons(idx(r, c), idx(r + 1, c + 1), 0.55);
        addCons(idx(r, c + 1), idx(r + 1, c), 0.55);
      }
      if (c + 2 < COLS) addCons(idx(r, c), idx(r, c + 2), 0.35);
      if (r + 2 < ROWS) addCons(idx(r, c), idx(r + 2, c), 0.32);
    }

    // ── GPU buffer ──
    const posBuf = gl.createBuffer();
    const normalBuf = gl.createBuffer();
    const uvBuf = gl.createBuffer();
    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idxArr), gl.STATIC_DRAW);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.uniform1i(loc.tex, 0);
    gl.uniform3f(loc.light, 0.38, 0.52, 0.76);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);   // 全透明清屏，纸张轮廓由 CSS drop-shadow 投影

    // ── 物理状态 ──
    const FIXED_DT = 1 / 60, GRAVITY = -13, DAMPING = 0.985, ITER = 7;
    let simTime = 0, windOn = true, grab = -1, zoom = 1;
    const grabTarget = { x: 0, y: 0, z: 0 };
    const grabDepth = { z: 0 };
    let last = performance.now(), acc = 0, raf = null, alive = true;

    function computeNormals() {
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const o = idx(r, c) * 3;
        const l = idx(r, Math.max(0, c - 1)) * 3, rr = idx(r, Math.min(COLS - 1, c + 1)) * 3;
        const u = idx(Math.max(0, r - 1), c) * 3, d = idx(Math.min(ROWS - 1, r + 1), c) * 3;
        const ax = pos[rr] - pos[l], ay = pos[rr+1] - pos[l+1], az = pos[rr+2] - pos[l+2];
        const bx = pos[d] - pos[u], by = pos[d+1] - pos[u+1], bz = pos[d+2] - pos[u+2];
        // a(向右) × b(向下) 指向 -Z，取负得到正面 +Z
        let nx = -(ay * bz - az * by), ny = -(az * bx - ax * bz), nz = -(ax * by - ay * bx);
        const len = Math.hypot(nx, ny, nz) || 1;
        normal[o] = nx / len; normal[o+1] = ny / len; normal[o+2] = nz / len;
      }
    }

    function integrate(dt) {
      simTime += dt;
      const wind = windOn ? (Math.sin(simTime * 1.6) * 3.2 + Math.sin(simTime * 0.73) * 1.4) : 0;
      const gStep = GRAVITY * dt * dt;
      for (let i = 0; i < N; i++) {
        if (pin[i] || i === grab) continue;
        const r = (i / COLS) | 0;
        const wgt = Math.pow(r / (ROWS - 1), 1.4);   // 顶部 0 → 底部 1
        for (let k = 0; k < 3; k++) {
          const o = i * 3 + k;
          const cur = pos[o];
          const vel = (cur - prev[o]) * DAMPING;
          prev[o] = cur;
          const force = k === 0 ? wind * wgt : (k === 1 ? gStep : 0);
          pos[o] = cur + vel + force * (k === 1 ? 1 : dt * dt);
        }
      }
      if (grab >= 0) {
        const o = grab * 3;
        // prev 逐帧跟随：松手速度 = 鼠标末速度，而不是整段拖拽的累积位移（否则纸张炸开）
        prev[o] = pos[o]; prev[o+1] = pos[o+1]; prev[o+2] = pos[o+2];
        pos[o] = grabTarget.x; pos[o+1] = grabTarget.y; pos[o+2] = grabTarget.z;
      }
    }

    function solve() {
      for (let it = 0; it < ITER; it++) {
        for (let n = 0; n < cons.length; n++) {
          const c = cons[n];
          const wa = (pin[c.a] || c.a === grab) ? 0 : 1;
          const wb = (pin[c.b] || c.b === grab) ? 0 : 1;
          const wsum = wa + wb;
          if (!wsum) continue;
          const oa = c.a * 3, ob = c.b * 3;
          const dx = pos[ob]-pos[oa], dy = pos[ob+1]-pos[oa+1], dz = pos[ob+2]-pos[oa+2];
          const d = Math.sqrt(dx*dx + dy*dy + dz*dz);
          if (d < 1e-6) continue;
          const diff = ((d - c.rest) / d) * c.stiff;
          const ka = diff * (wa / wsum), kb = diff * (wb / wsum);
          pos[oa] += dx*ka; pos[oa+1] += dy*ka; pos[oa+2] += dz*ka;
          pos[ob] -= dx*kb; pos[ob+1] -= dy*kb; pos[ob+2] -= dz*kb;
        }
      }
      // 顶部整行强制复位：保证「整条固定、笔直水平」永不漂移
      for (let c = 0; c < COLS; c++) {
        const i = idx(0, c), o = i * 3;
        pos[o] = (c / (COLS - 1) - 0.5) * PAPER_W;
        pos[o+1] = topY[i]; pos[o+2] = 0;
        prev[o] = pos[o]; prev[o+1] = pos[o+1]; prev[o+2] = 0;
      }
    }

    function draw() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const fov = (42 / zoom) * Math.PI / 180;
      const proj = m4Perspective(fov, w / h, 0.1, 100);
      const view = m4LookAt(0, -4.2, 13.5, 0, -4.2, 0, 0, 1, 0);
      gl.uniformMatrix4fv(loc.vp, false, m4Mul(proj, view));

      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(loc.pos);
      gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, normalBuf);
      gl.bufferData(gl.ARRAY_BUFFER, normal, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(loc.normal);
      gl.vertexAttribPointer(loc.normal, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
      gl.enableVertexAttribArray(loc.uv);
      gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.drawElements(gl.TRIANGLES, idxArr.length, gl.UNSIGNED_SHORT, 0);
    }

    function frame(now) {
      if (!alive || !canvas.isConnected) { raf = null; return; }
      raf = requestAnimationFrame(frame);
      let dt = (now - last) / 1000; last = now;
      dt = Math.min(dt, 0.05);
      acc += dt;
      let steps = 0;
      while (acc >= FIXED_DT && steps < 3) { integrate(FIXED_DT); solve(); acc -= FIXED_DT; steps++; }
      computeNormals();
      draw();
    }
    raf = requestAnimationFrame(frame);

    // 屏幕坐标 → z=grabDepth 平面上的世界点（相机正对 -Z，无需矩阵求逆）
    function screenToWorld(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
      const tanF = Math.tan((42 / zoom) * Math.PI / 360);
      const aspect = Math.max(0.1, rect.width / Math.max(1, rect.height));
      const dx = nx * tanF * aspect, dy = ny * tanF;
      const t = (grabDepth.z - 13.5) / -1;   // dir.z = -1
      return { x: dx * t, y: -4.2 + dy * t, z: grabDepth.z };
    }

    canvas.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      grabDepth.z = pos[Math.floor(N / 2) * 3 + 2] || 0;
      const p = screenToWorld(ev.clientX, ev.clientY);
      let best = -1, bestD = Infinity;
      for (let i = COLS; i < N; i++) {         // 排除顶部固定行
        const o = i * 3;
        const d = (pos[o]-p.x)**2 + (pos[o+1]-p.y)**2 + (pos[o+2]-p.z)**2;
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best < 0) return;
      grab = best;
      grabTarget.x = p.x; grabTarget.y = p.y; grabTarget.z = grabDepth.z;
      canvas.classList.add("grabbing");
      canvas.setPointerCapture?.(ev.pointerId);
      statusEl.textContent = "拖拽中 · 松手甩动回弹";
    });
    canvas.addEventListener("pointermove", (ev) => {
      if (grab < 0) return;
      const p = screenToWorld(ev.clientX, ev.clientY);
      grabTarget.x = p.x; grabTarget.y = p.y; grabTarget.z = grabDepth.z;
    });
    const release = () => {
      if (grab >= 0) { grab = -1; canvas.classList.remove("grabbing"); statusEl.textContent = "已松手 · 观察自然摆动与回弹"; }
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("pointerleave", () => { if (grab >= 0) release(); });

    function setZoom(z) {
      zoom = clamp(z, 0.6, 3.0);
      zoomReadout.textContent = Math.round(zoom * 100) + "%";
    }
    canvas.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      setZoom(zoom * Math.exp(-ev.deltaY * 0.0015));
      statusEl.textContent = `缩放 ${zoomReadout.textContent}`;
    }, { passive: false });
    zoomInBtn.addEventListener("click", () => { setZoom(zoom * 1.2); statusEl.textContent = `放大至 ${zoomReadout.textContent}`; });
    zoomOutBtn.addEventListener("click", () => { setZoom(zoom / 1.2); statusEl.textContent = `缩小至 ${zoomReadout.textContent}`; });
    zoomResetBtn.addEventListener("click", () => { setZoom(1); statusEl.textContent = "缩放已复位"; });

    reprintBtn.addEventListener("click", () => {
      playSound("wood", props.settings?.sound);
      for (let i = COLS; i < N; i++) {
        const r = (i / COLS) | 0, o = i * 3;
        prev[o+1] = pos[o+1] + 0.55 * (r / (ROWS - 1));
      }
      statusEl.textContent = "已重新出纸";
    });

    // 复制：toBlob 的 Promise 直接交给 ClipboardItem，在用户手势同步栈里立即 write
    copyBtn.addEventListener("click", async () => {
      copyBtn.disabled = true;
      statusEl.textContent = "正在生成图片…";
      try {
        if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("clipboard-unavailable");
        const blobPromise = new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]);
        statusEl.textContent = "已复制 3D 小票，Ctrl+V 即可粘贴";
        playSound("complete", ctrl.props.settings?.sound);
      } catch {
        const a = document.createElement("a");
        a.download = "magpie-receipt-3d.png";
        a.href = canvas.toDataURL("image/png");
        a.click();
        statusEl.textContent = "剪贴板受限，已自动下载 PNG";
      } finally { copyBtn.disabled = false; }
    });

    saveBtn.addEventListener("click", () => {
      const a = document.createElement("a");
      a.download = `magpie-receipt-${ctrl.model.scope}-${ctrl.model.period}.png`;
      a.href = renderReceiptCanvas(ctrl.model).toDataURL("image/png");
      a.click();
      statusEl.textContent = "已保存高清 PNG 小票";
    });

    printBtn.addEventListener("click", () => {
      playSound("wood", ctrl.props.settings?.sound);
      let img = wrap.querySelector(".rc-print-img");
      if (!img) { img = el("img", "rc-print-img"); img.alt = "算力小票"; wrap.append(img); }
      img.src = renderReceiptCanvas(ctrl.model).toDataURL("image/png");
      document.body.classList.add("printing-receipt-gl");
      const cleanup = () => document.body.classList.remove("printing-receipt-gl");
      window.addEventListener("afterprint", cleanup, { once: true });
      window.print();
      setTimeout(cleanup, 1500);
    });

    ctrl = {
      wrap, scopeSeg, periodSeg, themeBtn, zoomReadout, canvas, statusEl,
      gl, prog, tex, cyber: false,
      props, model,
      destroy() { alive = false; if (raf) cancelAnimationFrame(raf); },
    };
    container.__rcGLCtrl = ctrl;
  }

  // ── 原地更新：只换纹理与控制栏，不重建 WebGL/物理实例 ──
  ctrl.props = props;
  ctrl.model = model;
  ctrl.canvas.classList.toggle("theme-cyber", model.theme === "cyber");

  ctrl.scopeSeg.replaceChildren();
  for (const [val, lbl] of [["all", "全本机"], ["gateway", "Magpie 网关"]]) {
    const b = el("button", model.scope === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => ctrl.props.onChangeScope?.(val));
    ctrl.scopeSeg.append(b);
  }
  ctrl.periodSeg.replaceChildren();
  for (const p of ["24h", "7d", "30d"]) {
    const b = el("button", model.period === p ? "on" : "", p);
    b.type = "button";
    b.addEventListener("click", () => ctrl.props.onChangePeriod?.(p));
    ctrl.periodSeg.append(b);
  }
  ctrl.themeBtn.textContent = model.theme === "cyber" ? "赛博黑" : "热敏纸";
  ctrl.themeBtn.onclick = () => ctrl.props.onChangeTheme?.(model.theme === "cyber" ? "thermal" : "cyber");

  // 纹理上传（票面数据变化时刷新，不影响拖拽）
  const face = renderReceiptFace(model);
  ctrl.gl.bindTexture(ctrl.gl.TEXTURE_2D, ctrl.tex);
  ctrl.gl.texImage2D(ctrl.gl.TEXTURE_2D, 0, ctrl.gl.RGBA, ctrl.gl.RGBA, ctrl.gl.UNSIGNED_BYTE, face);
  ctrl.gl.useProgram(ctrl.prog);
  ctrl.gl.uniform1f(ctrl.gl.getUniformLocation(ctrl.prog, "uCyber"), model.theme === "cyber" ? 1 : 0);

  return ctrl.wrap;
}

export function build3DReceiptWidget(props) {
  const host = el("div", "rc-host");
  mountOrUpdate3DReceipt(host, props);
  return host;
}
