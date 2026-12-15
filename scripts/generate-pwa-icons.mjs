import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerpColor(a, b, t) {
  const f = clamp01(t);
  return [
    a[0] + (b[0] - a[0]) * f,
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
  ];
}

function blendPixel(buf, idx, fg, alpha) {
  const a = clamp01(alpha);
  if (a <= 0) return;
  const inv = 1 - a;
  buf[idx] = Math.round(fg[0] * a + buf[idx] * inv);
  buf[idx + 1] = Math.round(fg[1] * a + buf[idx + 1] * inv);
  buf[idx + 2] = Math.round(fg[2] * a + buf[idx + 2] * inv);
  buf[idx + 3] = Math.round(Math.min(255, buf[idx + 3] + 255 * a));
}

function sdfRoundedRect(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - halfW + r;
  const qy = Math.abs(py - cy) - halfH + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = clamp01(((px - ax) * dx + (py - ay) * dy) / len2);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function sdfPolygon(px, py, pts) {
  let minDist = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const d = distToSegment(px, py, pts[j][0], pts[j][1], pts[i][0], pts[i][1]);
    if (d < minDist) minDist = d;
  }
  return pointInPolygon(px, py, pts) ? -minDist : minDist;
}

/**
 * Renders the unified Carto brand identity (#111834 Midnight Navy + #7C3AED Royal Purple)
 * with GPS Teardrop Pin silhouette + app-specific inner emblem.
 */
