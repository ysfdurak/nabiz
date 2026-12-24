// Ana veriler (ekipman, kişi, arıza türü) Arıza Defteri'nden gelir: tek kaynak.
// Gevşek bağ: son okunan liste veritabanında saklanır. Arıza Defteri kapalıysa son liste, o da yoksa depodaki
// gömülü kopya (veri/ana-veriler.json) kullanılır; Nabız hiçbir durumda açılamaz hâle gelmez.
import './i18n.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { takvimKur } from '../src/cekirdek/vardiya.js';

export function anaVeriKaynagi({ store, ariza, kok, log = () => {} }) {
  const gomulu = JSON.parse(readFileSync(join(kok, 'veri', 'ana-veriler.json'), 'utf8'));
  let guncel = gomulu;
  let kaynak = __('gömülü kopya');
  try {
    const kayitli = store.metaOku('ana_veri');
    if (kayitli) { guncel = JSON.parse(kayitli); kaynak = __('son okunan'); }
  } catch { /* bozuk kayıt: gömülü kopya */ }

  /** Vardiya saatleri, çalışma günleri ve tatiller ana veriyle gelir (Arıza Defteri 0.7.0); eski sürümde varsayılan kalır. */
  const vardiyaUygula = () => takvimKur({ vardiyalar: guncel.vardiyalar, ...guncel.takvim });
  vardiyaUygula();

  // Yeni kurumda listeler boş olabilir: o zaman boş gösterilir. Boş liste "bozuk" sayılınca kurum, demonun kurgusal
  // forkliftlerini ve kişilerini görüyordu (24 Aralık 2026).
  const gecerli = (v) => v && Array.isArray(v.ekipmanlar) && Array.isArray(v.kisiler) && v.tipler && typeof v.tipler === 'object';

  return {
    al: () => guncel,
    kaynak: () => kaynak,
    async yenile() {
      if (!ariza.acik) return false;
      try {
        const v = await ariza.anaVeriler();
        if (!gecerli(v)) throw new Error(__('beklenmeyen biçim'));
        guncel = v;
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
