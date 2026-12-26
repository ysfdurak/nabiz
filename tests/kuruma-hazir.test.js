// Kuruma hazırlık (F paketi, 24 Aralık 2026). Her test eski kodda kırmızıydı.
//   NB-01 kart ve QR yalnız FL-01 biçimini açıyordu · NB-02 kurumda fren arızası deftere düşmüyordu
//   NB-03 kuyruk 6 denemede bırakıyordu · NB-04 kapatma eski kayda gidiyordu · NB-05 iş adedi yokken OEE yorumu
//   AD-04 planlı bakım girilemiyordu · AD-08 vardiya saatleri sabitti
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { servisOlustur } from '../server/servis.js';
import { DisServisHatasi, gidenIsleyici } from '../server/entegrasyon.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import { bakimTablosu } from '../src/cekirdek/bakim.js';
import { kontrolUyumu, kontrolVardiyasi, vardiyaBul } from '../src/cekirdek/kurallar.js';
import { takvimKur } from '../src/cekirdek/vardiya.js';
import { anMs } from '../src/cekirdek/zaman.js';

const kok = resolve(import.meta.dirname, '..');
const GOMULU = JSON.parse(readFileSync(join(kok, 'veri', 'ana-veriler.json'), 'utf8'));
const SIMDI = anMs('2026-12-24', 10, 30);
/** Kurumun ana verisi: kendi kodları ve tek arıza türü; hazır listedeki FL-FRN yok. */
const KURUM = {
  ...GOMULU,
  ekipmanlar: [{ kod: 'FL-003', ad: 'Forklift 3', tip: 'forklift', bolge: 'Sevkiyat' }, { kod: 'FRK-12', ad: 'Forklift 12', tip: 'forklift', bolge: 'Sevkiyat' }],
  arizaTurleri: [{ kod: 'FL-FREN', tip: 'forklift', ad: 'Fren tutmuyor', kayip: 'ariza' }],
  tipler: { ...GOMULU.tipler, forklift: { ...GOMULU.tipler.forklift, onek: 'FL' } },
};
const OP = GOMULU.kisiler.find((k) => k.rol === 'operator').kod, TEK = GOMULU.kisiler.find((k) => k.rol === 'teknisyen').kod, SEF = GOMULU.kisiler.find((k) => k.rol === 'sef').kod;

/** Arıza Defteri taklidi: kuralları gerçeğiyle aynı (türü denetler, kapalı kaydı 409 ile reddeder), kapatılabilir. */
function defter() {
  const d = { acik: true, yazabilir: true, calisir: true, kayitlar: new Map(), turler: ['FL-FREN', 'FL-PLN'] };
  const ulas = () => { if (!d.calisir) throw new DisServisHatasi("Arıza Defteri'ne ulaşılamadı (bağlantı)."); };
  d.bildir = async (g) => { ulas(); if (!d.turler.includes(g.tur)) throw new DisServisHatasi('Arıza Defteri 400: Arıza türü bu ekipman tipine ait değil.', { kalici: true, kod: 'kural' }); const id = `G-${d.kayitlar.size + 1}`; d.kayitlar.set(id, { ...g, id }); return { id }; };
  d.kapat = async (id, g) => { ulas(); const k = d.kayitlar.get(id); if (k.bitis) throw new DisServisHatasi('Arıza Defteri 409: Kayıt zaten kapalı.', { kalici: true, kod: 'kapali' }); Object.assign(k, g); return { id, sure_dk: 5 }; };
  d.yenidenAc = async (id) => { ulas(); const k = d.kayitlar.get(id); if (!k.bitis) throw new DisServisHatasi('Arıza Defteri 409: Kayıt zaten açık.', { kalici: true, kod: 'acik' }); k.bitis = null; return { id }; };
  return d;
}
function kur(ana = KURUM) {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-kh-')), 't.db'));
  const saat = { an: SIMDI }, ariza = defter();
  const servis = servisOlustur({ store, ana: () => ana, ariza, simdi: () => saat.an });
  const g = gidenIsleyici({ store, ariza, simdi: () => saat.an });
  return { store, saat, ariza, servis, isle: g.isle };
}

test('NB-01: FL-003 ve FRK-12 kartı ve QR kodu açılır', async () => {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-kh-')), APP_URL: 'https://nabiz.ornek.test/', DAKIKALIK_ISTEK: '1000' });
  const store = openStore(join(config.dataDir, 'n.db'));
  const app = createApp({ config, store, ana: () => KURUM, ariza: { acik: false }, analiz: { acik: false }, simdi: () => SIMDI });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const adres = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const kod of ['FL-003', 'FRK-12']) for (const yol of [`/v1/qr/${kod}.svg`, `/v1/ekipman/${kod}`]) {
      const r = await fetch(adres + yol, { headers: { cookie: (await fetch(`${adres}/v1/baslangic`)).headers.getSetCookie()[0].split(';')[0] } });
      assert.equal(r.status, 200, yol);
    }
    assert.equal((await fetch(`${adres}/v1/qr/YOK-1.svg`)).status, 404);
  } finally { await new Promise((r) => server.close(r)); }
});