function renderIcon(size, variant) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size;
  const aa = 1.4 / s;

  const NAVY = [17, 24, 52]; // #111834
  const DEEP_INDIGO = [30, 27, 75]; // #1E1B4B
  const PURPLE = [124, 58, 237]; // #7C3AED
  const VIOLET_LIGHT = [167, 139, 250]; // #A78BFA
  const WHITE = [255, 255, 255];

  const accents = {
    customer: VIOLET_LIGHT,
    delivery: [16, 185, 129], // emerald online accent
    merchant: [245, 158, 11], // warm amber partner accent
    admin: [129, 140, 248], // indigo admin accent
  };
  const accent = accents[variant];

  for (let y = 0; y < s; y++) {
    const ny = (y + 0.5) / s;
    for (let x = 0; x < s; x++) {
      const nx = (x + 0.5) / s;
      const idx = (y * s + x) * 4;

      const bgDist = sdfRoundedRect(nx, ny, 0.5, 0.5, 0.46, 0.46, 0.2);
      const bgAlpha = clamp01(0.5 - bgDist / aa);
      if (bgAlpha <= 0) continue;

      const gradT = (nx * 0.6 + ny * 0.8) / 1.4;
      const baseRgb = lerpColor(NAVY, DEEP_INDIGO, gradT);

      buf[idx] = Math.round(baseRgb[0]);
      buf[idx + 1] = Math.round(baseRgb[1]);
      buf[idx + 2] = Math.round(baseRgb[2]);
      buf[idx + 3] = Math.round(255 * bgAlpha);

      // Brand ring accent
      const borderDist = Math.abs(bgDist + 0.02) - 0.009;
      if (borderDist < aa) {
        blendPixel(buf, idx, accent, clamp01(0.5 - borderDist / aa) * 0.72 * bgAlpha);
      }

      // Outer GPS Teardrop Pin shape
      const headDist = Math.hypot(nx - 0.5, ny - 0.40) - 0.25;
      const tipTriDist = sdfPolygon(nx, ny, [
        [0.265, 0.47],
        [0.735, 0.47],
        [0.5, 0.85],
      ]);
      const pinDist = Math.min(headDist, tipTriDist);
      if (pinDist < aa) {
        const pinColor = nx >= 0.5 ? PURPLE : WHITE;
        blendPixel(buf, idx, pinColor, clamp01(0.5 - pinDist / aa) * bgAlpha);
      }

      // Inner dark pin circle cutout
      const innerDist = Math.hypot(nx - 0.5, ny - 0.40) - 0.165;
      if (innerDist < aa) {
        blendPixel(buf, idx, NAVY, clamp01(0.5 - innerDist / aa) * bgAlpha);
      }

      if (variant === 'customer') {
        // Speed streaks + fast Cart
        for (const [sy, sx1, sx2] of [
          [0.35, 0.21, 0.34],
          [0.40, 0.18, 0.33],
          [0.45, 0.22, 0.34],
        ]) {
          const ld = distToSegment(nx, ny, sx1, sy, sx2, sy) - 0.011;
          if (ld < aa) blendPixel(buf, idx, WHITE, clamp01(0.5 - ld / aa) * bgAlpha);
        }
        const basketDist = sdfPolygon(nx, ny, [
          [0.39, 0.35],
          [0.61, 0.35],
          [0.57, 0.46],
          [0.42, 0.46],
        ]);
        if (basketDist < aa) {
          blendPixel(buf, idx, WHITE, clamp01(0.5 - basketDist / aa) * bgAlpha);
        }
        for (const wx of [0.43, 0.56]) {
          const wd = Math.hypot(nx - wx, ny - 0.51) - 0.026;
          if (wd < aa) blendPixel(buf, idx, PURPLE, clamp01(0.5 - wd / aa) * bgAlpha);
        }
      } else if (variant === 'delivery') {
        const arrowDist = sdfPolygon(nx, ny, [
          [0.5, 0.27],
          [0.62, 0.52],
          [0.5, 0.46],
          [0.38, 0.52],
        ]);
        if (arrowDist < aa) {
          blendPixel(buf, idx, accent, clamp01(0.5 - arrowDist / aa) * bgAlpha);
        }
      } else if (variant === 'merchant') {
        const roofDist = sdfPolygon(nx, ny, [
          [0.37, 0.38],
          [0.41, 0.31],
          [0.59, 0.31],
          [0.63, 0.38],
        ]);
        if (roofDist < aa) blendPixel(buf, idx, accent, clamp01(0.5 - roofDist / aa) * bgAlpha);
        const bodyDist = sdfRoundedRect(nx, ny, 0.5, 0.45, 0.10, 0.055, 0.015);
        if (bodyDist < aa) blendPixel(buf, idx, WHITE, clamp01(0.5 - bodyDist / aa) * bgAlpha);
      } else if (variant === 'admin') {
        const shieldDist = sdfPolygon(nx, ny, [
          [0.5, 0.28],
          [0.60, 0.33],
          [0.59, 0.44],
          [0.5, 0.53],
          [0.41, 0.44],
          [0.40, 0.33],
        ]);
        if (shieldDist < aa) {
          blendPixel(buf, idx, WHITE, clamp01(0.5 - shieldDist / aa) * bgAlpha);
        }
        const c1 = distToSegment(nx, ny, 0.45, 0.41, 0.49, 0.45) - 0.016;
        const c2 = distToSegment(nx, ny, 0.49, 0.45, 0.56, 0.36) - 0.016;
        const chk = Math.min(c1, c2);
        if (chk < aa) blendPixel(buf, idx, PURPLE, clamp01(0.5 - chk / aa) * bgAlpha);
      }
    }
  }

  return encodePngRgba(s, s, buf);
}

const targets = [
  { app: 'customer', dir: 'apps/customer/public' },
  { app: 'delivery', dir: 'apps/delivery/public' },
  { app: 'merchant', dir: 'apps/merchant/public' },
  { app: 'admin', dir: 'apps/admin/public' },
];

for (const t of targets) {
  const outDir = path.resolve(process.cwd(), t.dir);
  fs.mkdirSync(outDir, { recursive: true });
  for (const size of [192, 512]) {
    const file = path.join(outDir, `icon-${size}.png`);
    const png = renderIcon(size, t.app);
    fs.writeFileSync(file, png);
    console.log(`Generated ${t.dir}/icon-${size}.png (${png.length} bytes)`);
  }
}
