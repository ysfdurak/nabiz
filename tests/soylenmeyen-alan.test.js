// Dosyanın ya da isteğin söylemediği alan var olan maddeyi değiştirmez (yarış, 27 Aralık 2026): `Tip;Kod;Madde` sütunlu dosya emniyet
// işaretini, rengi ve arıza türünü sessizce siliyordu. Beklenen değerler elle yazılan KURUM listesinden gelir, koddan değil.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { arizaDefteriIstemcisi } from '../server/entegrasyon.js';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';

const kok = join(dirname(fileURLToPath(import.meta.url)), '..');
// kod, metin, renk, emniyet, tür, pasif
const KURUM = [['fren', 'Servis freni ilk basışta tutuyor', 'kirmizi', true, 'FL-FRN', false], ['mast', 'Direk rulmanı ses yapmıyor', 'kirmizi', false, 'FL-HID', false],
  ['ayna', 'Dikiz aynası temiz', 'beyaz', false, null, false], ['kemer', 'Emniyet kemeri kilitleniyor', 'kirmizi', true, null, false], ['tup', 'Yangın tüpü yerinde', 'beyaz', false, null, true]];
const govde = (l) => l.map(([kod, metin, renk, emniyet, tur, pasif]) => ({ kod, metin, renk, emniyet, tur, pasif }));
async function kur(liste = KURUM) {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-sa-')), DAKIKALIK_ISTEK: '1000', APP_URL: 'https://nabiz.ornek.test/' });
  const store = openStore(join(config.dataDir, 'n.db')), ariza = arizaDefteriIstemcisi({}), ana = anaVeriKaynagi({ store, ariza, kok });
  const app = createApp({ config, store, ana: ana.al, ariza, simdi: () => Date.parse('2026-12-27T09:00:00+03:00') });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  let cerez = '';
  const iste = async (yol, json) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${yol}`, { method: json ? 'POST' : 'GET', headers: { cookie: cerez, ...(json ? { 'content-type': 'application/json' } : {}) }, body: json && JSON.stringify(json) });
    const yeni = r.headers.getSetCookie().map((c) => c.split(';')[0]);
    if (yeni.length) cerez = yeni.join('; ');
    const g = await r.json();
    return { durum: r.status, ...g };
  };
  await iste('/v1/baslangic');
  const kaydet = (l, ek = {}) => iste('/v1/tanimlar/kontrol', { kisi: 'K-EYILDIRIM', tip: 'forklift', liste: l, ...ek });
  const hazir = (await iste('/v1/tanimlar')).kontrolListeleri.forklift.map((m) => `forklift/${m.kod}`);
  if (liste) assert.equal((await kaydet(govde(liste), { kapatOnay: hazir })).durum, 200);
  return { iste, kaydet, ice: (csv, ek = {}) => iste('/v1/tanimlar/kontrol/ice', { kisi: 'K-EYILDIRIM', csv, ...ek }), varsayilan: (ek) => iste('/v1/tanimlar/kontrol/varsayilan', { kisi: 'K-EYILDIRIM', tip: 'forklift', ...ek }),
    oku: async () => (await iste('/v1/tanimlar')).kontrolListeleri.forklift.filter((m) => KURUM.some(([k]) => k === m.kod)).map((m) => [m.kod, m.metin, m.renk, !!m.emniyet, m.tur ?? null, !!m.pasif]),
    kapat: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
const TR = { renk: { kirmizi: 'kırmızı', beyaz: 'beyaz' } };
const HUCRE = { Tip: () => 'forklift', Kod: (m) => m[0], Madde: (m) => m[1], Renk: (m) => TR.renk[m[2]], Emniyet: (m) => (m[3] ? 'evet' : 'hayır'), 'Arıza türü': (m) => m[4] ?? '', Durum: (m) => (m[5] ? 'pasif' : 'aktif') };
const dosya = (sutunlar, liste = KURUM, hucre = {}) => [sutunlar, ...liste.map((m) => sutunlar.map((s) => (hucre[s] ?? HUCRE[s])(m)))].map((r) => r.join(';')).join('\r\n');

test('dosyada olmayan sütun hiçbir maddeyi değiştirmez: sütunların her alt kümesi (kodlu, kodsuz)', async () => {
  const w = await kur();
  try {
    const secmeli = ['Renk', 'Emniyet', 'Arıza türü', 'Durum'];
    for (const kodlu of [true, false]) for (let b = 0; b < 16; b++) {
      const sutunlar = ['Tip', ...(kodlu ? ['Kod'] : []), 'Madde', ...secmeli.filter((_, i) => b & (1 << i))];
      const d = await w.ice(dosya(sutunlar), { dene: true }), r = await w.ice(dosya(sutunlar));
      assert.equal(r.durum, 200, `${sutunlar}: ${r.hata}`);
      assert.deepEqual(await w.oku(), KURUM, sutunlar.join(';'));
      assert.deepEqual([d.emniyetSoru, d.emniyetKalkan, d.uyarilar, d.kapanacak.sayi], [[], [], [], 0], sutunlar.join(';'));
      assert.equal(d.eksikSutun.sutunlar.length, 4 - sutunlar.filter((x) => secmeli.includes(x)).length);
    }
    // Yeni madde: söylenmeyen alanlar varsayılan (beyaz, emniyetsiz); var olanlar yerinde
    assert.equal((await w.ice(dosya(['Tip', 'Kod', 'Madde'], [...KURUM, ['korna', 'Korna duyuluyor']]))).durum, 200);
    const y = (await w.iste('/v1/tanimlar')).kontrolListeleri.forklift.find((m) => m.kod === 'korna');
    assert.deepEqual([y.renk, !!y.emniyet, y.tur ?? null], ['beyaz', false, null]);
    assert.deepEqual(await w.oku(), KURUM);
  } finally { await w.kapat(); }
});

test('Emniyet hücresi boşsa işaret onaysız kalkmaz; önizleme maddeyi adıyla söyler, onay yalnız adı geçeni kaldırır', async () => {
  const w = await kur();
  try {
    const SUTUN = ['Tip', 'Kod', 'Madde', 'Renk', 'Emniyet', 'Arıza türü', 'Durum'], bos = dosya(SUTUN, KURUM, { Emniyet: () => '' });
    const d = await w.ice(bos, { dene: true });
    assert.deepEqual(d.emniyetSoru.map((m) => [m.anahtar, m.metin]), [['forklift/fren', KURUM[0][1]], ['forklift/kemer', KURUM[3][1]]]);
    assert.equal((await w.ice(bos)).durum, 200);
    assert.deepEqual(await w.oku(), KURUM, 'onaysız: işaret kalır');
    assert.equal((await w.ice(bos, { emniyetOnay: ['forklift/kemer'] })).durum, 200);
    assert.deepEqual((await w.oku()).filter((m) => m[3]).map((m) => m[0]), ['fren']);
    // Açık "hayır" istektir: onay sormadan kalkar ama önizlemede görünür
    const hayir = dosya(SUTUN, KURUM, { Emniyet: () => 'hayır' }), h = await w.ice(hayir, { dene: true });
    assert.deepEqual([h.emniyetSoru, h.emniyetKalkan.map((m) => m.kod)], [[], ['fren']]);
    assert.equal((await w.ice(hayir)).durum, 200);
    assert.equal((await w.oku()).some((m) => m[3]), false);
  } finally { await w.kapat(); }
});

test('Emniyet ve Durum hücresindeki tanınmayan söz "hayır" ya da "aktif" sayılmaz: satır numarasıyla söylenir', async () => {
  const w = await kur();
  try {
    const SUTUN = ['Tip', 'Kod', 'Madde', 'Renk', 'Emniyet', 'Durum'];
    for (const [s, soz] of [['Emniyet', 'bilinmiyor'], ['Emniyet', '?'], ['Durum', 'sökülmüş']]) {
      const r = await w.ice(dosya(SUTUN, KURUM, { [s]: (m) => (m[0] === 'mast' ? soz : HUCRE[s](m)) }));
      assert.equal(r.durum, 400); assert.match(r.hata, /^3\. satır/);
      assert.deepEqual(await w.oku(), KURUM);
    }
  } finally { await w.kapat(); }
});

test('ekran ve API: gönderilmeyen alan korunur; hazır listeye dönüş emniyet işaretini onaysız kaldırmaz', async () => {
  const w = await kur();
  try {
    assert.equal((await w.kaydet(KURUM.map(([kod, metin]) => ({ kod, metin })))).durum, 200);
    assert.deepEqual(await w.oku(), KURUM);
    assert.equal((await w.kaydet(KURUM.map(([kod, metin]) => ({ kod, metin, emniyet: 'evet' })))).durum, 400, 'emniyet yalnız true ya da false');
    // Hazır listedeki "aku" emniyet maddesi değildir; kurum işaretlemiş
    const h = (await w.iste('/v1/tanimlar')).kontrolListeleri.forklift.filter((m) => m.kod === 'aku');
    assert.equal((await w.kaydet([...govde(KURUM), { ...h[0], pasif: false, emniyet: true }])).durum, 200);
    const d = await w.varsayilan({ dene: true });
    assert.deepEqual(d.emniyetSoru.map((m) => m.anahtar), ['forklift/aku']);
    const aku = (r) => r.kontrolListeleri.forklift.find((m) => m.kod === 'aku');
    assert.equal(aku(await w.varsayilan({ kapatOnay: d.kapanacak.kapanacak })).emniyet, true);
    assert.equal(aku(await w.varsayilan({ kapatOnay: d.kapanacak.kapanacak, emniyetOnay: ['forklift/aku'] })).emniyet, undefined);
  } finally { await w.kapat(); }
});

test('kısa satır notu yalnız sonuç değişebilecekse çıkar: türü kayıtlı maddenin satırı kesilmişse', async () => {
  const w = await kur();
  try {
    const BAS = 'Tip;Kod;Madde;Renk;Emniyet;Arıza türü;Durum\r\n';
    const not = async (satirlar) => (await w.ice(BAS + satirlar.join('\r\n'), { dene: true })).uyarilar.map((u) => [u.kod, u.sayi, u.ilk]);
    const s = KURUM.slice(0, 4).map((m) => `forklift;${m[0]};${m[1]};${TR.renk[m[2]]};${m[3] ? 'evet' : 'hayır'}`);
    assert.deepEqual(await not([`${s[0]};FL-FRN;`, `${s[1]};FL-HID;`, s[2], s[3]]), []);
    assert.deepEqual(await not([`${s[0]};FL-FRN;`, s[1], s[2], s[3]]), [['alan-dolduruldu', 1, 3]], 'mast maddesinin FL-HID türü düşmüş');
    assert.deepEqual(await not([`${s[0]};FL-FRN;`, `${s[1]};FL-HID;`, s[2], 'forklift;kemer;Emniyet kem']), [['alan-dolduruldu', 1, 5]], 'satır yarıda kesilmiş');
  } finally { await w.kapat(); }
});

test('K3: "KIL" ile "KİL" yazılan maddeler ayrıdır; yalnız biri kayıtlıysa eşleşme önizlemede söylenir', async () => {
  const w = await kur([...KURUM, ['kil_a', 'KIL fırça yerinde', 'kirmizi', true, null, false]]);
  try {
    const oku = async () => (await w.iste('/v1/tanimlar')).kontrolListeleri.forklift.filter((m) => /fırça yerinde/i.test(m.metin) && !m.pasif).map((m) => [m.kod === 'kil_a', m.metin, m.renk, !!m.emniyet]);
    const tek = await w.ice(dosya(['Tip', 'Madde'], [...KURUM, ['', 'KİL fırça yerinde']]), { dene: true });
    assert.deepEqual([tek.yakinAdlar, tek.kapanacak.sayi], [[{ yazilan: 'KİL fırça yerinde', eslesen: 'KIL fırça yerinde' }], 0]);
    // İkisi de dosyada: İ'li satır önce gelse de kayıtlı madde kendi satırına bağlanır, öteki yeni maddedir
    const iki = dosya(['Tip', 'Madde', 'Renk'], [...KURUM, ['', 'KİL fırça yerinde', 'beyaz'], ['', 'KIL fırça yerinde', 'kirmizi']]);
    assert.deepEqual((await w.ice(iki, { dene: true })).yakinAdlar, []);
    assert.equal((await w.ice(iki)).durum, 200);
    assert.deepEqual(await oku(), [[false, 'KİL fırça yerinde', 'beyaz', false], [true, 'KIL fırça yerinde', 'kirmizi', true]]);
    assert.deepEqual((await w.ice(dosya(['Tip', 'Madde'], [['', 'kıl FIRÇA yerinde']]), { dene: true })).yakinAdlar, [], 'yalnız büyük küçük harf farkı söylenmez');
  } finally { await w.kapat(); }
});

test('tip sütunundaki ad, harfleri indirgenince başka tipin koduna denk gelse de adın sahibi tipe yazılır', async () => {
  for (const ters of [false, true]) {
    const tipler = { kil_tasiyici: 'KIL taşıyıcı', arac_b: 'KİL taşıyıcı' }, ana = JSON.parse(readFileSync(join(kok, 'veri', 'ana-veriler.json'), 'utf8'));
    const l = Object.entries(tipler).map(([k, ad]) => [k, { ...ana.tipler.forklift, ad }]);
    ana.tipler = { ...ana.tipler, ...Object.fromEntries(ters ? l.reverse() : l) };
    const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-tip-')), 'n.db')), servis = servisOlustur({ store, ana: () => ana, ariza: arizaDefteriIstemcisi({}), simdi: () => 0 });
    const ice = (tip, ek) => servis.kontrolCsvIce('ana', { kisi: 'K-EYILDIRIM', csv: `Tip;Madde\r\n${tip};Ayna temiz\r\n`, dene: true, ...ek });
    for (const [yazilan, tip] of [['KİL taşıyıcı', 'arac_b'], ['KIL taşıyıcı', 'kil_tasiyici'], ['kıl TAŞIYICI', 'kil_tasiyici'], ['kil_tasiyici', 'kil_tasiyici']]) {
      const d = ice(yazilan); assert.deepEqual([d.ozet.map((x) => x.tip), d.yakinAdlar], [[tip], []], yazilan);
    }
    assert.throws(() => ice('kil tasiyici'), /tip tanınmıyor/, 'iki tipe de uyan yazım seçilmez');
    assert.throws(() => servis.kontrolCsvIce('ana', { kisi: 'K-EYILDIRIM', csv: 'Tip;Madde;Emniyet;Emniyet\r\nforklift;Ayna temiz;evet;hayır\r\n', dene: true }), /"Emniyet" ve "Emniyet" sütunları/);
    assert.throws(() => servis.kontrolCsvIce('ana', { kisi: 'K-EYILDIRIM', csv: 'Tip;Madde;Emniyet;Safety\r\nforklift;Ayna temiz;hayır;yes\r\n', dene: true }), /"Emniyet" ve "Safety" sütunları/);
    store.close();
  }
});
