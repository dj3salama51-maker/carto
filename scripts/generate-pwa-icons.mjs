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
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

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
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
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

function renderIcon(size, variant) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size;
  const aa = 1.4 / s; // anti-aliasing radius in normalized 0..1 coordinates

  const themes = {
    customer: {
      c1: [15, 118, 110], // #0F766E
      c2: [16, 185, 129], // #10B981
      accent: [255, 255, 255],
    },
    delivery: {
      c1: [15, 23, 42], // #0F172A
      c2: [30, 41, 59], // #1E293B
      accent: [16, 185, 129], // #10B981
    },
    admin: {
      c1: [49, 46, 129], // #312E81
      c2: [79, 70, 229], // #4F46E5
      accent: [165, 180, 252], // #A5B4FC
    },
  };
  const theme = themes[variant];

  for (let y = 0; y < s; y++) {
    const ny = (y + 0.5) / s;
    for (let x = 0; x < s; x++) {
      const nx = (x + 0.5) / s;
      const idx = (y * s + x) * 4;

      // Outer rounded square background
      const bgDist = sdfRoundedRect(nx, ny, 0.5, 0.5, 0.46, 0.46, 0.19);
      const bgAlpha = clamp01(0.5 - bgDist / aa);
      if (bgAlpha <= 0) continue;

      const gradT = (nx * 0.65 + ny * 0.85) / 1.5;
      const baseRgb = lerpColor(theme.c1, theme.c2, gradT);

      buf[idx] = Math.round(baseRgb[0]);
      buf[idx + 1] = Math.round(baseRgb[1]);
      buf[idx + 2] = Math.round(baseRgb[2]);
      buf[idx + 3] = Math.round(255 * bgAlpha);

      // Subtle inner sheen ring
      const borderDist = Math.abs(bgDist + 0.018) - 0.008;
      if (borderDist < aa) {
        blendPixel(buf, idx, theme.accent, clamp01(0.5 - borderDist / aa) * 0.25 * bgAlpha);
      }

      if (variant === 'customer') {
        // White shopping bag body
        const bagDist = sdfRoundedRect(nx, ny, 0.5, 0.57, 0.22, 0.19, 0.045);
        const bagAlpha = clamp01(0.5 - bagDist / aa);
        blendPixel(buf, idx, [255, 255, 255], bagAlpha * bgAlpha);

        // Bag handle arc above the body
        const hDist = Math.hypot(nx - 0.5, (ny - 0.38) * 0.95);
        const handleStroke = Math.abs(hDist - 0.115) - 0.022;
        if (ny <= 0.42 && handleStroke < aa) {
          blendPixel(buf, idx, [255, 255, 255], clamp01(0.5 - handleStroke / aa) * bgAlpha);
        }

        // Teal Location/Spark dot inside bag
        const pinDist = Math.hypot(nx - 0.5, ny - 0.57) - 0.065;
        if (pinDist < aa) {
          blendPixel(buf, idx, [15, 118, 110], clamp01(0.5 - pinDist / aa) * bgAlpha);
        }
      } else if (variant === 'delivery') {
        // Emerald circular badge ring
        const ringDist = Math.abs(Math.hypot(nx - 0.5, ny - 0.5) - 0.29) - 0.024;
        if (ringDist < aa) {
          blendPixel(buf, idx, [16, 185, 129], clamp01(0.5 - ringDist / aa) * bgAlpha);
        }

        // Crisp white navigation / dispatch arrow pointing up-right
        const arrowPts = [
          [0.5, 0.26],
          [0.69, 0.69],
          [0.5, 0.59],
          [0.31, 0.69],
        ];
        const arrowDist = sdfPolygon(nx, ny, arrowPts);
        if (arrowDist < aa) {
          blendPixel(buf, idx, [255, 255, 255], clamp01(0.5 - arrowDist / aa) * bgAlpha);
        }
      } else if (variant === 'admin') {
        // White shield emblem
        const shieldPts = [
          [0.5, 0.23],
          [0.72, 0.32],
          [0.70, 0.56],
          [0.5, 0.77],
          [0.30, 0.56],
          [0.28, 0.32],
        ];
        const shieldDist = sdfPolygon(nx, ny, shieldPts);
        if (shieldDist < aa) {
          blendPixel(buf, idx, [255, 255, 255], clamp01(0.5 - shieldDist / aa) * bgAlpha);
        }

        // Indigo checkmark inside shield
        const d1 = distToSegment(nx, ny, 0.40, 0.51, 0.48, 0.59) - 0.025;
        const d2 = distToSegment(nx, ny, 0.48, 0.59, 0.61, 0.42) - 0.025;
        const checkDist = Math.min(d1, d2);
        if (checkDist < aa) {
          blendPixel(buf, idx, [67, 56, 202], clamp01(0.5 - checkDist / aa) * bgAlpha);
        }
      }
    }
  }

  return encodePngRgba(s, s, buf);
}

const targets = [
  { app: 'customer', dir: 'apps/customer/public' },
  { app: 'delivery', dir: 'apps/delivery/public' },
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
