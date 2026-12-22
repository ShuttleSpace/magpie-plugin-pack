// 零依赖 ISO/IEC 18004 Byte 模式 Level-L QR 码矢量生成器（支持 V1..V16，最大 586 字节）
// 用于桌面端 `magpie-hud` 本地渲染 `magpie://pair?v=1&code=...` 扫码配对二维码，零外网调用、零脚本标签。

const ALIGNMENT_CENTERS = Object.freeze({
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
  11: [6, 30, 54],
  12: [6, 32, 58],
  13: [6, 34, 62],
  14: [6, 26, 46, 66],
  15: [6, 26, 48, 70],
  16: [6, 26, 50, 74],
});

// ISO/IEC 18004 Level L block layout for versions 1..16:
// [totalCodewords, ecPerBlock, [[groupBlocks, dataPerBlock], ...]]
const EC_L_SPEC = Object.freeze({
  1: [26, 7, [[1, 19]]],
  2: [44, 10, [[1, 34]]],
  3: [70, 15, [[1, 55]]],
  4: [100, 20, [[1, 80]]],
  5: [134, 26, [[1, 108]]],
  6: [172, 18, [[2, 68]]],
  7: [196, 20, [[2, 78]]],
  8: [242, 24, [[2, 97]]],
  9: [292, 30, [[2, 116]]],
  10: [346, 18, [[2, 68], [2, 69]]],
  11: [404, 20, [[4, 81]]],
  12: [466, 24, [[2, 92], [2, 93]]],
  13: [532, 26, [[4, 107]]],
  14: [581, 30, [[3, 115], [1, 116]]],
  15: [655, 22, [[5, 87], [1, 88]]],
  16: [733, 24, [[5, 98], [1, 99]]],
});

// GF(256) with primitive polynomial 0x11d (285)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(data.length + ecLen);
  rem.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const coef = rem[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j++) {
        rem[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return rem.subarray(data.length);
}

function selectVersion(byteLen) {
  for (let v = 1; v <= 16; v++) {
    const [, , groups] = EC_L_SPEC[v];
    const dataCap = groups.reduce((s, [cnt, d]) => s + cnt * d, 0);
    const headerBits = 4 + (v >= 10 ? 16 : 8);
    if (Math.ceil((headerBits + byteLen * 8) / 8) <= dataCap) {
      return v;
    }
  }
  throw new Error(`QR payload (${byteLen}B) exceeds V16 Level-L capacity`);
}

function buildCodewords(bytes, version) {
  const [, ecLen, groups] = EC_L_SPEC[version];
  const dataCap = groups.reduce((s, [cnt, d]) => s + cnt * d, 0);

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) pushBits(b, 8);
  const termLen = Math.min(4, dataCap * 8 - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataWords = new Uint8Array(dataCap);
  for (let i = 0; i < bits.length / 8; i++) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | bits[i * 8 + b];
    dataWords[i] = val;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataCap; i++, p = 1 - p) {
    dataWords[i] = padBytes[p];
  }

  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [cnt, dLen] of groups) {
    for (let g = 0; g < cnt; g++) {
      const blk = dataWords.subarray(offset, offset + dLen);
      offset += dLen;
      dataBlocks.push(blk);
      ecBlocks.push(rsComputeEcc(blk, ecLen));
    }
  }

  const out = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]);
  }
  for (let i = 0; i < ecLen; i++) {
    for (const blk of ecBlocks) out.push(blk[i]);
  }
  return out;
}

function bchFormatBits(maskIdx) {
  // Error correction level L = 01 (bits 01 + 3-bit mask)
  const data = (0b01 << 3) | (maskIdx & 0b111);
  let d = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((d >>> i) & 1) d ^= poly << (i - 10);
  }
  return ((data << 10) | d) ^ 0b101010000010010;
}

function golayVersionBits(version) {
  let d = version << 12;
  const poly = 0b1111100100101;
  for (let i = 17; i >= 12; i--) {
    if ((d >>> i) & 1) d ^= poly << (i - 12);
  }
  return (version << 12) | d;
}

