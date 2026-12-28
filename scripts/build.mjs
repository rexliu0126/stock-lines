// 把種子日K＋每天的檔案，整理成網頁要讀的資料
import fs from 'fs'; import { serial, ymd, readJson, has, at, loadDay, loadPast, savedDays, force } from './lib.mjs'; import '../site/engine.js'; import { problem, seal, lockInfo } from './lock.mjs'; import { loadTx, txPage, txNews } from './futures.mjs'; import { loadPush } from './push.mjs';
const seed = readJson('data/seed.json'), SD = savedDays(), F = SD.map(loadDay), days = [...new Set([...seed.days, ...SD.map(serial)])].sort((a, b) => a - b), ix = Object.fromEntries(days.map((d, i) => [d, i])), cal = TRAP.calendar(days), last = days.at(-1), from = days.find(d => cal(d) === cal(last)), S = [];
const names = Object.fromEntries(seed.s.map(([c, n, m, t, to]) => [c, { n, m, t, to }])); for (const D of F) for (const [c, [n, m]] of Object.entries(D.nm || {})) names[c] ??= { n, m, t: 'S', to: 0 };
const old = Object.fromEntries(seed.s.map(([c, , , , , un, text]) => { let p = 0, k = 0; const B = []; for (const s of text.split(';')) { if (s[0] === '#') { k += +s.slice(1); continue; } const i = k++; if (s === '-') continue; const [dc, o, h, l] = s.split(',').map(Number); p += dc; B.push({ d: seed.days[i], o: (p + o) * un, h: (p + h) * un, l: (p + l) * un, c: p * un, z: null, s: null }); } return [c, B]; }));
// 上一期的作手（用 1 分K 估的，補抓過一次）接回去
const PAST = problem ? { d: [], t: {} } : loadPast(); for (const [c, Z] of Object.entries(PAST.t)) for (const b of old[c] || []) { const z = Z[PAST.d.indexOf(ymd(b.d))]; if (z != null) { b.z = z; b.s = 1; } }
for (const [code, w] of Object.entries(names)) {
  const bars = old[code] || []; let pe = 0, amt = 0, na = 0;
  for (const D of F) { const p = D.px[code]; if (!p) continue; const d = serial(D.d), t = D.t[code], pc = bars.at(-1)?.c, ref = D.ref?.[code] ?? (pc == null ? null : pc / 100), q = v => Math.round(v * 100); bars.push({ d, o: q(p[0]), h: q(p[1]), l: q(p[2]), c: q(p[3]), z: t ? Math.round(force(t, ref, pe) * 10) / 10 : null, s: t ? t[4] : null }); pe = t ? t[3] || pe : 0; amt += p[3] * p[4] / 10; na++; }
  if (bars.length < 2 || bars.at(-1).d < last - 14) continue; S.push({ code, ...w, to: Math.round(na >= 5 ? amt / na : w.to), bars }); }
