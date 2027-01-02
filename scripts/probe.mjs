// 下載被拒絕時，看對方回了什麼（只看一次，不重試）。exam.txt 第一行寫 probe、第二行寫網址（逗號隔開，只能是期交所的）
for (const u of (process.env.DAYS || '').split(',').filter(u => /^https:\/\/([a-z0-9-]+\.)*taifex\.com\.tw\//.test(u)).slice(0, 3)) {
  try { const r = await fetch(u, { signal: AbortSignal.timeout(40000), redirect: 'manual' }), h = Object.fromEntries(r.headers), b = Buffer.from(await r.arrayBuffer()), zip = b[0] === 0x50 && b[1] === 0x4b;
    console.log('看', u, 'HTTP', r.status, JSON.stringify({ server: h.server, type: h['content-type'], retry: h['retry-after'], location: h.location, via: h.via }), b.length, '位元組'); if (!zip) console.log('內容', b.toString('utf8').replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 700)); else console.log('內容 壓縮檔');
  } catch (e) { console.log('看', u, '連不上', e.message, e.cause?.code || ''); }
  await new Promise(r => setTimeout(r, 3000));
}
