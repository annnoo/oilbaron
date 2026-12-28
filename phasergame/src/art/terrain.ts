/** Procedural prairie, painted once per window size. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function noiseField(seed: number): (x: number, y: number) => number {
  const r = rng(seed);
  const g = Array.from({ length: 256 * 256 }, () => r());
  const at = (x: number, y: number): number => g[((y & 255) << 8) | (x & 255)]!;
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  const one = (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = smooth(x - xi);
    const v = smooth(y - yi);
    const a = at(xi, yi) * (1 - u) + at(xi + 1, yi) * u;
    const b = at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u;
    return a * (1 - v) + b * v;
  };
  return (x, y) => one(x, y) * 0.55 + one(x * 2.1, y * 2.1) * 0.27 + one(x * 4.3, y * 4.3) * 0.18;
}
type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (t: number): number => Math.max(0, Math.min(1, t));

export function paintTerrain(canvas: HTMLCanvasElement, w: number, h: number): void {
  const lw = Math.ceil(w / 2);
  const lh = Math.ceil(h / 2);
  const low = document.createElement('canvas');
  low.width = lw;
  low.height = lh;
  const c = low.getContext('2d')!;
  const img = c.createImageData(lw, lh);
  const n = noiseField(7);
  const m = noiseField(23);
  const unit = lh / 6.5;
  const sand: RGB = [214, 178, 118];
  const dry: RGB = [193, 158, 92];
  const grass: RGB = [142, 146, 84];
  const clay: RGB = [180, 122, 78];
  for (let y = 0; y < lh; y++)
    for (let x = 0; x < lw; x++) {
      const u = x / unit;
      const v = y / unit;
      const a = n(u, v);
      const b = m(u * 0.7 + 9, v * 0.7);
      let col = mix(sand, dry, clamp(a * 1.6 - 0.2));
      col = mix(col, grass, clamp((b - 0.52) * 5) * 0.75);
      col = mix(col, clay, clamp((0.36 - b) * 6) * 0.55);
      // relief: light from the upper left
      const s = (n(u + 0.03, v + 0.03) - a) * 260;
      const grain = (((x * 7919) ^ (y * 104729)) % 13) - 6;
      const i = (y * lw + x) * 4;
      img.data[i] = col[0] - s + grain;
      img.data[i + 1] = col[1] - s + grain;
      img.data[i + 2] = col[2] - s * 0.8 + grain;
      img.data[i + 3] = 255;
    }
  c.putImageData(img, 0, 0);
  canvas.width = w;
  canvas.height = h;
  const d = canvas.getContext('2d')!;
  d.imageSmoothingEnabled = true;
  d.drawImage(low, 0, 0, w, h);
  const r = rng(99);
  const k = h / 720;
  // grass tufts, stones and old oil stains
  for (let i = 0; i < 900; i++) {
    const x = r() * w;
    const y = r() * h;
    const g = m((x / 2 / unit) * 0.7 + 9, (y / 2 / unit) * 0.7);
    if (g > 0.5) {
      d.strokeStyle = r() > 0.5 ? 'rgba(88,98,44,.65)' : 'rgba(120,126,62,.7)';
      d.lineWidth = 1.3 * k;
      d.beginPath();
      for (let j = -1; j <= 1; j++) {
        d.moveTo(x + j * 1.6 * k, y);
        d.lineTo(x + j * 3.6 * k, y - (4 + r() * 4) * k);
      }
      d.stroke();
    } else if (r() > 0.8) {
      const q = (1.5 + r() * 2.6) * k;
      d.fillStyle = 'rgba(60,38,20,.35)';
      d.beginPath();
      d.ellipse(x + q * 0.4, y + q * 0.5, q * 1.2, q * 0.7, 0, 0, 7);
      d.fill();
      d.fillStyle = '#b9a383';
      d.beginPath();
      d.ellipse(x, y, q, q * 0.75, 0, 0, 7);
      d.fill();
    }
  }
}
