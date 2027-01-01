// 1 Ocak 2027 denetimi: gece yarısını aşan vardiya, bakım sırasındaki arıza, kesilen Pareto, görünmez açıklama, bayat kontrol listesi.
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
import { kontrolListesiDogrula } from '../src/cekirdek/kurallar.js';
import { takvimKur } from '../src/cekirdek/vardiya.js';

const SIMDI = Date.parse('2026-11-26T20:00:00+03:00');
const kayit = (tur, bas, bit, vardiya, kayip = 'ariza') => ({ id: `S-${tur}-${bas}`, tur: { kod: tur, ad: tur }, kayip: { kod: kayip }, vardiya, baslangic: `2026-11-${bas}:00+03:00`, bitis: bit && `2026-11-${bit}:00+03:00`,
  sure_dk: bit ? (Date.parse(`2026-11-${bit}:00+03:00`) - Date.parse(`2026-11-${bas}:00+03:00`)) / 60_000 : null });
const satir = (gun, vardiya, planli_dk, durus_dk) => ({ gun, vardiya, ekipman: 'FL-01', tip: 'forklift', planli_dk, durus_dk, uretilen: 100, hatali: 0 });

async function kur(t, { kayitlar = [], satirlar = [], vardiyalar = [1, 2, 3], takvim, ozet } = {}) {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-ocak-')), APP_URL: 'https://nabiz.ornek.test/' }), store = openStore(join(config.dataDir, 'n.db'));
  const uretim = { donemGun: 30, tipler: { forklift: { idealHiz: 30, vardiyalar } }, satirlar };
  const arizalarDonem = async (_e, bas, bit) => ({ devamiVar: false, kayitlar: kayitlar.filter((k) => k.baslangic.slice(0, 10) >= bas && k.baslangic.slice(0, 10) <= bit) });
  const ariza = { acik: true, yazabilir: false, uretim: async () => uretim, arizalarDonem, ozet: async () => ozet };
  const al = anaVeriKaynagi({ store, ariza: { acik: false }, kok }).al;
  const app = createApp({ config, store, ana: () => { const a = al(); takvimKur(takvim); return a; }, ariza, analiz: { acik: false }, simdi: () => SIMDI });
  const s = createServer(app.handle); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => { takvimKur(); return new Promise((r) => s.close(r)); });
  const taban = `http://127.0.0.1:${s.address().port}`, cerez = (await fetch(taban + '/v1/baslangic')).headers.getSetCookie()[0]?.split(';')[0];
  return async (yol, govde) => { const r = await fetch(taban + yol, { method: govde ? 'POST' : 'GET', headers: { ...(cerez ? { cookie: cerez } : {}), ...(govde ? { 'content-type': 'application/json' } : {}) }, body: govde && JSON.stringify(govde) }); return { durum: r.status, v: await r.json() }; };
}
const oz = (v) => v.turler.map((x) => [x.kod, x.adet, x.sureDk]);

test('gece yarısını aşan akşam vardiyasında son günün 00:30 arızası listede de var; ertesi günün arızası yok', async (t) => {
  const takvim = { vardiyalar: [{ no: 1, basSaat: 8, bitSaat: 17 }, { no: 2, basSaat: 17, bitSaat: 26 }] };
  const iste = await kur(t, { takvim, vardiyalar: [1, 2], satirlar: [satir('2026-11-24', 1, 540, 0), satir('2026-11-24', 2, 540, 30), satir('2026-11-25', 1, 540, 20)],
    kayitlar: [kayit('FL-HID', '25T00:30', '25T01:00', 2), kayit('FL-LAS', '25T09:00', '25T09:20', 1)] });
  const g = '/v1/oee/FL-01?bas=2026-11-24&bit=2026-11-24';
  for (const ek of ['', '&vardiya=2']) { const { v } = await iste(g + ek); assert.deepEqual([v.ozet.durusDk, oz(v)], [30, [['FL-HID', 1, 30]]], ek); }
  assert.deepEqual(oz((await iste(g + '&vardiya=1')).v), []);
  assert.deepEqual(oz((await iste('/v1/oee/FL-01?bas=2026-11-25&bit=2026-11-25')).v), [['FL-LAS', 1, 20]], '00:30 önceki günün');
});

