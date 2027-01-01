// Ana veriler (ekipman, kişi, arıza türü) Arıza Defteri'nden gelir: tek kaynak.
// Gevşek bağ: son okunan liste veritabanında saklanır. Arıza Defteri kapalıysa son liste, o da yoksa depodaki
// gömülü kopya (veri/ana-veriler.json) kullanılır; Nabız hiçbir durumda açılamaz hâle gelmez.
// Kurumda (MOD=kurum) gömülü kopya kullanılmaz: orada hayali şirketin listesi vardır.
import './i18n.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ayrilisSuzgeci } from '../src/cekirdek/kurallar.js';
import { takvimKur } from '../src/cekirdek/vardiya.js';
import { istanbulGunu } from '../src/cekirdek/zaman.js';

export function anaVeriKaynagi({ store, ariza, kok, kurum = false, log = () => {}, simdi = Date.now }) {
  const hazir = JSON.parse(readFileSync(join(kok, 'veri', 'ana-veriler.json'), 'utf8'));
  // Kurumda gömülü kopyanın hayali ekipmanı ve kişileri hiç görünmez: Arıza Defteri okunana kadar listeler boştur (NB-08).
  const gomulu = kurum ? { ...hazir, ekipmanlar: [], arizaTurleri: [], kisiler: [], tipler: {} } : hazir;
  let guncel = gomulu;
  let kaynak = kurum ? __('henüz okunmadı') : __('gömülü kopya');
  let okundu = false;
  try {
    const kayitli = store.metaOku('ana_veri');
    if (kayitli) { guncel = JSON.parse(kayitli); kaynak = __('son okunan'); okundu = true; }
  } catch { /* bozuk kayıt: gömülü kopya */ }

  /** Vardiya saatleri, çalışma günleri ve tatiller ana veriyle gelir (Arıza Defteri 0.7.0); eski sürümde varsayılan kalır. */
  const vardiyaUygula = () => takvimKur({ vardiyalar: guncel.vardiyalar, ...guncel.takvim });
  vardiyaUygula();

  // Pasife alınan kişinin oturumu, kendisi istek yapmasa da burada kapanır (1 Ocak 2027). Yeni liste yerine geçmeden önceki liste de
  // bakılır: kişi, Nabız onu kapalı gördükten sonra yeniden etkinleştiyse de eski oturumu kalmaz.
  const suzulu = ayrilisSuzgeci(() => guncel, () => istanbulGunu(simdi()));
  const oturumlariAyikla = () => {
    const n = store.oturumAyikla(suzulu().kisiler);
    if (n) log(`Etkin olmayan ${n} kişinin oturumu kapatıldı.`);
  };

  // Yeni kurumda listeler boş olabilir: o zaman boş gösterilir. Boş liste "bozuk" sayılınca kurum, demonun kurgusal
  // forkliftlerini ve kişilerini görüyordu (24 Aralık 2026).
  const gecerli = (v) => v && Array.isArray(v.ekipmanlar) && Array.isArray(v.kisiler) && v.tipler && typeof v.tipler === 'object';

  return {
    al: () => guncel,
    kaynak: () => kaynak,
    /** Arıza Defteri'nden en az bir kez okundu mu (şimdi ya da önceki açılışta)? */
    okundu: () => okundu,
    async yenile() {
      if (!ariza.acik) return false;
      try {
        const v = await ariza.anaVeriler();
        if (!gecerli(v)) throw new Error(__('beklenmeyen biçim'));
        oturumlariAyikla();
        guncel = v;
        oturumlariAyikla();
        okundu = true;
        vardiyaUygula();
        kaynak = 'Arıza Defteri';
        store.metaYaz('ana_veri', JSON.stringify(v));
        return true;
      } catch (err) {
        log(`Ana veriler Arıza Defteri'nden alınamadı (${err.message}); ${kaynak} kullanılıyor.`);
        return false;
      }
    },
  };
}

/**
 * Kurumda liste hiç okunamadıysa (Arıza Defteri henüz açılmadı) kişi ve ekipman listeleri boştur. Sunucu yeniden
 * başlayınca Nabız ile Arıza Defteri birlikte açılır; yarım dakikada bir denemek, vardiyadakilere 30 sn'ye kadar boş
 * "Kim olarak çalışıyorsun?" listesi gösteriyordu. Gece yük testinde kayıt bu boşluğa denk geldi: 12 tarayıcının hepsi
 * kişi seçemedi, ölçüm yalnız açılış isteklerinden oluştu (24 Aralık 2026). İlk iki dakika 2 sn'de bir, sonra 30 sn'de
 * bir denenir; okununca durur. Döner: ilk denemeyi başlatan işlev.
 */
export function okunanaKadarDene(ana, { hizli = 2000, hizliSure = 120_000, yavas = 30_000, simdi = Date.now, zamanla = setTimeout } = {}) {
  const bas = simdi();
  const sonraki = () => {
    const t = zamanla(tur, simdi() - bas < hizliSure ? hizli : yavas);
    t?.unref?.();
  };
  async function tur() {
    if (ana.okundu()) return;
    await ana.yenile();
    if (!ana.okundu()) sonraki();
  }
  return sonraki;
}
