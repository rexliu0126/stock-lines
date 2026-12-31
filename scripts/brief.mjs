// 每天回報用：把當天的結果（新空套、新多套，台指期收盤時的線）加密後印一行在紀錄裡，不存檔，也不改網頁。
// 用 brief.pub 的公鑰加密，沒有私鑰的人看不到。不需要回報時，刪掉 update.yml 最後一步就好
import fs from 'fs'; import zlib from 'zlib'; import crypto from 'crypto'; import { at, has, ymd, serial, readJson, savedDays, minDays, loadMin, openMin } from './lib.mjs'; import { problem } from './lock.mjs'; import { loadTx, txPage, code } from './futures.mjs';
if (problem) { console.error('::warning::' + problem); process.exit(0); }
const out = {}, N = has('news.json') ? readJson('news.json').stock : null, top = L => L.filter(x => x[3]).slice(0, 5).map(x => x.slice(0, 3)); if (N) out.stock = { d: N.d, ok: N.ok, n: N.n, st: top(N.st), bt: top(N.bt) };
const X = loadTx(), trading = [...new Set([...readJson('data/seed.json').days, ...savedDays().map(serial)])].sort((a, b) => a - b), TXD = txPage(X, trading), D = TXD.days.filter(x => x[3]).at(-1)?.[0];
if (D != null) {
  const html = fs.readFileSync(at('site/index.html'), 'utf8'), a = html.indexOf('const hhmm = m =>'), F = new Function('TXD', 'TRAP', html.slice(a, html.indexOf('const sesName')) + '; return { txDaily, txMinutes };')(TXD, TRAP); TXD.days = TXD.days.filter(x => x[0] <= D);
  // now 是收盤時還在的線，ev 是最後一根才出現或消失的線
  const look = ({ bars, cal, init }) => { const r = TRAP.run(bars, cal, init), n = bars.length - 1, b = bars[n], when = i => bars[i].t || ymd(bars[i].d); return { h: b.h, l: b.l, c: b.c, z: b.z == null ? null : Math.round(b.z), env: Math.round(r.env), now: r.lines.filter(l => l.to == null).map(l => [l.kind, l.y, when(l.from)]), ev: r.lines.filter(l => l.from === n || l.to === n).map(l => [l.kind, l.y, l.from === n ? 'new' : '', l.to === n ? l.why : '']) }; };
  out.tx = { d: ymd(D), full: look(F.txDaily('full')), day: look(F.txDaily('day')), m: {} }; TXD.min.forEach((s, i) => { if (s[0] === 'd' && s[4] === D) for (const k of [5, 15, 30, 60]) out.tx.m[k] = look(F.txMinutes(i, k)); });
  // 結算日：下一期的起始環境，是新合約這一週自己的作手
  const ds = X.days.filter(x => serial(x.d) <= D).map(x => serial(x.d)), cal = TRAP.calendar(ds), k = cal(D);
  if (cal(D + 1) !== k) { const mon = D - ((new Date(D * 864e5).getUTCDay() || 7) - 1), m = code(k + 1), W = X.days.filter(x => serial(x.d) >= mon && serial(x.d) <= D), sum = f => W.reduce((s, x) => s + f(x.c[m]), 0); if (W.every(x => x.c[m]?.d)) out.tx.next = { m, days: W.length, full: sum(c => c.d[4] + (c.n?.[4] || 0)), day: sum(c => c.d[4]) }; }
}
// 個股分K：抽幾檔出來對時間和價格。n 是有分K 的檔數，avg 是平均一檔有成交的 5 分K 根數
const last5 = minDays().at(-1); if (last5) try { const M = loadMin(last5), K = Object.keys(M); out.min = { d: last5, n: K.length, avg: K.reduce((a, c) => a + openMin(M[c]).filter(Boolean).length, 0) / K.length, s: Object.fromEntries(['2330', '2317', '2454', '0050', '1101', '3008', '2603', '6488'].filter(c => M[c]).map(c => [c, M[c]])) }; } catch (e) { console.log('::warning::個股分K 打不開：' + e.message); }
const key = crypto.randomBytes(32), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv), body = Buffer.concat([c.update(zlib.gzipSync(JSON.stringify(out), { level: 9 })), c.final()]), pub = crypto.createPublicKey({ key: Buffer.from(fs.readFileSync(at('brief.pub'), 'utf8').trim(), 'base64'), format: 'der', type: 'spki' });
console.log('簡報|' + Buffer.concat([crypto.publicEncrypt({ key: pub, oaepHash: 'sha256' }, key), iv, c.getAuthTag(), body]).toString('base64'));
