// 對答案用：把幾天的大台近月逐筆加密後印在紀錄裡，拿去跟 MTC、XQ 逐根比。用一次性的公鑰加密，沒有私鑰的人看不到。不存檔，也不改網頁
import zlib from 'zlib'; import crypto from 'crypto'; import { get, unzip, code } from './futures.mjs'; import { serial, readJson, savedDays } from './lib.mjs';
const cal = TRAP.calendar([...new Set([...readJson('data/seed.json').days, ...savedDays().map(serial)])].sort((a, b) => a - b)), out = {};
for (const d of process.env.DAYS.split(',')) {
  const z = await get(d); if (!z) { console.log('逐筆', d, '沒有檔案'); continue; } const m = code(cal(serial(d))), t = unzip(z).toString('latin1'), R = []; let i = 0;
  while (i < t.length) { let j = t.indexOf('\n', i); if (j < 0) j = t.length; if (t.startsWith(',TX ', i + 8)) { const p = t.slice(i, j).split(',').map(x => x.trim()); if (p[2] === m) R.push([p[0], p[3], +p[4], +p[5] / 2, p[8] || ''].join(',')); } i = j + 1; }
  out[d] = R; console.log('逐筆', d, m, R.length, '筆');
}
const key = crypto.randomBytes(32), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv), body = Buffer.concat([c.update(zlib.gzipSync(JSON.stringify(out), { level: 9 })), c.final()]);
const pub = crypto.createPublicKey({ key: Buffer.from(process.env.PUB, 'base64'), format: 'der', type: 'spki' }), s = Buffer.concat([crypto.publicEncrypt({ key: pub, oaepHash: 'sha256' }, key), iv, c.getAuthTag(), body]).toString('base64');
for (let i = 0; i < s.length; i += 6000) console.log('T|' + s.slice(i, i + 6000)); console.log('T結束', s.length);