test('planlı bakım sırasındaki arıza listede de duruş dakikası yazmaz (Arıza Defteri durus_dk ile aynı)', async (t) => {
  const iste = await kur(t, { satirlar: [satir('2026-11-24', 1, 240, 60)],
    kayitlar: [kayit('FL-PLN', '24T08:00', '24T12:00', 1, 'planli'), kayit('FL-HID', '24T09:00', '24T11:00', 1), kayit('FL-FRN', '24T11:30', '24T13:00', 1)] });
  const { v } = await iste('/v1/oee/FL-01?bas=2026-11-24&bit=2026-11-24');
  assert.deepEqual([v.ozet.durusDk, oz(v)], [60, [['FL-PLN', 1, 240], ['FL-FRN', 1, 60], ['FL-HID', 1, 0]]]);
});

test('Pareto 10 türden fazlaysa kalanı sayı, süre ve adetle söylenir', async (t) => {
  const pareto = (n) => Array.from({ length: n }, (_, i) => ({ kod: `FL-${i}`, ad: `Tür ${i}`, kayip: 'ariza', adet: 2, durusDk: 100 - i, pay: 0, kumulatif: 1 }));
  for (const [n, diger] of [[13, { tur: 3, durusDk: 90 + 89 + 88, adet: 6 }], [10, null], [0, null]]) {
    const iste = await kur(t, { ozet: { ekipmanlar: [], pareto: pareto(n), kayiplar: [] } });
    const { v } = await iste('/v1/kayip?gun=30');
    assert.deepEqual([v.pareto.length, v.paretoDiger], [Math.min(n, 10), diger]);
  }
});

test('yalnız görünmez karakterden oluşan açıklamayla etiket açılmaz; emoji ve normal metin açılır', async (t) => {
  const iste = await kur(t);
  const ac = (aciklama) => iste('/v1/etiket', { ekipman: 'FL-01', renk: 'beyaz', aciklama, kisi: 'K-O01' });
  for (const bos of ['\u200b', ' \u200b\u2060\ufeff ', '\u00ad', '\u3164', '   ']) { const r = await ac(bos); assert.equal(r.durum, 400, JSON.stringify(bos)); assert.match(r.v.hata, /gerekli/); }
  assert.equal((await ac('Lastik\u200b aşınmış')).durum, 201);
  assert.equal((await ac('⚠️')).durum, 201);
});

test('kontrol listesi: gönderilmeyen metin, renk ve tür sunucudaki gibi kalır; yeni maddede metin zorunlu', () => {
  const onceki = [{ kod: 'hidrolik', metin: 'Hidrolik kaçak yok (yeni metin)', renk: 'kirmizi', tur: 'FL-HID' }, { kod: 'ikaz', metin: 'İkaz lambası', renk: 'beyaz' }];
  const turler = [{ tip: 'forklift', kod: 'FL-HID' }], d = (l) => kontrolListesiDogrula(l, { tip: 'forklift', turler, onceki });
  const r = d([{ kod: 'hidrolik' }, { kod: 'ikaz', metin: 'İkaz lambası ve korna' }]);
  assert.deepEqual([r.hatalar, r.liste], [[], [onceki[0], { kod: 'ikaz', metin: 'İkaz lambası ve korna', renk: 'beyaz' }]]);
  assert.deepEqual(d([{ renk: 'beyaz' }]).hatalar, [{ sira: 1, alan: 'metin' }]);
  assert.deepEqual(d([{ kod: 'hidrolik', metin: '' }]).hatalar, [{ sira: 1, alan: 'metin' }], 'silinen metin eskisine dönmez');
  assert.deepEqual(d([{ kod: 'hidrolik', metin: '\u200b\u200b\u200b' }]).hatalar, [{ sira: 1, alan: 'metin' }]);
});
