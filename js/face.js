/* Face crop & funhouse warp tool: everything runs locally in the browser.
   The original photo is never uploaded — only a cropped 512px portrait is saved. */

function makeCoverCropCanvas(img, zoom, offsetX, offsetY, size = 320) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const base = Math.max(size / img.width, size / img.height);
  const scale = base * zoom;
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (size - w) / 2 + offsetX, (size - h) / 2 + offsetY, w, h);
  return canvas;
}

// 40% total eye spacing: each side is sampled toward the nose inside an eye band.
function eyeSpacingCanvas(source, amount = 0.4) {
  const size = source.width;
  const srcCtx = source.getContext('2d');
  const src = srcCtx.getImageData(0, 0, size, size);
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const dstCtx = out.getContext('2d');
  const dst = dstCtx.createImageData(size, size);
  const s = src.data;
  const d = dst.data;
  const cx = size * 0.5;
  const eyeY = size * 0.43;
  const band = size * 0.2;
  const sample = (x, y, c) => {
    const px = Math.max(0, Math.min(size - 1, Math.round(x)));
    const py = Math.max(0, Math.min(size - 1, Math.round(y)));
    const i = (py * size + px) * 4;
    d[c] = s[i];
    d[c + 1] = s[i + 1];
    d[c + 2] = s[i + 2];
    d[c + 3] = s[i + 3];
  };
  for (let y = 0; y < size; y++) {
    const vy = (y - eyeY) / band;
    const bandWeight = Math.exp(-vy * vy);
    for (let x = 0; x < size; x++) {
      const nx = (x - cx) / (size * 0.48);
      const edge = Math.max(0, 1 - Math.abs(nx));
      const w = bandWeight * edge * edge;
      const sx = cx + (x - cx) / (1 + amount * w);
      const di = (y * size + x) * 4;
      sample(sx, y, di);
    }
  }
  dstCtx.putImageData(dst, 0, 0);
  return out;
}

function localWarp(source, mapper) {
  const size = source.width;
  const src = source.getContext('2d').getImageData(0, 0, size, size).data;
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  const dst = ctx.createImageData(size, size);
  const d = dst.data;
  const at = (x, y, c) => {
    const px = Math.max(0, Math.min(size - 1, x));
    const py = Math.max(0, Math.min(size - 1, y));
    return src[(py * size + px) * 4 + c];
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [sx, sy] = mapper(x, y, size);
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const fx = sx - x0, fy = sy - y0;
      const di = (y * size + x) * 4;
      for (let c = 0; c < 4; c++) {
        const a = at(x0, y0, c), b = at(x0 + 1, y0, c);
        const cc = at(x0, y0 + 1, c), dd = at(x0 + 1, y0 + 1, c);
        d[di + c] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + dd * fx) * fy;
      }
    }
  }
  ctx.putImageData(dst, 0, 0);
  return out;
}

function funhouseFaceCanvas(source, opts = {}) {
  const size = source.width;
  const cx = size * 0.5;
  const eyeY = size * 0.43;
  const eyes = [[size * 0.36, eyeY], [size * 0.64, eyeY]];
  const nose = [cx, size * 0.57];
  const lips = [cx, size * 0.75];
  const eyeStrength = Math.max(0, Math.min(1, opts.eyeStrength ?? 0.6));
  const noseStrength = Math.max(0, Math.min(1, opts.noseStrength ?? 0.42));
  const lipStrength = Math.max(0, Math.min(1, opts.lipStrength ?? 0.58));
  const eyesOn = opts.eyes !== false && eyeStrength > 0;
  const noseOn = opts.nose !== false && noseStrength > 0;
  const lipsOn = opts.lips !== false && lipStrength > 0;

  let out = source;
  // 1. eye spacing + bulging cartoon eyes
  if (eyesOn) {
    out = eyeSpacingCanvas(out, eyeStrength);
    const bulge = 0.38 * (eyeStrength / 0.6);
    out = localWarp(out, (x, y) => {
      let sx = x, sy = y;
      for (const [ex, ey] of eyes) {
        const dx = sx - ex, dy = sy - ey;
        const w = Math.exp(-(dx * dx + dy * dy) / (2 * (size * 0.09) ** 2));
        const f = 1 / (1 + bulge * w);
        sx = ex + dx * f;
        sy = ey + dy * f;
      }
      return [sx, sy];
    });
  }
  // 2. big nose
  if (noseOn) {
    out = localWarp(out, (x, y) => {
      const dx = x - nose[0], dy = y - nose[1];
      const w = Math.exp(-(dx * dx + dy * dy) / (2 * (size * 0.085) ** 2));
      const f = 1 / (1 + noseStrength * w);
      return [nose[0] + dx * f, nose[1] + dy * f];
    });
  }
  // 3. sausage lips
  if (lipsOn) {
    out = localWarp(out, (x, y) => {
      const dx = (x - lips[0]) / (size * 0.15);
      const dy = (y - lips[1]) / (size * 0.055);
      const w = Math.exp(-(dx * dx + dy * dy));
      return [
        lips[0] + (x - lips[0]) / (1 + 0.16 * lipStrength * w),
        lips[1] + (y - lips[1]) / (1 + lipStrength * w),
      ];
    });
  }
  return out;
}
