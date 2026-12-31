// Ekipman OEE'de vardiya seçilince (1 Ocak 2027): önceki vardiyada başlayan arıza duruşta 480 dk sayılıyor, altındaki listede yoktu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, kok } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';

const SIMDI = Date.parse('2026-11-26T20:00:00+03:00');
const kayit = (tur, baslangic, bitis, vardiya, kayip = 'ariza') => ({ id: `S-${tur}-${baslangic}`, tur: { kod: tur, ad: tur }, kayip: { kod: kayip }, vardiya, baslangic: `2026-11-${baslangic}:00+03:00`,
  bitis: bitis && `2026-11-${bitis}:00+03:00`, sure_dk: bitis ? (Date.parse(`2026-11-${bitis}:00+03:00`) - Date.parse(`2026-11-${baslangic}:00+03:00`)) / 60_000 : null });
// Vardiyalar: 3 = 00:00–08:00, 1 = 08:00–16:00, 2 = 16:00–24:00
const KAYITLAR = [kayit('FL-HID', '23T23:30', '24T17:00', 2), kayit('FL-ELK', '24T09:00', '24T09:20', 1), kayit('FL-LAS', '22T10:00', '22T11:00', 1), kayit('FL-FRN', '26T14:00', null, 1)];
const satir = (gun, vardiya, durus_dk) => ({ gun, vardiya, ekipman: 'FL-01', tip: 'forklift', planli_dk: 480, durus_dk, uretilen: durus_dk < 480 ? 100 : 0, hatali: 0 });
const URETIM = { donemGun: 30, tipler: { forklift: { idealHiz: 30, vardiyalar: [1, 2, 3] } }, satirlar: [satir('2026-11-24', 3, 480), satir('2026-11-24', 1, 480), satir('2026-11-24', 2, 60)] };

async function kur() {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-oee-')), APP_URL: 'https://nabiz.ornek.test/' }), store = openStore(join(config.dataDir, 'n.db'));
  // Arıza Defteri gibi: yalnız istenen günlerde BAŞLAYAN kayıtlar gelir
  const arizalarDonem = async (e, bas, bit) => ({ devamiVar: false, kayitlar: KAYITLAR.filter((k) => k.baslangic.slice(0, 10) >= bas && k.baslangic.slice(0, 10) <= bit) });
  const ariza = { acik: true, yazabilir: false, uretim: async () => URETIM, arizalarDonem };
  const app = createApp({ config, store, ana: anaVeriKaynagi({ store, ariza: { acik: false }, kok }).al, ariza, analiz: { acik: false }, simdi: () => SIMDI });
  const s = createServer(app.handle); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const taban = `http://127.0.0.1:${s.address().port}`, cerez = (await fetch(taban + '/v1/baslangic')).headers.getSetCookie()[0]?.split(';')[0];
  return { oee: async (q) => { const r = await fetch(`${taban}/v1/oee/FL-01?${q}`, { headers: cerez ? { cookie: cerez } : {} }); assert.equal(r.status, 200); return r.json(); }, kapat: () => new Promise((r) => s.close(r)) };
}
const oz = (v) => v.turler.map((t) => [t.kod, t.adet, t.sureDk, t.oncedenDk]);

test('vardiya seçilince önceki vardiyada başlayan arıza, o vardiyadaki dakikasıyla listelenir', async () => {
  const { oee, kapat } = await kur();
  try {
    const g = 'bas=2026-11-24&bit=2026-11-24';
    const [v1, v2, v3, hepsi] = [await oee(g + '&vardiya=1'), await oee(g + '&vardiya=2'), await oee(g + '&vardiya=3'), await oee(g)];
    assert.equal(v1.ozet.durusDk, 480);
    assert.deepEqual(oz(v1), [['FL-HID', 0, 480, 480], ['FL-ELK', 1, 20, 0]], 'önceden boştu');
    assert.deepEqual([oz(v3), oz(v2)], [[['FL-HID', 0, 480, 480]], [['FL-HID', 0, 60, 60]]]);
    const iki = await oee('bas=2026-11-23&bit=2026-11-24&vardiya=2');
    assert.deepEqual(oz(iki), [['FL-HID', 1, 90, 0]], 'arıza bir kez, başladığı vardiyada sayılır; dakikası 1.050 değil 2. vardiyalara düşen 30 + 60');
    assert.equal(v1.kayitSayisi, 2);
    // Üç vardiyanın dakikası ve adedi süzgeçsiz sayıya eşit
    const topla = (l, k) => l.reduce((t, v) => t + v.turler.reduce((n, x) => n + x[k], 0), 0);
    for (const k of ['adet', 'sureDk']) assert.equal(topla([v1, v2, v3], k), topla([hepsi], k), k);
    assert.deepEqual(oz(hepsi), [['FL-HID', 0, 1020, 1020], ['FL-ELK', 1, 20, 0]]);
  } finally { await kapat(); }
});

test('dönemden önce başlayıp dönemde bitmeyen kayıt listede yok; süren kayıt şu ana kadar sayılır', async () => {
  const { oee, kapat } = await kur();
  try {
    assert.deepEqual(oz(await oee('bas=2026-11-25&bit=2026-11-25')), []);
    assert.deepEqual(oz(await oee('bas=2026-11-26&bit=2026-11-26&vardiya=2')), [['FL-FRN', 0, 240, 240]]);
    assert.deepEqual(oz(await oee('bas=2026-11-22&bit=2026-11-22')), [['FL-LAS', 1, 60, 0]]);
  } finally { await kapat(); }
});
