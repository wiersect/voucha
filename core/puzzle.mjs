import crypto from 'node:crypto';
import zlib from 'node:zlib';

// PNG CRC32 table
const CRC32_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(typeStr, dataBuf) {
  const typeBuf = Buffer.from(typeStr, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(dataBuf.length >>> 0, 0);

  const crcInput = Buffer.concat([typeBuf, dataBuf]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput) >>> 0, 0);

  return Buffer.concat([lenBuf, typeBuf, dataBuf, crcBuf]);
}

export function encodePngRgba(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width >>> 0, 0);
  ihdr.writeUInt32BE(height >>> 0, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const rawScanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    rawScanlines[rowStart] = 0;
    const srcOffset = y * stride;
    rawScanlines.set(rgba.subarray(srcOffset, srcOffset + stride), rowStart + 1);
  }

  const compressed = zlib.deflateSync(rawScanlines, { level: 6 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const PALETTES = [
  [
    [22, 34, 78],
    [79, 70, 229],
    [14, 165, 233],
    [16, 185, 129],
  ],
  [
    [35, 18, 66],
    [147, 51, 234],
    [236, 72, 153],
    [251, 146, 60],
  ],
  [
    [15, 42, 54],
    [13, 148, 136],
    [56, 189, 248],
    [163, 230, 53],
  ],
  [
    [40, 22, 46],
    [217, 70, 239],
    [99, 102, 241],
    [34, 211, 238],
  ],
];

function createPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function isPointInJigsaw(sx, y, pad, box, tabR, targetY) {
  const left = pad;
  const right = pad + box;
  const top = targetY;
  const bottom = targetY + box;

  const inSquare = sx >= left && sx <= right && y >= top && y <= bottom;

  const topDx = sx - (left + box / 2);
  const topDy = y - top;
  const inTopTab = topDx * topDx + topDy * topDy <= tabR * tabR;

  const rightDx = sx - right;
  const rightDy = y - (top + box / 2);
  const inRightTab = rightDx * rightDx + rightDy * rightDy <= tabR * tabR;

  const leftDx = sx - left;
  const leftDy = y - (top + box / 2);
  const indentR = tabR - 1;
  const inLeftIndent = leftDx * leftDx + leftDy * leftDy < indentR * indentR;

  return (inSquare || inTopTab || inRightTab) && !inLeftIndent;
}

export function generateJigsawPuzzle({ width = 300, height = 150 } = {}) {
  const box = 42;
  const tabR = 8;
  const pad = 10;
  const pieceWidth = box + pad * 2;

  const targetX = crypto.randomInt(96, width - box - pad - 14);
  const targetY = crypto.randomInt(26, height - box - pad - 16);
  const expectedSliderX = targetX - pad;

  const seed = crypto.randomBytes(4).readUInt32BE(0);
  const rand = createPrng(seed);
  const palette = PALETTES[crypto.randomInt(0, PALETTES.length)];
  const waveFreqX = 0.015 + rand() * 0.014;
  const waveFreqY = 0.02 + rand() * 0.018;
  const phase1 = rand() * Math.PI * 2;
  const phase2 = rand() * Math.PI * 2;

  const shapes = [];
  for (let i = 0; i < 7; i++) {
    shapes.push({
      cx: Math.round(rand() * width),
      cy: Math.round(rand() * height),
      radius: 16 + Math.round(rand() * 34),
      ring: i % 2 === 1,
      color: palette[(i + 1) % palette.length],
      alpha: 0.22 + rand() * 0.22,
    });
  }

  // Render background
  const bgRgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const ny = y / height;
    for (let x = 0; x < width; x++) {
      const nx = x / width;
      const w1 = 0.5 + 0.5 * Math.sin(x * waveFreqX + Math.cos(y * waveFreqY + phase1) * 1.4 + phase2);
      const w2 = 0.5 + 0.5 * Math.cos(nx * 4.2 - ny * 3.1 + phase1);

      const c0 = palette[0];
      const c1 = palette[1];
      const c2 = palette[2];
      const c3 = palette[3];

      let r = c0[0] * (1 - nx) + c1[0] * nx;
      let g = c0[1] * (1 - nx) + c1[1] * nx;
      let b = c0[2] * (1 - nx) + c1[2] * nx;

      r = r * (1 - w1 * 0.55) + c2[0] * (w1 * 0.55);
      g = g * (1 - w1 * 0.55) + c2[1] * (w1 * 0.55);
      b = b * (1 - w1 * 0.55) + c2[2] * (w1 * 0.55);

      r = r * (1 - w2 * 0.32) + c3[0] * (w2 * 0.32);
      g = g * (1 - w2 * 0.32) + c3[1] * (w2 * 0.32);
      b = b * (1 - w2 * 0.32) + c3[2] * (w2 * 0.32);

      if ((x + y) % 28 === 0 || (x - y + 600) % 42 === 0) {
        r += 16;
        g += 18;
        b += 22;
      }

      for (let s = 0; s < shapes.length; s++) {
        const sh = shapes[s];
        const dx = x - sh.cx;
        const dy = y - sh.cy;
        const distSq = dx * dx + dy * dy;
        const rSq = sh.radius * sh.radius;
        if (sh.ring) {
          const innerR = sh.radius - 5;
          if (distSq <= rSq && distSq >= innerR * innerR) {
            r = r * (1 - sh.alpha) + sh.color[0] * sh.alpha + 20 * sh.alpha;
            g = g * (1 - sh.alpha) + sh.color[1] * sh.alpha + 20 * sh.alpha;
            b = b * (1 - sh.alpha) + sh.color[2] * sh.alpha + 20 * sh.alpha;
          }
        } else if (distSq <= rSq) {
          r = r * (1 - sh.alpha) + sh.color[0] * sh.alpha;
          g = g * (1 - sh.alpha) + sh.color[1] * sh.alpha;
          b = b * (1 - sh.alpha) + sh.color[2] * sh.alpha;
        }
      }

      const grain = ((rand() - 0.5) * 12) | 0;
      const idx = (y * width + x) * 4;
      bgRgba[idx] = clampByte(r + grain);
      bgRgba[idx + 1] = clampByte(g + grain);
      bgRgba[idx + 2] = clampByte(b + grain);
      bgRgba[idx + 3] = 255;
    }
  }

  // Extract jigsaw piece
  const mask = new Uint8Array(pieceWidth * height);
  for (let y = 0; y < height; y++) {
    for (let sx = 0; sx < pieceWidth; sx++) {
      if (isPointInJigsaw(sx, y, pad, box, tabR, targetY)) {
        mask[y * pieceWidth + sx] = 1;
      }
    }
  }

  const isMaskAt = (sx, y) => {
    if (sx < 0 || sx >= pieceWidth || y < 0 || y >= height) return false;
    return mask[y * pieceWidth + sx] === 1;
  };

  const pieceRgba = new Uint8Array(pieceWidth * height * 4);
  for (let y = 0; y < height; y++) {
    for (let sx = 0; sx < pieceWidth; sx++) {
      const pIdx = (y * pieceWidth + sx) * 4;
      const bgX = expectedSliderX + sx;
      const bgIdx = (y * width + bgX) * 4;
      const inside = isMaskAt(sx, y);

      if (inside) {
        const isEdge =
          !isMaskAt(sx - 1, y) ||
          !isMaskAt(sx + 1, y) ||
          !isMaskAt(sx, y - 1) ||
          !isMaskAt(sx, y + 1) ||
          !isMaskAt(sx - 2, y) ||
          !isMaskAt(sx + 2, y) ||
          !isMaskAt(sx, y - 2) ||
          !isMaskAt(sx, y + 2);

        const origR = bgRgba[bgIdx];
        const origG = bgRgba[bgIdx + 1];
        const origB = bgRgba[bgIdx + 2];

        if (isEdge) {
          pieceRgba[pIdx] = clampByte(origR * 0.25 + 255 * 0.75);
          pieceRgba[pIdx + 1] = clampByte(origG * 0.25 + 255 * 0.75);
          pieceRgba[pIdx + 2] = clampByte(origB * 0.25 + 255 * 0.75);
          pieceRgba[pIdx + 3] = 248;
          bgRgba[bgIdx] = clampByte(origR * 0.2 + 255 * 0.8);
          bgRgba[bgIdx + 1] = clampByte(origG * 0.2 + 255 * 0.8);
          bgRgba[bgIdx + 2] = clampByte(origB * 0.2 + 255 * 0.8);
        } else {
          pieceRgba[pIdx] = clampByte(origR + 10);
          pieceRgba[pIdx + 1] = clampByte(origG + 10);
          pieceRgba[pIdx + 2] = clampByte(origB + 10);
          pieceRgba[pIdx + 3] = 255;
          bgRgba[bgIdx] = clampByte(origR * 0.38);
          bgRgba[bgIdx + 1] = clampByte(origG * 0.38);
          bgRgba[bgIdx + 2] = clampByte(origB * 0.42);
        }
      } else {
        const hasShadowSource =
          isMaskAt(sx - 1, y - 1) ||
          isMaskAt(sx - 2, y - 2) ||
          isMaskAt(sx - 1, y - 2) ||
          isMaskAt(sx - 2, y - 1);
        if (hasShadowSource) {
          pieceRgba[pIdx] = 0;
          pieceRgba[pIdx + 1] = 0;
          pieceRgba[pIdx + 2] = 0;
          pieceRgba[pIdx + 3] = 95;
        }
      }
    }
  }

  const bgPng = encodePngRgba(width, height, bgRgba);
  const piecePng = encodePngRgba(pieceWidth, height, pieceRgba);

  return {
    expectedSliderX,
    canvasWidth: width,
    canvasHeight: height,
    pieceWidth,
    backgroundDataUrl: `data:image/png;base64,${bgPng.toString('base64')}`,
    pieceDataUrl: `data:image/png;base64,${piecePng.toString('base64')}`,
  };
}

export function checkPuzzleAlignment({ expectedSliderX, tolerance = 6, solution }) {
  if (!solution || typeof solution !== 'object') {
    return { valid: false, deltaX: Infinity, reason: 'PUZZLE_SOLUTION_MISSING' };
  }

  const sliderX = Number(solution.sliderX);
  const durationMs = Number(solution.durationMs);
  const pointsCount = Number(solution.pointsCount);

  if (!Number.isFinite(sliderX) || !Number.isFinite(durationMs) || !Number.isFinite(pointsCount)) {
    return { valid: false, deltaX: Infinity, reason: 'PUZZLE_SOLUTION_INVALID' };
  }

  const deltaX = Math.abs(sliderX - expectedSliderX);

  if (durationMs < 160 || durationMs > 45000) {
    return { valid: false, deltaX, reason: 'PUZZLE_TIMING_ANOMALY' };
  }

  if (pointsCount < 3) {
    return { valid: false, deltaX, reason: 'PUZZLE_TRAJECTORY_TOO_SHORT' };
  }

  if (deltaX > tolerance) {
    return { valid: false, deltaX, reason: 'PUZZLE_MISALIGNED' };
  }

  return { valid: true, deltaX };
}