S.sort((a, b) => a.code < b.code ? -1 : 1);
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; }, px = v => v == null ? null : Math.round(v * 100) / 1e4;
const enc = B => { let un = 0; for (const b of B) for (const v of [b.o, b.h, b.l, b.c]) un = gcd(un, v); un ||= 1; const a = Array(days.length).fill('-'); let p = 0; for (const b of B) { const c = b.c / un; a[ix[b.d]] = [c - p, b.o / un - c, b.h / un - c, b.l / un - c, b.z ?? '', b.s ?? ''].join(','); p = c; } return [un, a.join(';').replace(/^(-;)+/, m => '#' + m.length / 2 + ';')]; };
const out = at('_site/'), data = at('_site/data/'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(data, { recursive: true }); for (const f of fs.readdirSync(at('site/'))) fs.copyFileSync(at('site/' + f), new URL(f, out)); fs.writeFileSync(new URL('.nojekyll', out), '');
const PER = 60, base = [], state = [], src = {}; for (const d of days) if (d >= from) src[d] = [0, 0, 0, 0];
// 照某一段日K 算出收盤時的四種線：多方控價、空方控價、多方套牢、空方套牢、最新的多方和空方套牢是哪天
const look = B => { const R = TRAP.run(B, cal), lv = k => R.traps.filter(t => t.kind === k).map(t => px(t.y)).reverse(), nw = k => { const t = R.traps.filter(t => t.kind === k).at(-1); return t ? B[t.from].d : 0; }; return R.none ? 0 : [px(R.bc?.y), px(R.sc?.y), lv('bt'), lv('st'), nw('bt'), nw('st')]; }, chg = (B, e) => e ? Math.round(1e4 * (B[e].c / B[e - 1].c - 1)) / 100 : 0;
S.forEach((s, i) => { const B = s.bars, e = B.length - 1, L = look(B), q = [0, 0, 0, 0]; for (const b of B) if (b.d >= from) { const k = b.s === 2 ? 0 : b.s === 1 ? 1 : b.s === 0 ? 2 : 3; q[k]++; src[b.d][k]++; }
  base.push([s.code, s.n, s.m, s.t, s.to, Math.floor(i / PER), px(B[e].c), chg(B, e), B[e].d === last ? 1 : 0]); state.push(L ? [...L, ...q] : 0); });
const rows = a => '[\n' + a.map(x => JSON.stringify(x)).join(',\n') + '\n]\n', put = (n, t) => { if (!problem) fs.writeFileSync(new URL(n.replace('.json', '.bin'), data), seal(t)); };
for (let k = 0; k * PER < S.length; k++) put(`b${String(k).padStart(3, '0')}.json`, rows(S.slice(k * PER, k * PER + PER).map(s => [s.code, ...enc(s.bars)]))); put('list.json', rows(base)); put('state.json', rows(state));
// 回看：最近十個交易日，每一天收盤時的樣子。每一列的順序跟清單一樣：收盤、漲跌%、四種線；那天沒有成交是 0
const begin = Math.min(...S.map(s => s.bars.find(b => b.z != null)?.d ?? Infinity)), hist = days.filter(d => d >= begin).slice(-10).reverse(); for (const d of hist) if (d !== last) put(`h${d}.json`, rows(S.map(s => { const B = s.bars.filter(b => b.d <= d), e = B.length - 1; if (e < 1 || B[e].d !== d) return 0; const L = look(B); return L ? [px(B[e].c), chg(B, e), ...L] : 0; })));
// 回看的哪幾天，作手主要是估的
const est = hist.filter(d => { let a = 0, n = 0; for (const s of S) { const b = s.bars.find(b => b.d === d); if (b) { n++; if (b.s === 2) a++; } } return a < .8 * n; });
let tx = false; const news = {}; if (!problem) try { const X = loadTx(); if (X.days.length) { const T = txPage(X, days); put('tx.json', JSON.stringify(T) + '\n'); tx = true; news.tx = txNews(T); } } catch (e) { console.log('::warning::台指期的存檔打不開：' + e.message); }
const run = has('data/run.json') ? readJson('data/run.json') : { at: '', note: '' }; put('meta.json', JSON.stringify({ days, last, from, hist, est, stocks: base.filter(x => x[3] === 'S').length, etfs: base.filter(x => x[3] === 'E').length, src, tx, push: !problem && has('data/push.bin') ? loadPush().pub : '', run: { at: run.at, note: run.note } }) + '\n');
// 鎖的說明檔：密碼的鹽和版本，沒有任何資料
fs.writeFileSync(new URL('lock.json', data), JSON.stringify(problem ? { problem } : lockInfo(String(Date.now()))) + '\n'); if (problem) { console.error('::error::' + problem); process.exitCode = 1; }
// 今天新出現的套牢，成交多的排前面，給手機通知用。不放上網頁
const fresh = (t, y) => base.map((b, i) => [b, state[i]]).filter(([b, s]) => s && b[8] && s[t] === last).sort((p, q) => q[0][4] - p[0][4]).map(([b, s]) => [b[0], b[1], s[y][0], b[3] === 'S' ? 1 : 0]), Q = src[last] || [0, 0, 0, 0];
news.stock = { d: ymd(last), st: fresh(5, 3), bt: fresh(4, 2), ok: Q[0] + Q[1] >= .9 * (Q[0] + Q[1] + Q[2] + Q[3]) }; news.stock.n = [news.stock.st, news.stock.bt].map(L => L.filter(x => x[3]).length); fs.writeFileSync(at('news.json'), JSON.stringify(news));
const live = state.filter((x, i) => x && base[i][3] === 'S' && base[i][8]); console.log('檔數', S.length, '｜可以回看', hist.map(d => ymd(d).slice(5)).join(' '), '｜資料到', ymd(last), '｜這一期從', ymd(from), '｜新空套', live.filter(x => x[5] === last).length, '新多套', live.filter(x => x[4] === last).length, '｜來源（逐筆、1 分、5 分、缺）', Object.entries(src).map(([d, q]) => ymd(+d).slice(5) + ' ' + q.join('/')).join('　'));
