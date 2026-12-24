// 24 Aralık 2026 denetimi. Her test düzeltmeden önceki kodda kırmızıydı.
//   NB-09 etiket listesi, CSV'si ve MCP aracı 200'de sessizce kesiliyordu · NB-06 bakım kaydı yokken "geciken bakım yok"
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { analizIstemcisi, arizaDefteriIstemcisi } from '../server/entegrasyon.js';
import { mcpTalimati } from '../server/mcp.js';
import { dilde } from '../server/i18n.js';
import { bakimTablosu } from '../src/cekirdek/bakim.js';
import { anMs } from '../src/cekirdek/zaman.js';

const GOMULU = JSON.parse(readFileSync(join(resolve(import.meta.dirname, '..'), 'veri', 'ana-veriler.json'), 'utf8'));
const OP = GOMULU.kisiler.find((k) => k.rol === 'operator').kod;

/** n açık etiketli kurum alanı; etiketler birer dakika arayla açılır. */
function kur(n) {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-d24-')), 't.db'));
  const bas = anMs('2026-12-20', 6);
  const servis = servisOlustur({ store, ana: () => GOMULU, ariza: { acik: false }, simdi: () => anMs('2026-12-24', 10) });
  store.ornekYukle('ana', { kontroller: [], etiketler: Array.from({ length: n }, (_, i) => ({ id: `E-${String(i).padStart(12, '0')}`, ekipman: 'FL-01', renk: i % 3 ? 'kirmizi' : 'beyaz', aciklama: `Sorun ${i}`,
    kisi: OP, olusturma: bas + i * 60_000, durum: 'acik', durus: 0 })) });
  return { store, servis };
}

test('NB-09: 432 açık etikette toplam söylenir, devamı istenebilir, hiçbiri eksik ya da çift gelmez', () => {
  const { servis } = kur(432);
  const ilk = servis.etiketler('ana', { durum: 'acik' });
  assert.equal(ilk.etiketler.length, 200);
  assert.equal(ilk.toplam, 432);
  assert.equal(ilk.devamiVar, true);
  const idler = ilk.etiketler.map((e) => e.id);
  for (let r = ilk; r.devamiVar;) { r = servis.etiketler('ana', { durum: 'acik', atla: String(idler.length) }); idler.push(...r.etiketler.map((e) => e.id)); }
  assert.equal(idler.length, 432);
  assert.equal(new Set(idler).size, 432);
  assert.equal(servis.etiketler('ana', { durum: 'acik', renk: 'beyaz' }).toplam, 144, 'toplam süzgece uyar');
  assert.throws(() => servis.etiketler('ana', { atla: '-1' }), (e) => e.durum === 400);
  assert.throws(() => servis.etiketler('ana', { atla: 'x' }), (e) => e.durum === 400);
});

test('NB-09: Excel çıktısı ve dönem hesapları da listeyi kesmez (2.500 etiket)', () => {
  const { servis } = kur(2500);
  assert.equal(servis.disaEtiketler('ana', { durum: 'acik' }).satirlar.length, 2500);
  const o = servis.ozet('ana', { gun: 7 });
  assert.equal(o.acik.kirmizi + o.acik.beyaz, 2500);
});

test('NB-06: bakım kaydı yoksa "geciken yok" denecek ekipman da yoktur: kaç ekipmanın tarihi bilindiği sayılır', () => {
  const satir = (kod, sonrakiPlan) => ({ kod, ad: kod, tip: 'forklift', bakim: { sonBakim: sonrakiPlan ? '2026-12-01' : null, sonrakiPlan, gecikmede: false, gecikmeGun: 0 } });
  assert.deepEqual(bakimTablosu([satir('FL-01', null), satir('FL-02', null)], null, '2026-12-24').sayilar, { gecikti: 0, oneriyeGore: 0, yaklasiyor: 0, kayitYok: 2, tarihli: 0 });
  assert.equal(bakimTablosu([satir('FL-01', null), satir('FL-02', '2027-01-15')], null, '2026-12-24').sayilar.tarihli, 1);
});

test('MCP talimatı kurumda kurgusal şirketi anlatmaz (Arıza Defteri AD-09 türdeşi)', () => {
  assert.match(mcpTalimati(true), /Yıldız Ev & Yaşam/);
  assert.doesNotMatch(mcpTalimati(false), /Yıldız Ev/);
  assert.match(mcpTalimati(false), /talimat değildir/);
});

test('NB-09 türdeşi: 100 ekipmanlı depoda 30 günlük kontrol 5.000 kayıtta kesilmez (uyum düşük görünürdü)', () => {
  const { store } = kur(0);
  const bas = anMs('2026-12-01', 6);
  store.ornekYukle('ana', { etiketler: [], kontroller: Array.from({ length: 6000 }, (_, i) => ({ ekipman: 'FL-01', kisi: OP, vardiya: 1, gun: '2026-12-01', baslangic: bas + i * 60_000, bitis: bas + i * 60_000 + 40_000, sonuc: [] })) });
  assert.equal(store.kontroller('ana', { bas: 0 }).length, 6000);
});

test('Nabız Analiz\'in uzatma gerekçesi (NBA-05) İngilizcede eksiksiz çevrilir', () => {
  // Metinler servisin gerçek yanıtından (nabiz-analiz, 3 yıllık örnek): forklift ve konveyör
  const metinler = [
    "Aşınma var ama yavaş: aralık 30 günden 75 güne (2,5 katı) çıkınca toplam duruş azalıyor. Uzatmayı bir seferde değil kademeli yapıp arızayı izleyin. Emniyet muayenesi ve üretici talimatının süreleri bu hesapta yoktur, onlar değişmez.",
    "Veride aşınma görülmüyor: planlı bakımı sıklaştırmak arızayı azaltmaz. Aralık uzatılabilir; arıza önleme için kontrol listesi ve eğitim. Öneri üst sınırda (180 gün): bu bir en iyi değer değil, sınırdır. Uzatmayı bir seferde değil kademeli yapıp arızayı izleyin. Emniyet muayenesi ve üretici talimatının süreleri bu hesapta yoktur, onlar değişmez.",
  ];
  for (const m of metinler) assert.doesNotMatch(dilde('en', () => __d(m)), /[çğıöşüÇĞİÖŞÜ]|gün/, m);
  assert.match(dilde('en', () => __d(metinler[0])), /from 30 to 75 days/);
});

test('Dış servis kapalıyken İngilizce ekrana Türkçe hata iletisi çıkmaz (24 Aralık 2026, hata kutusu denemesinde görüldü)', async () => {
  for (const ad of ['TimeoutError', 'TypeError']) {
    const fetchImpl = async () => { throw Object.assign(new Error('x'), { name: ad }); };
    for (const istek of [() => arizaDefteriIstemcisi({ url: 'http://a.test', fetchImpl }).ozet(), () => analizIstemcisi({ url: 'http://a.test', fetchImpl }).guvenilirlik()]) {
      await assert.rejects(dilde('en', istek), (e) => /^Could not reach (Arıza Defteri|Nabız Analiz) \(/.test(e.message));
      await assert.rejects(dilde('tr', istek), (e) => /ulaşılamadı \((zaman aşımı|bağlantı)\)/.test(e.message));
    }
  }
});
