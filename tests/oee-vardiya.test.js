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
import { VARDIYALAR, araliktakiVardiyalar, takvimKur, vardiyaBul } from '../src/cekirdek/vardiya.js';

const SIMDI = Date.parse('2026-11-26T20:00:00+03:00');
const kayit = (tur, baslangic, bitis, vardiya, kayip = 'ariza') => ({ id: `S-${tur}-${baslangic}`, tur: { kod: tur, ad: tur }, kayip: { kod: kayip }, vardiya, baslangic: `2026-11-${baslangic}:00+03:00`,
  bitis: bitis && `2026-11-${bitis}:00+03:00`, sure_dk: bitis ? (Date.parse(`2026-11-${bitis}:00+03:00`) - Date.parse(`2026-11-${baslangic}:00+03:00`)) / 60_000 : null });
// Vardiyalar: 3 = 00:00–08:00, 1 = 08:00–16:00, 2 = 16:00–24:00
const KAYITLAR = [kayit('FL-HID', '23T23:30', '24T17:00', 2), kayit('FL-ELK', '24T09:00', '24T09:20', 1), kayit('FL-LAS', '22T10:00', '22T11:00', 1), kayit('FL-FRN', '26T14:00', null, 1)];
const satir = (gun, vardiya, durus_dk) => ({ gun, vardiya, ekipman: 'FL-01', tip: 'forklift', planli_dk: 480, durus_dk, uretilen: durus_dk < 480 ? 100 : 0, hatali: 0 });
const URETIM = { donemGun: 30, tipler: { forklift: { idealHiz: 30, vardiyalar: [1, 2, 3] } }, satirlar: [satir('2026-11-24', 3, 480), satir('2026-11-24', 1, 480), satir('2026-11-24', 2, 60)] };

async function kur({ kayitlar = KAYITLAR, uretim = URETIM, takvim, sinir = 1000 } = {}) {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-oee-')), APP_URL: 'https://nabiz.ornek.test/' }), store = openStore(join(config.dataDir, 'n.db'));
  // Arıza Defteri gibi: yalnız istenen günlerde BAŞLAYAN kayıtlar gelir
  const arizalarDonem = async (e, bas, bit) => {
    const l = kayitlar.filter((k) => k.baslangic.slice(0, 10) >= bas && k.baslangic.slice(0, 10) <= bit).sort((x, y) => y.baslangic.localeCompare(x.baslangic));
    return { devamiVar: l.length > sinir, kayitlar: l.slice(0, sinir) };
  };
  const ariza = { acik: true, yazabilir: false, uretim: async () => uretim, arizalarDonem };
  const al = anaVeriKaynagi({ store, ariza: { acik: false }, kok }).al;
  const app = createApp({ config, store, ana: () => { const a = al(); takvimKur(takvim); return a; }, ariza, analiz: { acik: false }, simdi: () => SIMDI });
  const s = createServer(app.handle); await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const taban = `http://127.0.0.1:${s.address().port}`, cerez = (await fetch(taban + '/v1/baslangic')).headers.getSetCookie()[0]?.split(';')[0];
  return { oee: async (q) => { const r = await fetch(`${taban}/v1/oee/FL-01?${q}`, { headers: cerez ? { cookie: cerez } : {} }); assert.equal(r.status, 200); return r.json(); }, kapat: () => { takvimKur(); return new Promise((r) => s.close(r)); } };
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

// Vardiya saatleri değişik tesis: üretim satırının duruşu, Arıza Defteri gibi, kaydın vardiyayla kesişiminden
function tesis(vardiyalar, araliklar) {
  const takvim = { vardiyalar }; takvimKur(takvim);
  const ms = (t) => Date.parse(`2026-11-${t}:00+03:00`), kayitlar = araliklar.map(([b, s]) => kayit('FL-HID', b, s, vardiyaBul(ms(b)).no));
  const satirlar = ['2026-11-23', '2026-11-24', '2026-11-25'].flatMap((gun) => VARDIYALAR.map((v) => satir(gun, v.no, araliklar.reduce((t, [b, s]) => t + araliktakiVardiyalar(ms(b), ms(s)).reduce((n, x) => n + (x.gun === gun && x.no === v.no ? x.ortakMs / 60_000 : 0), 0), 0))));
  takvimKur();
  return { kayitlar, takvim, uretim: { ...URETIM, tipler: { forklift: { idealHiz: 30, vardiyalar: vardiyalar.map((v) => v.no) } }, satirlar } };
}
const IKI = [{ no: 1, basSaat: 7, bitSaat: 15 }, { no: 2, basSaat: 15, bitSaat: 23 }], GECE = [...IKI, { no: 3, basSaat: -1, bitSaat: 7 }];
const toplam = (v) => v.turler.reduce((t, x) => t + x.sureDk, 0);

test('kart ile liste aynı pencere: vardiya dışı saat ve ertesi güne ait gece dakika yazmaz', async () => {
  for (const [ad, vardiyalar, araliklar, dk, adet] of [
    ['iki vardiya, gece süren arıza', IKI, [['23T22:00', '24T09:00']], 120, 0],
    ['23–07 gecesi', GECE, [['23T23:10', '24T01:00'], ['24T23:20', '25T01:00']], 110, 1],
  ]) {
    const { oee, kapat } = await kur(tesis(vardiyalar, araliklar));
    try {
      const g = 'bas=2026-11-24&bit=2026-11-24', v = await oee(g);
      assert.deepEqual([v.ozet.durusDk, toplam(v), v.turler.reduce((t, x) => t + x.adet, 0)], [dk, dk, adet], ad);
      for (const x of vardiyalar) { const y = await oee(`${g}&vardiya=${x.no}`); assert.equal(toplam(y), y.ozet.durusDk, `${ad}, ${x.no}. vardiya`); }
    } finally { await kapat(); }
  }
});

test('"kesildi" yalnız istenen dönemin kaydı eksikse söylenir', async () => {
  const kayitlar = [...KAYITLAR, ...Array.from({ length: 6 }, (_, i) => kayit('FL-FRN', `1${i}T10:00`, `1${i}T10:30`, 1))];
  const { oee, kapat } = await kur({ kayitlar, sinir: 5 });
  try {
    assert.equal((await oee('bas=2026-11-24&bit=2026-11-26')).kayitKesildi, false, 'yalnız geriye bakış kesildi');
    assert.equal((await oee('bas=2026-11-10&bit=2026-11-26')).kayitKesildi, true);
  } finally { await kapat(); }
});
