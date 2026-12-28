// 每一盤的作手總和，拿去跟 XQ、TV 的副圖比。不存檔，也不改網頁
// 同樣的成交算兩次：每一盤方向重新開始（App 的規則）、方向從上一盤接過來
import { get, unzip, parse, code } from './futures.mjs'; import { serial, readJson, savedDays } from './lib.mjs';
const cal = TRAP.calendar([...new Set([...readJson('data/seed.json').days, ...savedDays().map(serial)])].sort((a, b) => a - b)), hm = (m, s) => { const t = (s === 'd' ? 525 : 900) + m; return String(Math.floor(t / 60) % 24).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
let last = null, carry = 0;
for (const d of process.env.DAYS.split(',')) {
  const z = await get(d); if (!z) { console.log('盤｜', d, '沒有檔案'); continue; } const m = code(cal(serial(d))), P = parse(unzip(z).toString('latin1'), d, [m]);
  for (const s of ['n', 'd']) { const R = P.out[m][s]; if (!R.length) continue; let e = 0, a = 0, b = 0, same = 0, vol = 0, moved = false, p0 = last, at0 = '';
    for (const [i, p, v] of R) { if (last != null && p !== last) { e = carry = p > last ? 1 : -1; if (!moved) at0 = hm(i, s); moved = true; } if (!moved && last != null) { same++; vol += v; } last = p; a += e * v; b += carry * v; }
    console.log('盤｜', d, s === 'd' ? '日盤' : '夜盤', m, '筆數', R.length, '口數', R.reduce((x, r) => x + r[2], 0), '｜上一盤最後', p0, '第一筆', R[0][1], '｜開盤同價', same, '筆', vol, '口', '｜重新開始', a, '｜接著算', b, a === b ? '' : '← 不同', '｜開頭 5、15、30、60 分的筆數', [5, 15, 30, 60].map(k => R.filter(r => r[0] < k).length).join(' '), s === 'n' ? '｜半夜 12 點以後 ' + R.filter(r => r[0] >= 540).length + ' 筆' : ''); }
}
