// 27 Aralık 2026 zor veri turu (ortak kural K2: sessiz üst sınır yok). Her test düzeltmeden önceki kodda kırmızıydı.
//   05: yönetici özeti dönem etiketini ve kapanma süresini 20.000'de kesilmiş listeden hesaplıyordu (NB-09'un geri gelişi:
//       24 Aralık düzeltmesi sınırı kaldırmamış, 2.000'den 20.000'e çekmişti)
//   D1: etiketler.csv 20.000 satırda sessizce kesiliyordu · D3: açık etiket, duruş ve kontrol sayımları da sınırlı listeden
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openStore, ETIKET_AZAMI } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { anMs } from '../src/cekirdek/zaman.js';

const GOMULU = JSON.parse(readFileSync(join(resolve(import.meta.dirname, '..'), 'veri', 'ana-veriler.json'), 'utf8'));
const OP = GOMULU.kisiler.find((k) => k.rol === 'operator').kod;
const SIMDI = anMs('2026-12-24', 10), BAS = anMs('2026-12-01', 6);
const N = ETIKET_AZAMI + 1;   // eski sınır + 1

/** n etiketli kurum alanı. En ESKİ etiket tek beyazdır ve 10 saatte kapanmıştır: kesilen liste tam onu düşürür. */
function kur(n, durum) {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-zv27-')), 't.db'));
  const servis = servisOlustur({ store, ana: () => GOMULU, ariza: { acik: false }, simdi: () => SIMDI });
  store.ornekYukle('ana', { kontroller: [], etiketler: Array.from({ length: n }, (_, i) => {
    const olusturma = BAS + i * 60_000;
    return { id: `E-${String(i).padStart(12, '0')}`, ekipman: 'FL-01', renk: i ? 'kirmizi' : 'beyaz', aciklama: `Sorun ${i}`, kisi: OP, olusturma, durus: 0,
      ...(durum === 'kapali' ? { durum, kapatan: OP, kapanis: olusturma + (i ? 2 : 10) * 3600e3 } : { durum: 'acik', hedef: '2026-12-20' }) };
  }) });
  return { store, servis };
}

test('05: özet, dönemde 20.001 etiket varken sayıyı ve kapanma süresini bütün kayıttan verir', () => {
  const { servis } = kur(N, 'kapali');
  const o = servis.ozet('ana', { gun: 30 });
  assert.deepEqual(o.donemEtiket, { kirmizi: N - 1, beyaz: 1 });
  assert.deepEqual(o.ortKapanmaSaat, { kirmizi: 2, beyaz: 10 });
});

test('D1: etiketler.csv 20.001 etiketin hepsini yazar', () => {
  const { servis } = kur(N, 'kapali');
  const d = servis.disaEtiketler('ana', { durum: 'kapali' });
  assert.equal(d.satirlar.length, N);
  assert.equal(new Set(d.satirlar.map((s) => s[0])).size, N);
});

test('D3: 20.001 açık etikette özetin açık ve geciken sayıları, sabah özeti ve olgunluk tamdır', async () => {
  const { servis } = kur(N, 'acik');
  const o = servis.ozet('ana', { gun: 30 });
  assert.equal(o.acik.kirmizi + o.acik.beyaz, N);
  assert.equal(o.acik.geciken, N);
  assert.match((await servis.sabahOzeti('ana')).metin, new RegExp(String(N).replace(/(\d)(?=(\d{3})+$)/g, '$1\\.?')));
  assert.ok(servis.olgunluk('ana').tipler);
});

test('D3: dönem hesabı için okunan duruş ve kontrol sınırsızdır (1.001 duruş, 100.001 kontrol)', () => {
  const { store } = kur(0, 'acik');
  for (let i = 0; i < 1001; i++) store.durusEkle('ana', { ekipman: 'FL-01', tur: 'mekanik', kayip: 'ariza', kisi: OP, baslangic: BAS + i * 60_000, bitis: BAS + i * 60_000 + 30_000, olusturma: BAS });
  assert.equal(store.duruslar('ana', { bas: 0, limit: null }).length, 1001);
  assert.equal(store.duruslar('ana', { bas: 0 }).length, 200, 'ekran listesi varsayılanı değişmedi');
  store.ornekYukle('ana', { etiketler: [], kontroller: Array.from({ length: 100_001 }, (_, i) => ({ ekipman: 'FL-01', kisi: OP, vardiya: 1, gun: '2026-12-01', baslangic: BAS + i * 1000, bitis: BAS + i * 1000 + 500, sonuc: [] })) });
  assert.equal(store.kontroller('ana', { bas: 0 }).length, 100_001);
});
