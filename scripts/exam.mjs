// 台指期對答案：把最後一個收完的日盤（和它前一晚的夜盤）每個週期收盤時的線印出來，拿去跟元股 App 比。
// 用的是網頁同一份程式（直接從 index.html 取 txDaily、txMinutes），不會存檔，也不會改網頁
import fs from 'fs'; import { at, ymd, serial, readJson, savedDays } from './lib.mjs'; import { problem } from './lock.mjs'; import { futures, loadTx, txPage } from './futures.mjs';
if (problem) { console.error('::error::' + problem); process.exit(1); }
const bad = process.env.NO_GET ? '' : await futures(); if (bad) console.log('注意', bad); const X = loadTx(), trading = [...new Set([...readJson('data/seed.json').days, ...savedDays().map(serial)])].sort((a, b) => a - b);
const TXD = txPage(X, trading), html = fs.readFileSync(at('site/index.html'), 'utf8'), a = html.indexOf('const hhmm = m =>'), F = new Function('TXD', 'TRAP', html.slice(a, html.indexOf('const sesName')) + '; return { txDaily, txMinutes };')(TXD, TRAP);
const NAME = { bc: '多方控價', sc: '空方控價', bt: '多方套牢', st: '空方套牢' }, md = d => ymd(d).slice(5).replace('-', '/'), up = v => Math.floor(v + .5), show = (name, { bars, cal, init }) => { const r = TRAP.run(bars, cal, init), L = r.lines.filter(l => l.to == null).map(l => `${NAME[l.kind]} ${up(l.y)}`); console.log(`答案｜${name}｜收 ${bars.at(-1).c}｜最後一根作手 ${Math.round(bars.at(-1).z)}｜環境 ${Math.round(r.env)}｜${L.join('、') || '沒有線'}`); };
const want = process.env.DAY ? serial(process.env.DAY) : TXD.days.filter(x => x[3]).at(-1)[0]; TXD.days = TXD.days.filter(x => x[0] <= want); if (TXD.days.at(-1)[0] !== want) console.log('注意 沒有這一天', ymd(want)); console.log('答案｜日期', ymd(want));
for (const [k, n] of [['day', '日盤日K'], ['full', '日夜盤日K']]) show(n, F.txDaily(k));
TXD.min.forEach((s, i) => { if (s[4] !== want) return; for (const k of [60, 30, 15, 5]) show(`${s[0] === 'd' ? '日盤' : md(s[1]) + ' 夜盤'} ${k} 分`, F.txMinutes(i, k)); });