test('NB-02: hazır listenin türü kurumda yoksa tür sorulur; seçilince fren arızası deftere düşer', async () => {
  const { servis, ariza, isle } = kur();
  const govde = { ekipman: 'FL-003', renk: 'kirmizi', madde: 'fren', aciklama: 'Fren tutmuyor', kisi: OP };
  assert.throws(() => servis.etiketAc('ana', govde), (e) => e.kod === 'tur_gerekli');
  servis.etiketAc('ana', { ...govde, tur: 'FL-FREN' });
  await isle();
  assert.deepEqual([...ariza.kayitlar.values()].map((k) => k.tur), ['FL-FREN']);
  assert.deepEqual(servis.tanimlar('ana').tursuz.forklift.includes('fren'), true, 'Tanımlar uyarır');
});

test('NB-02: telefonda bekleyen fren etiketi türsüz de açılır; teknisyen türü seçince gider', async () => {
  const { servis, ariza, isle } = kur();
  const e = servis.etiketAc('ana', { ekipman: 'FL-003', renk: 'kirmizi', madde: 'fren', aciklama: 'Fren tutmuyor', kisi: OP, istemciId: 'telefon-1234' });
  assert.equal(e.durus, true);
  servis.etiketKapat('ana', e.id, { kisi: TEK, not: 'Balata değişti' });
  await isle();
  assert.equal(ariza.kayitlar.size, 0);
  assert.throws(() => servis.etiketTur('ana', e.id, { kisi: OP, tur: 'FL-FREN' }), (x) => x.durum === 403);
  servis.etiketTur('ana', e.id, { kisi: TEK, tur: 'FL-FREN' });
  await isle();
  assert.equal(ariza.kayitlar.size, 1);
  assert.equal([...ariza.kayitlar.values()][0].islem, 'Balata değişti', 'kapanış da gider');
  assert.throws(() => servis.etiketTur('ana', e.id, { kisi: TEK, tur: 'FL-FREN' }), (x) => x.durum === 409);
});

test('NB-02: defterin reddettiği eski gönderim doğru türle yeniden gider', async () => {
  const { servis, ariza, isle, store } = kur();
  const id = store.etiketEkle('ana', { ekipman: 'FL-003', renk: 'kirmizi', madde: 'fren', tur: 'FL-FRN', aciklama: 'fren', kisi: OP, olusturma: SIMDI, durus: true });
  store.gidenEkle('ana', { etiket: id, hedef: 'ariza_bildir', govde: { ekipman: 'FL-003', tur: 'FL-FRN' } }, SIMDI);
  await isle();
  assert.equal(store.gidenler('ana', id)[0].durum, 'hata');
  servis.etiketTur('ana', id, { kisi: SEF, tur: 'FL-FREN' });
  await isle();
  assert.equal([...ariza.kayitlar.values()][0].tur, 'FL-FREN');
});

test('NB-03: üç günlük kesintide hiçbir bildirim bırakılmaz; yönetici hepsini hemen gönderebilir', async () => {
  const { servis, ariza, isle, saat, store } = kur();
  ariza.calisir = false;
  const idler = ['FL-003', 'FRK-12'].map((ekipman) => servis.etiketAc('ana', { ekipman, renk: 'kirmizi', durus: true, tur: 'FL-FREN', aciklama: 'fren', kisi: OP }).id);
  for (let i = 0; i < 72; i++) { saat.an += 3600e3; await isle(); }
  assert.ok(idler.every((id) => store.gidenler('ana', id)[0].durum === 'bekliyor'));
  ariza.calisir = true;
  assert.throws(() => servis.gonderimYeniden('ana', { kisi: OP }), (e) => e.durum === 403);
  assert.equal(servis.gonderimYeniden('ana', { kisi: SEF }).yeniden, 2);
  await isle();
  assert.equal(ariza.kayitlar.size, 2);
});

test('NB-04: kesintide reddedilip yeniden kapatılan etiketin yeni arızası açık kalmaz', async () => {
  const { servis, ariza, isle, saat } = kur();
  const e = servis.etiketAc('ana', { ekipman: 'FL-003', renk: 'kirmizi', durus: true, tur: 'FL-FREN', aciklama: 'fren', kisi: OP });
  await isle();
  saat.an += 3600e3;
  servis.etiketKapat('ana', e.id, { kisi: TEK, not: 'Ayarlandı' });
  await isle();
  ariza.calisir = false;
  servis.etiketAsama('ana', e.id, { kisi: OP, eylem: 'reddet', neden: 'Hâlâ kaçırıyor' });
  await isle();
  saat.an += 30_000; // bildirimin yeniden deneme zamanı gelmeden kapatma kuyruğa girer
  servis.etiketKapat('ana', e.id, { kisi: TEK, not: 'Balata değişti' });
  ariza.calisir = true;
  for (let i = 0; i < 6; i++) { await isle(); saat.an += 60_000; }
  const l = [...ariza.kayitlar.values()];
  assert.equal(l.length, 1, 'aynı arıza sürer (NB-07)');
  assert.ok(l.every((k) => k.bitis), 'defterde açık arıza kalmadı');
  assert.equal(l[0].islem, 'Balata değişti');
});

