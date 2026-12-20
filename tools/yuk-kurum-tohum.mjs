// Ortak gece yük testinin kurum kipi tohumu (ysfdurak.com sablonlar/kurum-paketi/yuk/ortak/projeler.json → nabiz-kurum).
// Kullanım (test kabının içinde):  YUK_SEF_PIN=482913 node tools/yuk-kurum-tohum.mjs
//
// Neden bu depoda (20 Aralık 2026): Tohum komutu önce ysfdurak.com'da kişi koduyla yazılıydı
// (`node server/pin.js K-AKOC "$YUK_SEF_PIN"`). #65 şef rolünü vardiya amirlerinden teknik bakıma taşıyınca K-AKOC
// listeden çıktı; Nabız'ın kendi testleri yeşildi, gece yük testi "Kişi tanınmıyor" diye iki kipte de düştü. Kişi kodu
// başka depoda elle tutuluyordu. Artık kişiyi bu betik rolden bulur ve tests/yuk-tohum.test.js her PR'da onu çalıştırır:
// rol yapısı değişirse kırmızı burada, PR'ı açan değişiklikte yanar.
//
// Ne yapar: veri/ana-veriler.json'daki (ya da Arıza Defteri'nden okunmuş güncel listedeki) her "sef" rolündeki kişiye
// aynı PIN'i tanımlar. Senaryo (tests/yuk/senaryo.py) hangi şefi seçerse seçsin PIN'i geçer.
import { mkdirSync } from 'node:fs';
import { kok, loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import { arizaDefteriIstemcisi } from '../server/entegrasyon.js';
import { pinTanimla } from '../server/app.js';

export const TOHUM_ROLU = 'sef';

export function tohumla(store, kisiler, pin, zaman = Date.now()) {
  const sefler = kisiler.filter((k) => k.rol === TOHUM_ROLU);
  if (!sefler.length) throw new Error(`Yük testi tohumu: "${TOHUM_ROLU}" rolünde kişi yok; senaryo kişi bazlı özeti açamaz.`);
  for (const k of sefler) {
    pinTanimla(store, k.kod, pin, zaman);
    store.izEkle(zaman, 'sunucu', k.kod, 'pin', null);
  }
  return sefler.map((k) => k.kod);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pin = process.env.YUK_SEF_PIN;
  if (!pin) {
    console.error('YUK_SEF_PIN verilmedi.');
    process.exit(2);
  }
  const config = loadConfig();
  mkdirSync(config.dataDir, { recursive: true });
  const store = openStore(config.dbFile);
  const ariza = arizaDefteriIstemcisi({ url: config.arizaUrl, anahtar: config.arizaAnahtari });
  const ana = anaVeriKaynagi({ store, ariza, kok, log: () => {} });
  try {
    const kodlar = tohumla(store, ana.al().kisiler, pin);
    console.log(`Yük testi tohumu: ${kodlar.length} mühendislik yöneticisine PIN tanımlandı (${kodlar.join(', ')}).`);
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    store.close();
  }
}
