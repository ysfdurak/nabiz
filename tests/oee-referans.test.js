// OEE kıyası: Nabız'ın hesabı, yayımlanmış bir örnek hesapla ve tanımın kendisiyle sınanır (docs/KIYAS.md).
//
// Referans: Vorne Industries, "Calculating OEE" (oee.com). 8 saatlik vardiya, 2 × 15 dk kısa mola + 30 dk yemek,
// 47 dk duruş, ideal hız 60 adet/dk, 19.271 adet, 423 hatalı → Kullanılabilirlik %88,81, Performans %86,11,
// Kalite %97,80, OEE %74,79. Aynı tanım ISO 22400-2'nin "Availability × Effectiveness × Quality ratio"sudur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { oeeRaporu, oeeTopla } from '../src/cekirdek/oee.js';

const TIP = { test: { idealHiz: 3600 } };   // 60 adet/dk = 3600 adet/saat

test('Vorne örneği: %88,8 × %86,1 × %97,8 = %74,8', () => {
  const r = oeeTopla([{ tip: 'test', planli_dk: 480 - 60, durus_dk: 47, uretilen: 19271, hatali: 423 }], TIP);
  assert.equal(r.kullanilabilirlik, 0.888);
  assert.equal(r.performans, 0.861);
  assert.equal(r.kalite, 0.978);
  assert.equal(r.oee, 0.748);
  assert.equal(r.uyari, null);
  // OEE iki yoldan aynı çıkar: çarpım ve "iyi adet × ideal çevrim / planlı süre" (oee.com "simplest calculation")
  assert.ok(Math.abs((373 / 420) * ((19271 / 373) / 60) * (18848 / 19271) - (18848 / 60) / 420) < 1e-12);
  // Kayıp şelalesi dakikaları planlı süreye eşit toplanır
  const k = r.kayipDk;
  assert.equal(k.durus + k.hiz + k.kalite + k.deger, 420);
});

test('birden çok vardiya: oranların ortalaması değil, süre ve adet toplamı (uzun vardiya ağır basar)', () => {
  const uzun = { tip: 'test', planli_dk: 420, durus_dk: 47, uretilen: 19271, hatali: 423 };
  const kisa = { tip: 'test', planli_dk: 60, durus_dk: 30, uretilen: 1200, hatali: 0 };
  const r = oeeTopla([uzun, kisa], TIP);
  const beklenen = Math.round((((19271 - 423) + 1200) / 60 / 480) * 1000) / 1000;
  assert.equal(r.oee, beklenen);
  const ortalama = (oeeTopla([uzun], TIP).oee + oeeTopla([kisa], TIP).oee) / 2;
  assert.notEqual(r.oee, Math.round(ortalama * 1000) / 1000);   // yanlış yol farklı sonuç verir
});

test('performans %100\'ü geçerse kırpılmaz, uyarı döner (ideal hız yanlış tanımlanmış)', () => {
  const r = oeeTopla([{ tip: 'test', planli_dk: 420, durus_dk: 47, uretilen: 25000, hatali: 0 }], TIP);
  assert.ok(r.performans > 1);
  assert.equal(r.uyari, 'performans_100_ustu');
  const rapor = oeeRaporu([{ tip: 'test', ekipman: 'X-1', gun: '2026-12-01', planli_dk: 420, durus_dk: 47, uretilen: 25000, hatali: 0 }], TIP, [{ kod: 'X-1', ad: 'X', tip: 'test' }]);
  assert.equal(rapor.ekipman[0].uyari, 'performans_100_ustu');
});
