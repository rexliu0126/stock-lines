// 控價流程，日K。網頁和資料整理都用這一份
// bars: [{d, o, h, l, c, z}]，d 是日期序號，z 是那一天的作手（張）；z 是 null 代表那天沒有資料
(function (root) {
  const DAY = 864e5, ymd = d => { const t = new Date(d * DAY); return [t.getUTCFullYear(), t.getUTCMonth()]; };
  // 每一天屬於哪一期：每月第三個星期三結算，遇到休市就順延到下一個交易日，結算隔天算新的一期
  function calendar(days) {
    const S = {}, third = k => { const y = Math.floor(k / 12), m = k % 12, w = new Date(Date.UTC(y, m, 1)).getUTCDay(), t = Date.UTC(y, m, 1 + (3 - w + 7) % 7 + 14) / DAY; return t < days[0] ? t : days.find(d => d >= t) ?? t; };
    return d => { const [y, m] = ymd(d), k = y * 12 + m; S[k] ??= third(k); return k + (d > S[k] ? 1 : 0); };
  }
  // 線的種類：bc 多方控價、sc 空方控價、bt 多方套牢、st 空方套牢
  // init 是每一期開始時的環境，只有台指期日K 用得到（個股從 0 開始）
  function run(all, cal, init = {}) {
    const n = all.length, per = all.map(b => cal(b.d)), lines = [], signals = [];
    let start = all.findIndex(b => b.z != null); if (start < 0) return { lines, signals, env: 0, bc: null, sc: null, traps: [], last: null, start: n, none: true };
    // 只從有作手的那一期開始畫。資料從一期的中間開始也照畫（例如剛上市的股票）
    let env = init[per[start]] ?? 0, bigBuy = 0, bigSell = 0, bc = null, sc = null, traps = [], last = null, s = start;
    const open = (kind, y, i) => { const l = { kind, y, from: i, to: null, why: null }; lines.push(l); return l; }, close = (l, i, why) => { l.to = i; l.why = why; };
    for (let i = start; i < n; i++) {
      const b = all[i], z = b.z ?? 0;
      if (i > start && per[i] !== per[i - 1]) { for (const l of [bc, sc, ...traps]) if (l) close(l, i, 'reset'); bc = sc = last = null; traps = []; env = init[per[i]] ?? 0; bigBuy = bigSell = 0; s = i; }
      env += z;
      // 解套：收盤越過虛線
      traps = traps.filter(t => { const gone = t.kind === 'bt' ? b.c > t.y : b.c < t.y; if (gone) close(t, i, 'free'); return !gone; });
      if (last && last.on && (last.side === 1 ? b.c < last.line : b.c > last.line)) { last.on = false; last.off = i; }
      // 控價：環境同方向時，作手最大那一天的高低中間價。出現更大的才換，解套後最大值不重算
      const mid = (b.h + b.l) / 2;
      if (env > 0 && z > bigBuy) { if (bc) close(bc, i, 'replaced'); bigBuy = z; bc = open('bc', mid, i); }
      if (env < 0 && -z > bigSell) { if (sc) close(sc, i, 'replaced'); bigSell = -z; sc = open('sc', mid, i); }
      // 套牢：收盤穿過控價
      let x = false, y = false;
      if (bc && b.c < bc.y) { close(bc, i, 'broken'); bc = null; x = true; traps.push(open('bt', b.h, i)); }
      if (sc && b.c > sc.y) { close(sc, i, 'broken'); sc = null; y = true; traps.push(open('st', b.l, i)); }
      const side = y && !x ? 1 : x && !y ? -1 : 0;
      if (side) { last = { i, side, price: b.c, line: side === 1 ? b.l : b.h, on: true, off: null }; signals.push(last); }
    }
    return { lines, signals, env, bc, sc, traps, last, start: s, first: start, none: false };
  }
  root.TRAP = { run, calendar };
})(typeof globalThis !== 'undefined' ? globalThis : this);
