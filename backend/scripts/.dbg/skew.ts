import fs from 'fs';
import sharp from 'sharp';
// Projection-profile skew estimate: the angle whose row sums of ink vary the most
(async () => {
  const f = process.argv[2];
  const W = 1000;
  const { data, info } = await sharp(fs.readFileSync(f)).rotate().grayscale().resize({ width: W }).normalize().threshold(140).negate().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  let best = { a: 0, s: -1 };
  for (let a = -5; a <= 5.001; a += 0.25) {
    const t = Math.tan((a * Math.PI) / 180);
    const rows = new Float64Array(height * 2);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[y * width + x] > 128) { const yy = Math.round(y + (x - width / 2) * t) + height / 2; if (yy >= 0 && yy < rows.length) rows[yy]++; }
    }
    let s = 0; for (let k = 1; k < rows.length; k++) s += (rows[k] - rows[k - 1]) ** 2;
    if (s > best.s) best = { a, s };
    console.log(a.toFixed(2), Math.round(s));
  }
  console.log('BEST', best.a);
})();
