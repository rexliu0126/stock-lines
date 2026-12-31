// 對答案用：把幾天的大台近月逐筆加密後印在紀錄裡，拿去跟 MTC、XQ 逐根比。用一次性的公鑰加密，沒有私鑰的人看不到。不存檔，也不改網頁
// 日期後面寫 :商品:秒數（例如 2026-12-31:TMF:10），就改印那個商品近月每 10 秒一根的 [第幾格, 開, 高, 低, 收, 買, 賣]，夜盤 n、日盤 d
import zlib from 'zlib'; import crypto from 'crypto'; import { get, unzip, code } from './futures.mjs'; import { serial, readJson, savedDays } from './lib.mjs';
const cal = TRAP.calendar([...new Set([...readJson('data/seed.json').days, ...savedDays().map(serial)])].sort((a, b) => a - b)), out = {}, last = {};
const sec0 = process.env.DAYS.split(',').length > 5 && !process.env.TAIFEX_DIR;
for (const q of process.env.DAYS.split(',')) {
  if (sec0) await new Promise(r => setTimeout(r, 1500)); // 一次抓很多天時，慢慢抓
  const [d, prod = 'TX', sec] = q.split(':'); let z; try { z = await get(d); } catch (x) { console.log('逐筆', q, '下載失敗', x.message); continue; } if (!z) { console.log('逐筆', q, '沒有檔案'); continue; }
  const k = cal(serial(d)), m = code(k), t = unzip(z).toString('latin1'), R = [], tag = `,${prod} `, key = d.replaceAll('-', ''), S = +sec, L = { n: [], d: [] }, e = {}, first = {}; let i = 0, n = 0;
  while (i < t.length) {
    let j = t.indexOf('\n', i); if (j < 0) j = t.length;
    if (t.startsWith(tag, i + 8)) {
      const p = t.slice(i, j).split(',').map(x => x.trim());
      if (!sec) { if (p[2] === m) R.push([p[0], p[3], +p[4], +p[5] / 2, p[8] || ''].join(',')); }
      else if (p[2] === m || p[2] === code(k + 1)) {
        const h = p[3].padStart(6, '0'), s = +h.slice(0, 2) * 3600 + +h.slice(2, 4) * 60 + +h.slice(4), day = p[0] === key && h >= '084500' && h <= '134500', a = day ? 'd' : 'n', total = day ? 18000 : 50400, c = p[2] + a, x = +p[4], v = +p[5] / 2, was = last[p[2]];
        if (was != null) { if (x > was) e[c] = 1; else if (x < was) e[c] = -1; } last[p[2]] = x;
        if (p[2] === m) { n++; first[a] ??= [x, 0]; const g = Math.floor(Math.min((s - (day ? 31500 : 54000) + 86400) % 86400, total - 1) / S), B = L[a]; let b = B.at(-1); if (!b || b[0] !== g) B.push(b = [g, x, x, x, x, 0, 0]); if (x > b[2]) b[2] = x; if (x < b[3]) b[3] = x; b[4] = x; if ((e[c] ?? 0) > 0) b[5] += v; else if ((e[c] ?? 0) < 0) b[6] += v; if (first[a][2] == null && x === first[a][0]) first[a][1] += v; else first[a][2] = 1; }
      }
    }
    i = j + 1;
  }
  out[q] = sec ? { m, n: L.n.flat(), d: L.d.flat(), first } : R; console.log('逐筆', q, m, sec ? `${n} 筆，夜盤 ${L.n.length} 根，日盤 ${L.d.length} 根` : `${R.length} 筆`);
}
const key = crypto.randomBytes(32), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv), body = Buffer.concat([c.update(zlib.gzipSync(JSON.stringify(out), { level: 9 })), c.final()]);
const pub = crypto.createPublicKey({ key: Buffer.from(process.env.PUB, 'base64'), format: 'der', type: 'spki' }), s = Buffer.concat([crypto.publicEncrypt({ key: pub, oaepHash: 'sha256' }, key), iv, c.getAuthTag(), body]).toString('base64');
for (let i = 0; i < s.length; i += 6000) console.log('T|' + s.slice(i, i + 6000)); console.log('T結束', s.length);
