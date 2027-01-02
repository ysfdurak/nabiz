// Ortak çatı paket 1 (içe aktarma, web/ice-aktarma.js): kontrol listesi CSV'si artık projenin kendi okuyucusuyla değil
// ortak paketle okunur (22 Aralık 2026). Bölüm 1 ve 2 eski kodda kırmızıydı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, kok } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import { arizaDefteriIstemcisi } from '../server/entegrasyon.js';
import { ornekGecmis } from '../src/cekirdek/ornek.js';
import { anMs } from '../src/cekirdek/zaman.js';

const SIMDI = anMs('2026-12-22', 10, 30);
async function kur() {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-ice-')), APP_URL: 'https://nabiz.ornek.test/' });
  const store = openStore(join(config.dataDir, 'n.db'));
  const ariza = arizaDefteriIstemcisi({});
  const ana = anaVeriKaynagi({ store, ariza, kok });
  const app = createApp({ config, store, ana: ana.al, ariza, simdi: () => SIMDI });
  app.ornekKaynagi(() => ornekGecmis(ana.al(), SIMDI));
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const adres = `http://127.0.0.1:${server.address().port}`;
  let cerez = '';
  const iste = async (yol, json) => {
    const r = await fetch(adres + yol, { method: json ? 'POST' : 'GET', headers: { ...(cerez ? { cookie: cerez } : {}), ...(json ? { 'content-type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined });
    const yeni = r.headers.getSetCookie().map((c) => c.split(';')[0]);
    if (yeni.length) cerez = yeni.join('; ');
    const metin = await r.text();
    return { durum: r.status, metin, govde: (r.headers.get('content-type') || '').includes('json') ? JSON.parse(metin) : null };
  };
  await iste('/v1/baslangic');
  return { iste, ice: (csv, ek = {}) => iste('/v1/tanimlar/kontrol/ice', { kisi: 'K-EYILDIRIM', csv, ...ek }), kapat: () => new Promise((r) => server.close(r)) };
}
const BAS = 'Tip;Kod;Madde;Renk;Emniyet;Arıza türü;Durum\r\n';

test('tarayıcı dosyayı bayt olarak okuyup ortak paketle çözer (Windows-1254)', async () => {
  const kaynak = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(kaynak, /await f\.text\(\)/, 'File.text() 1254 dosyada Türkçe harfleri sessizce bozar');
  assert.match(kaynak, /metinCoz\(new Uint8Array\(await f\.arrayBuffer\(\)\)\)/);
  const { metinCoz } = await import('../web/ice-aktarma.js');
  // Türkçe Excel "CSV (virgülle ayrılmış)": "Çatal uçları sağlam"
  const bayt = Uint8Array.from([0xC7, 0x61, 0x74, 0x61, 0x6C, 0x20, 0x75, 0xE7, 0x6C, 0x61, 0x72, 0xFD, 0x20, 0x73, 0x61, 0xF0, 0x6C, 0x61, 0x6D]);
  assert.deepEqual(metinCoz(bayt), { metin: 'Çatal uçları sağlam', kodlama: 'windows-1254' });
});

test('hata Excel\'deki satır numarasını söyler: aradaki boş satır sayıyı kaydırmaz', async () => {
  const { ice, kapat } = await kur();
  try {
    const r = await ice(BAS + 'forklift;;Fren tutuyor;kırmızı;evet;;\r\n;;;;;;\r\n\r\nuçak;;Kanat sağlam;beyaz;;;\r\n');
    assert.equal(r.durum, 400);
    assert.match(r.govde.hata, /^5\. satır/);
  } finally { await kapat(); }
});

test('dışa aktarılan dosya geri okunur; formül koruması (\') metne girmez', async () => {
  const { iste, ice, kapat } = await kur();
  try {
    const k = await ice(BAS + "forklift;yuk;\"'+2 °C altında ısıtıcı açık\";beyaz;;;\r\n");
    assert.equal(k.durum, 200, k.metin);
    assert.equal(k.govde.kontrolListeleri.forklift.find((m) => m.kod === 'yuk').metin, '+2 °C altında ısıtıcı açık');
    const disa = (await iste('/v1/disa/kontrol-listeleri.csv')).metin;
    const geri = await ice(disa, { dene: true });
    assert.equal(geri.durum, 200, geri.metin);
  } finally { await kapat(); }
});

test('büyük harfli İngilizce başlık, virgül ayraç; "Örnek" ile başlayan gerçek madde sessizce atılmaz', async () => {
  const { ice, kapat } = await kur();
  try {
    const r = await ice('TYPE,CODE,ITEM,COLOUR,SAFETY\nforklift,num,Örnek koli palette sabit,WHITE,NO\n');
    assert.equal(r.durum, 200, r.metin);
    assert.ok(r.govde.kontrolListeleri.forklift.some((m) => m.kod === 'num' && m.renk === 'beyaz'));
  } finally { await kapat(); }
});

test('boş, başlıksız ve sınırı aşan dosya anlaşılır iletiyle reddedilir', async () => {
  const { ice, kapat } = await kur();
  try {
    assert.equal((await ice('   ')).durum, 400);
    assert.match((await ice('a;b\r\nc;d\r\n')).govde.hata, /Tip.*Madde/);
    assert.match((await ice(BAS)).govde.hata, /en az bir madde/);
  } finally { await kapat(); }
});

// ---- Tam liste akışı (27 Aralık 2026): dosyada olmayan madde onaysız pasif olmaz. Beklenenler elle yazıldı (ilk listedeki kodlar).
const LISTE = ['fren;Fren tutuyor', 'korna;Korna çalışıyor', 'catal;Çatal sağlam', 'lastik;Lastik sağlam', 'isik;Işık yanıyor'];
const csvYap = (satirlar) => 'Tip;Kod;Madde\r\n' + satirlar.map((x) => `forklift;${x}`).join('\r\n');
const aktifler = (g) => g.kontrolListeleri.forklift.filter((m) => !m.pasif).map((m) => m.kod).sort();
const BES = ['catal', 'fren', 'isik', 'korna', 'lastik'];
async function besMadde() {
  const x = await kur();
  const oku = async () => aktifler((await x.iste('/v1/tanimlar')).govde);
  const d = await x.ice(csvYap(LISTE), { dene: true });
  const r = await x.ice(csvYap(LISTE), { kapatOnay: d.govde.kapanacak.kapanacak });
  assert.equal(r.durum, 200, r.metin);
  assert.deepEqual(await oku(), BES);
  return { ...x, oku };
}

test('tam liste: alınamayan ya da kuşkulu satır varken onayla da madde kapanmaz, o satır alınmaz; sağlam satırlar yazılır (4-01, 4-02)', async () => {
  const bozuk = {
    'tırnak sonraki satırı yutmuş, üç sütun': [csvYap(['fren;Fren tutuyor', 'korna;"Korna çalışıyor', 'catal;Çatal sağlam"', 'lastik;Lastik sağlam', 'ayna;Ayna temiz']), 3],
    'tırnak sonraki satırı yutmuş, iki sütun': ['Tip;Madde\r\nforklift;Fren tutuyor\r\nforklift;"Korna çalışıyor\r\nforklift;Çatal sağlam"\r\nforklift;Lastik sağlam\r\nforklift;Ayna temiz', 3],
    'fazla alan, son hücre boş': ['Tip;Kod;Madde;Renk\r\n' + [...LISTE.slice(0, 4), 'ayna;Ayna temiz'].map((x, i) => (i === 2 ? 'forklift;catal;Çatal; sağlam;' : `forklift;${x};beyaz`)).join('\r\n'), 4],
    'ortadan madde düşmüş, satır kısa': ['Tip;Kod;Madde;Renk\r\n' + [...LISTE.slice(0, 4), 'ayna;Ayna temiz'].map((x, i) => (i === 3 ? 'forklift;lastik;beyaz' : `forklift;${x};beyaz`)).join('\r\n'), 5],
  };
  for (const [ad, [csv, satir]] of Object.entries(bozuk)) {
    const { iste, ice, oku, kapat } = await besMadde();
    try {
      const d = await ice(csv, { dene: true });
      assert.equal(d.durum, 200, `${ad}: ${d.metin}`);
      assert.deepEqual(d.govde.engel.satirlar.map((x) => x.satir), [satir], ad);
      assert.equal(d.govde.ozet[0].aktif, 6, `${ad}: önizleme kapanma göstermez (5 + yeni madde)`);
      const r = await ice(csv, { kapatOnay: BES.map((k) => `forklift/${k}`) });
      assert.equal(r.durum, 200, ad);
      assert.deepEqual(r.govde.kapanacak.kapat, [], ad);
      assert.deepEqual((await oku()).filter((k) => BES.includes(k)), BES, `${ad}: beş madde de aktif`);
      const metinler = (await iste('/v1/tanimlar')).govde.kontrolListeleri.forklift.filter((m) => !m.pasif).map((m) => m.metin).sort();
      assert.deepEqual(metinler, [...LISTE.map((x) => x.split(';')[1]), 'Ayna temiz'].sort(), `${ad}: bozuk satır yazılmadı, yeni madde eklendi`);
    } finally { await kapat(); }
  }
  // Alınabilen satır yoksa hata; madde metni boş satırı uygulama zaten reddeder
  const { ice, oku, kapat } = await besMadde();
  try {
    const r = await ice('Tip;Kod;Madde;Renk\r\nforklift;fren;beyaz');
    assert.equal(r.durum, 400);
    assert.match(r.govde.hata, /alınabilen satır yok/);
    assert.equal((await ice(csvYap([...LISTE.slice(0, 4), 'isik;']), {})).durum, 400);
    assert.deepEqual(await oku(), BES);
  } finally { await kapat(); }
});

const HAZIR = [
  ['aku', 'Akü soketi, kablosu ve pabuçları sağlam (ezik, ısınma izi yok)', 'kirmizi', 'FL-AKU', false],
  ['hidrolik', 'Zeminde ve silindirlerde yağ izi yok', 'kirmizi', 'FL-HID', false],
  ['lastik', 'Lastiklerde kesik, parça kopması yok', 'kirmizi', 'FL-LAS', false],
  ['fren', 'Fren ve park freni tutuyor', 'kirmizi', 'FL-FRN', true],
  ['ikaz', 'Korna, far ve ikaz ışığı çalışıyor; ekranda hata kodu yok', 'beyaz', 'FL-SNS', false],
  ['catal', 'Çatallarda çatlak, eğilme yok; zincir gergin', 'kirmizi', 'FL-CAT', true],
];
const forklift = async (iste) => (await iste('/v1/tanimlar')).govde.kontrolListeleri.forklift.map((m) => [m.kod, m.metin, m.renk, m.tur, !!m.emniyet, !!m.pasif]);
const HAZIR_AKTIF = HAZIR.map((x) => [...x, false]);
const hucreYaz = (x) => (x.includes(';') ? `"${x}"` : x);

// 6-04 (altıncı tur): Excel'in CSV'si gibi: ilk 16 veri satırı tam, sonrakilerde sondaki boş hücrelerin ayracı yok. Beklenen: 25 madde.
test('6-04: sondaki boş hücrelerin ayracı yazılmamış sağlam liste uyarısız alınır; kapatma yine onaya bağlıdır', async () => {
  const { iste, ice, kapat } = await kur();
  try {
    const satirlar = Array.from({ length: 25 }, (_, i) => `${i < 13 ? 'forklift' : 'strec'};m_${i};Madde ${String.fromCharCode(65 + i)} sağlam;${i % 2 ? 'kırmızı' : 'beyaz'};hayır${i < 16 ? ';;' : ''}`);
    const csv = BAS + satirlar.join('\r\n') + '\r\n';
    const d = await ice(csv, { dene: true });
    assert.equal(d.durum, 200, d.metin);
    assert.deepEqual([d.govde.engel, d.govde.uyarilar.map((u) => [u.kod, u.sayi, u.ilk]), d.govde.kodFarkli], [null, [], []], 'boş son hücre Excel düzenidir: tür ve durum zaten boş, not gürültüdür');
    assert.equal(d.govde.kapanacak.sayi, 10, 'hazır 6 forklift ve 4 streç maddesi listede yok');
    // Onaysız: 13 + 6 = 19 madde sınırı (15) aşar, hiçbir şey değişmez. Onayla 25 madde.
    assert.equal((await ice(csv)).durum, 400);
    const r = await ice(csv, { kapatOnay: d.govde.kapanacak.kapanacak });
    assert.equal(r.durum, 200, r.metin);
    const l = Object.entries((await iste('/v1/tanimlar')).govde.kontrolListeleri).filter(([t]) => ['forklift', 'strec'].includes(t)).flatMap(([, x]) => x.filter((m) => !m.pasif));
    assert.deepEqual(l.map((m) => [m.kod, m.renk]).sort(), Array.from({ length: 25 }, (_, i) => [`m_${i}`, i % 2 ? 'kirmizi' : 'beyaz']).sort());
  } finally { await kapat(); }
});

test('6-05: kodu değişmiş, metni aynı liste maddeyi ikiye katlamaz; mevcut madde eşleşir ve söylenir', async () => {
  const { iste, ice, kapat } = await kur();
  try {
    const csv = BAS + HAZIR.map(([kod, metin, renk, tur, em]) => `forklift;z_${kod};${hucreYaz(metin)};${renk};${em ? 'evet' : 'hayır'};${tur};aktif`).join('\r\n');
    const d = await ice(csv, { dene: true });
    assert.deepEqual([d.govde.kapanacak.sayi, d.govde.kodFarkli.length, d.govde.kodFarkli[0].dosyada, d.govde.kodFarkli[0].kod], [0, 6, 'z_aku', 'aku']);
    assert.equal((await ice(csv)).durum, 200);
    assert.deepEqual(await forklift(iste), HAZIR_AKTIF, 'altı madde, eski kodlarıyla');
    // Dosyada kendi kodu da varsa eşleşmez: iki ayrı satır istenmiştir
    const iki = await ice(BAS + `forklift;fren;Fren ve park freni tutuyor;kırmızı;evet;FL-FRN;aktif\r\nforklift;fren_yeni;Fren ve park freni tutuyor;beyaz;hayır;;aktif`, { dene: true });
    assert.deepEqual([iki.govde.kodFarkli.length, iki.govde.ozet[0].aktif], [0, 2]);
  } finally { await kapat(); }
});

test('tam liste: sağlam ama üç maddesi eksik dosya onaysız madde kapatmaz, ekleneni yazar; onayla yalnız gösterilen kapanır', async () => {
  const { ice, oku, kapat } = await besMadde();
  try {
    const eksik = csvYap([...LISTE.slice(0, 2), 'ayna;Ayna temiz']);
    const d = await ice(eksik, { dene: true });
    assert.deepEqual(d.govde.kapanacak.kapanacak.sort(), ['forklift/catal', 'forklift/isik', 'forklift/lastik']);
    assert.deepEqual([d.govde.kapanacak.sayi, d.govde.kapanacak.mevcut, d.govde.kapanacak.onayGerekir], [3, 5, true]);
    assert.ok(d.govde.kapanacak.maddeler.some((m) => m.metin === 'Çatal sağlam'));
    assert.deepEqual(await oku(), BES, 'deneme yazmaz');
    const onaysiz = await ice(eksik);
    assert.equal(onaysiz.durum, 200);
    assert.deepEqual(await oku(), [...BES, 'ayna'].sort(), 'onaysız 0 madde kapandı, yeni madde eklendi');
    assert.equal(onaysiz.govde.kapanacak.onayGerekir, true);
    const kismi = await ice(eksik, { kapatOnay: ['forklift/catal', 'forklift/fren', 'uydurma'] });
    assert.deepEqual(kismi.govde.kapanacak.kapat, ['forklift/catal']);
    assert.deepEqual(await oku(), ['ayna', 'fren', 'isik', 'korna', 'lastik'], 'yalnız gösterilip onaylanan; dosyada olan fren kapanmaz');
    await ice(eksik, { kapatOnay: ['forklift/isik', 'forklift/lastik'] });
    assert.deepEqual(await oku(), ['ayna', 'fren', 'korna']);
    const tam = await ice(csvYap([...LISTE.slice(0, 2), 'ayna;Ayna temiz']), { dene: true });
    assert.deepEqual([tam.govde.kapanacak.sayi, tam.govde.kapanacak.onayGerekir], [0, false], 'tam listede soru yok');
  } finally { await kapat(); }
});

// ---- 5-03 ve 5-04 (beşinci tur denetimi, 27 Aralık 2026). Beklenenler hazır forklift listesinden (src/cekirdek/kontrol-listeleri.js) elle yazıldı.
test('5-03: kodsuz listede aynı altı madde yine altı maddedir; soru çıkmaz, renk, emniyet ve arıza türü korunur', async () => {
  for (const yaz of [(x) => x, (x) => `  ${x.replace(' ', '   ')} `, (x) => x.toLocaleUpperCase('tr')]) {
    const { iste, ice, kapat } = await kur();
    try {
      const csv = 'Tip;Madde\r\n' + HAZIR.map((x) => `forklift;${hucreYaz(yaz(x[1]))}`).join('\r\n');
      const d = await ice(csv, { dene: true });
      assert.deepEqual([d.govde.kapanacak.sayi, d.govde.kapanacak.onayGerekir, d.govde.ozet[0].aktif], [0, false, 6]);
      assert.equal((await ice(csv)).durum, 200);
      const l = await forklift(iste);
      assert.equal(l.length, 6);
      assert.deepEqual(l.map(([kod, , ...k]) => [kod, ...k]), HAZIR_AKTIF.map(([kod, , ...k]) => [kod, ...k]));
    } finally { await kapat(); }
  }
});

test('5-03: kodsuz yeni madde eklenir; kısa adı var olan kodla çakışsa da emniyet maddesinin yerine geçmez', async () => {
  const { iste, ice, kapat } = await kur();
  try {
    const r = await ice('Tip;Madde\r\nforklift;Fren\r\nforklift;Ayna temiz');   // "Fren" metninden `fren` kodu üretilirdi
    assert.equal(r.durum, 200, r.metin);
    const l = await forklift(iste);
    assert.deepEqual(l.filter((x) => HAZIR.some((h) => h[0] === x[0])).sort(), [...HAZIR_AKTIF].sort(), 'altı hazır madde olduğu gibi aktif');
    assert.deepEqual(l.filter((x) => !HAZIR.some((h) => h[0] === x[0])).map((x) => x[1]), ['Fren', 'Ayna temiz']);
  } finally { await kapat(); }
});

test('5-04: düzenleyici listede olmayan maddeyi onaysız kapatmaz; açıkça kaldırılan (pasif) madde sorusuz kapanır', async () => {
  const { iste, kapat } = await kur();
  try {
    const gonder = (liste, ek = {}) => iste('/v1/tanimlar/kontrol', { kisi: 'K-EYILDIRIM', tip: 'forklift', liste, ...ek });
    const madde = (i, ek = {}) => ({ kod: HAZIR[i][0], metin: HAZIR[i][1], renk: HAZIR[i][2], tur: HAZIR[i][3], emniyet: HAZIR[i][4], ...ek });
    const tek = await gonder([madde(3)]);
    assert.equal(tek.durum, 200);
    assert.equal(tek.govde.kapanacak.sayi, 5);
    assert.equal(tek.govde.kapanacak.maddeler.length, 5);
    assert.deepEqual((await forklift(iste)).sort(), [...HAZIR_AKTIF].sort(), 'onaysız 0 madde kapandı');
    // Hepsi yerine geçen onaylar kapatmaz
    for (const kapatOnay of [true, 'hepsi', ['*'], 5, { 'forklift/aku': true }]) await gonder([madde(3)], { kapatOnay });
    assert.equal((await forklift(iste)).filter((x) => !x[5]).length, 6);
    // Yetkisiz rol onayla da kapatamaz
    for (const kisi of ['K-O01', 'K-MKAYA']) assert.equal((await gonder([madde(3)], { kisi, kapatOnay: ['forklift/aku'] })).durum, 403);
    assert.equal((await forklift(iste)).filter((x) => !x[5]).length, 6);
    // Bütün maddeler gönderilince (sağlam tam liste) soru yok; "Kaldır" denen madde kapanır
    const tam = await gonder(HAZIR.map((_, i) => madde(i, i === 4 ? { pasif: true } : {})));
    assert.deepEqual([tam.govde.kapanacak.sayi, tam.govde.kapanacak.onayGerekir], [0, false]);
    assert.deepEqual((await forklift(iste)).filter((x) => x[5]).map((x) => x[0]), ['ikaz']);
    // Onayla yalnız adı geçen
    await gonder([madde(3)], { kapatOnay: ['forklift/aku', 'forklift/fren'] });
    assert.deepEqual((await forklift(iste)).filter((x) => x[5]).map((x) => x[0]).sort(), ['aku', 'ikaz']);
  } finally { await kapat(); }
});

test('hazır listeye dönüş: eklenmiş madde onaysız kalkmaz, onayla kalkar; yetkisiz rol 403', async () => {
  const { iste, ice, kapat } = await kur();
  try {
    await ice('Tip;Madde\r\nforklift;Ayna temiz');
    const don = (ek = {}) => iste('/v1/tanimlar/kontrol/varsayilan', { kisi: 'K-EYILDIRIM', tip: 'forklift', ...ek });
    const d = await don({ dene: true });
    assert.deepEqual(d.govde.kapanacak.maddeler.map((m) => m.metin), ['Ayna temiz']);
    await don();
    assert.equal((await forklift(iste)).filter((x) => !x[5]).length, 7, 'onaysız: 6 hazır + eklenen');
    assert.equal((await don({ kisi: 'K-O01', kapatOnay: d.govde.kapanacak.kapanacak })).durum, 403);
    await don({ kapatOnay: d.govde.kapanacak.kapanacak });
    const son = await forklift(iste);
    assert.deepEqual(son.filter((x) => !x[5]), HAZIR_AKTIF);
    assert.deepEqual(son.filter((x) => x[5]).map((x) => x[1]), ['Ayna temiz'], 'onayla kalkan madde silinmez, kaldırılanlarda durur (1 Ocak 2027)');
    assert.equal((await don({ dene: true })).govde.kapanacak.sayi, 0, 'hazır listede soru yok');
  } finally { await kapat(); }
});