test('AD-04: planlı bakım teknisyenden girilir, deftere FL-PLN olarak kapalı gider, duruş sayılmaz', async () => {
  const { servis, ariza, isle, store } = kur();
  assert.throws(() => servis.durusKaydet('ana', { ekipman: 'FL-003', planli: true, sureDk: 90, kisi: OP }), (e) => e.durum === 403);
  assert.throws(() => servis.durusKaydet('ana', { ekipman: 'FL-003', planli: true, devam: true, kisi: TEK }), /bitince/);
  servis.durusKaydet('ana', { ekipman: 'FL-003', planli: true, sureDk: 90, baslangic: '2026-12-23T08:00', kisi: TEK });
  await isle();
  const [k] = ariza.kayitlar.values();
  assert.deepEqual([k.tur, k.baslangic, k.bitis, k.cozen], ['FL-PLN', '2026-12-23T08:00:00+03:00', '2026-12-23T09:30:00+03:00', TEK]);
  assert.equal(store.kayitlaDuranlar('ana').length, 0);
});

test('AD-04: hiç bakım kaydı olmayan ekipman "zamanında" değil "kayıt yok" görünür', () => {
  const t = bakimTablosu([{ kod: 'FL-003', ad: 'x', tip: 'forklift', bakim: { sonBakim: null, sonrakiPlan: null, gecikmede: false, gecikmeGun: 0 } }], null, '2026-12-24');
  assert.equal(t.satirlar[0].durum, 'kayit_yok');
  assert.equal(t.sayilar.kayitYok, 1);
});

test('AD-08: vardiya saatleri ana veriden gelir; devir kontrolü, uyum ve kapalı gün ona göre', () => {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-kh-')), 't.db'));
  store.metaYaz('ana_veri', JSON.stringify({ ...KURUM, vardiyalar: [{ no: 1, basSaat: 7, bitSaat: 15 }, { no: 2, basSaat: 15, bitSaat: 23 }, { no: 3, basSaat: -1, bitSaat: 7 }], takvim: { calismaGunleri: [1, 2, 3, 4, 5, 6], tatiller: ['2026-12-22'] } }));
  try {
    anaVeriKaynagi({ store, ariza: { acik: false }, kok });
    assert.deepEqual(vardiyaBul(anMs('2026-12-24', 7, 30)), { gun: '2026-12-24', no: 1 });
    assert.deepEqual(kontrolVardiyasi(anMs('2026-12-24', 22, 50), 3), { gun: '2026-12-25', no: 3 }, '22:50\'de gelen gece operatörü');
    assert.deepEqual(kontrolVardiyasi(anMs('2026-12-24', 22, 50), 2), { gun: '2026-12-24', no: 2 });
    // 20 pazar, 22 tatil: son 5 günde (20-24) yalnız 21, 23, 24 beklenir; 24'ünde 2. vardiya henüz başlamadı
    const u = kontrolUyumu([], KURUM.ekipmanlar.slice(0, 1), KURUM.tipler, { bugun: '2026-12-24', simdi: SIMDI, gunSayisi: 5 });
    assert.equal(u.beklenen, 3 + 3 + 2);
    takvimKur({ vardiyalar: [{ no: 1, basSaat: 8, bitSaat: 18 }] });
    assert.equal(vardiyaBul(anMs('2026-12-24', 20)).no, 0, 'vardiya dışı');
  } finally { takvimKur(); }
});

test('NB-05: iş adedi girilmemişse kullanılabilirlik döner, üretim yok denir', async () => {
  const { servis, ariza } = kur();
  ariza.uretim = async () => ({ satirlar: [], tipler: KURUM.tipler });
  ariza.ozet = async () => ({ kayiplar: [{ kod: 'ariza', ad: 'Arıza', adet: 1, durusDk: 48 }], pareto: [], ekipmanlar: [{ kod: 'FL-003', ad: 'x', arizaSayisi: 1, durusDk: 48, planliDk: 960, planliSuredeDurusDk: 48, kullanilabilirlik: 0.95 }] });
  const k = await servis.kayipAnalizi('ana', { gun: 7 });
  assert.equal(k.uretimVar, false);
  assert.equal(Math.round(k.kullanilabilirlik.oran * 100), 95);
  assert.equal(k.ekipmanlar[0].kullanilabilirlik, 0.95);
});