function createEmptyMatrix(size) {
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));
  const setFunc = (r, c, val) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = val ? 1 : 0;
    reserved[r][c] = 1;
  };
  const drawFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark = inBox && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFunc(r0 + r, c0 + c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[Math.floor((size - 17) / 4)] || [];
  for (const cr of centers) {
    for (const cc of centers) {
      if (reserved[cr][cc]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(cr + dr, cc + dc, dark);
        }
      }
    }
  }

  // Reserve format areas + dark module
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      setFunc(8, i, 0);
      setFunc(i, 8, 0);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, 0);
    if (i < 7) setFunc(size - 1 - i, 8, 0);
  }
  setFunc(size - 8, 8, 1);

  const version = Math.floor((size - 17) / 4);
  if (version >= 7) {
    const vBits = golayVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >>> i) & 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { size, modules, reserved };
}

function writeFormatInfo(modules, size, maskIdx) {
  const bits = bchFormatBits(maskIdx);
  for (let i = 0; i < 15; i++) {
    const bit = (bits >>> i) & 1;
    // Strip 1 (around top-left finder)
    if (i < 6) modules[8][i] = bit;
    else if (i < 8) modules[8][i + 1] = bit;
    else if (i === 8) modules[7][8] = bit;
    else modules[14 - i][8] = bit;

    // Strip 2 (bottom-left vertical 0..6 + top-right horizontal 7..14; leaves (size-8, 8) dark module intact)
    if (i < 7) modules[size - 1 - i][8] = bit;
    else modules[8][size - 15 + i] = bit;
  }
}

const MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2 + (r * c) % 3) === 0,
  (r, c) => (((r * c) % 2 + (r * c) % 3) % 2) === 0,
  (r, c) => (((r + c) % 2 + (r * c) % 3) % 2) === 0,
];

function penaltyScore(modules, size) {
  let score = 0;
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === modules[r][c - 1]) {
        run += 1;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === modules[r - 1][c]) {
        run += 1;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  return score;
}

export function encodeQrMatrix(text) {
  const bytes = Buffer.from(String(text || ""), "utf8");
  const version = selectVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  const size = 21 + 4 * (version - 1);

  const bitStream = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) bitStream.push((cw >>> b) & 1);
  }

  let bestModules = null;
  let bestScore = Infinity;

  for (let maskIdx = 0; maskIdx < 8; maskIdx++) {
    const { modules, reserved } = createEmptyMatrix(size);
    const maskFn = MASK_FNS[maskIdx];
    let bitPos = 0;
    let dir = -1;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let i = 0; i < size; i++) {
        const r = dir === -1 ? size - 1 - i : i;
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          if (reserved[r][c]) continue;
          const dataBit = bitPos < bitStream.length ? bitStream[bitPos++] : 0;
          modules[r][c] = dataBit ^ (maskFn(r, c) ? 1 : 0);
        }
      }
      dir = -dir;
    }
    writeFormatInfo(modules, size, maskIdx);
    const score = penaltyScore(modules, size);
    if (score < bestScore) {
      bestScore = score;
      bestModules = modules;
    }
  }

  return { version, size, modules: bestModules };
}

export function encodeQrSvg(text, { size = 196, margin = 2, darkColor = "#0b0c0e", lightColor = "#ffffff" } = {}) {
  const { size: dim, modules } = encodeQrMatrix(text);
  const total = dim + margin * 2;
  const parts = [];
  for (let r = 0; r < dim; r++) {
    for (let c = 0; c < dim; c++) {
      if (modules[r][c]) {
        parts.push(`M${c + margin},${r + margin}h1v1h-1z`);
      }
    }
  }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges">`,
    `<rect width="100%" height="100%" fill="${lightColor}"/>`,
    `<path fill="${darkColor}" d="${parts.join("")}"/>`,
    `</svg>`,
  ].join("");
}
