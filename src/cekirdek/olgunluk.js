// Otonom bakım olgunluğu: TPM'in 7 adımı, ekipman tipi (hat) başına (V3).
//
// Bir adım beyanla değil, Nabız'daki gerçek kayıtla "geçildi" sayılır; bir adım geçilmeden sonrakine bakılmaz.
// Ölçütler son 30 günün kontrol ve etiketlerinden. 5-7. adımlar bu uygulamanın kaydıyla ölçülemez: dürüstçe
// "ölçülmüyor" denir (denetimle değerlendirilir), uydurma bir yüzde gösterilmez.
//
//   1 Temel temizlik ve ilk kontrol    kontrol uyumu ≥ %85 (her vardiya başında kontrol yapılıyor)
//   (Asgari veri: 10 kontrol, 5 kapanmış beyaz, 5 kırmızı; azsa "veri az" denir, adım geçilmiş sayılmaz.)
//   2 Kirlilik kaynakları             beyaz etiketlerin ≥ %80'i hedef tarihinde kapanıyor, geciken beyaz yok
//                                     (operatör kendi giderebileceği sorunları gerçekten gideriyor)
//   3 Geçici standartlar              hızlı (bakılmadan işaretlenmiş olabilecek) kontrol ≤ %5 ve geciken emniyet etiketi yok
//                                     (standart var ve uyuluyor)
//   4 Genel muayene                   kırmızı etiketlerin ≥ %60'ı vardiya kontrolünde bulunmuş
//                                     (sorun, ekipman bozulmadan muayenede yakalanıyor)
//   5 Otonom muayene · 6 Standardizasyon · 7 Otonom yönetim: ölçülmüyor
import '../../server/i18n.js';
import { yuzde } from './bicim.js';
import { geciktiMi, hizliKontrolMu, kontrolUyumu } from './kurallar.js';
import { listeBul } from './kontrol-listeleri.js';
import { istanbulGunu } from './zaman.js';

export const ADIMLAR = [
  { no: 1, ad: __n('Temel temizlik ve ilk kontrol'), esik: 0.85 },
  { no: 2, ad: __n('Kirlilik kaynakları ve zor erişilen yerler'), esik: 0.8 },
  { no: 3, ad: __n('Geçici temizlik ve kontrol standartları'), esik: 0.05 },
  { no: 4, ad: __n('Genel muayene'), esik: 0.6 },
  { no: 5, ad: __n('Otonom muayene') },
  { no: 6, ad: __n('Standardizasyon') },
  { no: 7, ad: __n('Otonom yönetim') },
];
const EN_AZ = { kontrol: 10, beyaz: 5, kirmizi: 5 };

/**
 * @param {object} v
 * @param {object[]} v.kontroller  son 30 gün; ekipman, gün ve vardiyaya göre gruplanmış (adet, hizli) ya da tek tek
 * @param {object[]} v.etiketler   son 30 günde açılanlar; aynı olanlar tek satırda `adet` ile gelebilir (adet yoksa 1),
 *   tarih yerine hazır cevapla da (zamaninda, gecikti)
 * @param {object[]} v.ekipmanlar  ana veriler
 * @param {object} v.tipler        ana veriler (vardiyalar)
 * @param {string} v.bugun
 * @param {number} v.simdi
 */
export function olgunluk({ kontroller, etiketler, ekipmanlar, tipler, bugun, simdi, gunSayisi = 30 }) {
  return Object.entries(tipler).map(([tip, t]) => {
    const ek = ekipmanlar.filter((e) => e.tip === tip);
    const kodlar = new Set(ek.map((e) => e.kod));
    const k = kontroller.filter((x) => kodlar.has(x.ekipman));
    const et = etiketler.filter((x) => kodlar.has(x.ekipman));
    const maddeSayisi = listeBul(tip).length || 5;

    const say = (l) => l.reduce((n, x) => n + (x.adet ?? 1), 0);
    const uyum = kontrolUyumu(k, ek, tipler, { bugun, simdi, gunSayisi });
    const kontrolSay = say(k);
    const gecikti = (x) => (x.gecikti == null ? geciktiMi(x, bugun) : !!x.gecikti);
    const beyaz = et.filter((x) => x.renk === 'beyaz');
    const kapananlar = beyaz.filter((x) => x.durum === 'kapali'), beyazKapanan = say(kapananlar);
    const zamaninda = say(kapananlar.filter((x) => (x.zamaninda != null ? !!x.zamaninda : !x.hedef || istanbulGunu(new Date(x.kapanis).getTime()) <= x.hedef)));
    const gecikenBeyaz = say(beyaz.filter(gecikti));
    const hizli = k.reduce((n, x) => n + (x.hizli ?? Number(hizliKontrolMu(x, maddeSayisi))), 0);
    const emniyetGeciken = say(et.filter((x) => x.emniyet && gecikti(x)));
    const kirmizilar = et.filter((x) => x.renk === 'kirmizi'), kirmizi = say(kirmizilar);
    const kontroldenBulunan = say(kirmizilar.filter((x) => x.kontrol));

    const olcum = [
      kontrolSay < EN_AZ.kontrol ? { durum: 'veri_az', kanit: __('{0} kontrol: en az {1} gerekir.', [kontrolSay, EN_AZ.kontrol]) }
        : { gecti: uyum.oran >= ADIMLAR[0].esik, kanit: __('Kontrol uyumu: {0} ({1}/{2} vardiya; hedef en az {3}).', [yuzde(uyum.oran), uyum.yapilan, uyum.beklenen, yuzde(ADIMLAR[0].esik)]) },
      beyazKapanan < EN_AZ.beyaz ? { durum: 'veri_az', kanit: __('{0} kapanmış beyaz etiket: en az {1} gerekir.', [beyazKapanan, EN_AZ.beyaz]) }
        : { gecti: zamaninda / beyazKapanan >= ADIMLAR[1].esik && !gecikenBeyaz,
          kanit: __('Hedefinde kapanan beyaz etiket: {0} (hedef en az {1}); geciken açık beyaz: {2}.', [yuzde(zamaninda / beyazKapanan), yuzde(ADIMLAR[1].esik), gecikenBeyaz]) },
      kontrolSay < EN_AZ.kontrol ? { durum: 'veri_az', kanit: __('{0} kontrol: en az {1} gerekir.', [kontrolSay, EN_AZ.kontrol]) }
        : { gecti: hizli / kontrolSay <= ADIMLAR[2].esik && !emniyetGeciken,
          kanit: __('Hızlı kontrol: {0} (hedef en çok {1}); geciken emniyet etiketi: {2}.', [yuzde(hizli / kontrolSay), yuzde(ADIMLAR[2].esik), emniyetGeciken]) },
      kirmizi < EN_AZ.kirmizi ? { durum: 'veri_az', kanit: __('{0} kırmızı etiket: en az {1} gerekir.', [kirmizi, EN_AZ.kirmizi]) }
        : { gecti: kontroldenBulunan / kirmizi >= ADIMLAR[3].esik,
          kanit: __('Vardiya kontrolünde bulunan kırmızı etiket: {0} (hedef en az {1}).', [yuzde(kontroldenBulunan / kirmizi), yuzde(ADIMLAR[3].esik)]) },
    ];
    // Sıralı: bir adım geçilmeden sonrakiler "bekliyor"
    let engel = false;
    let mevcut = 1;
    const adimlar = ADIMLAR.map((a, i) => {
      if (i >= 4) return { ...a, durum: 'olculmuyor', kanit: __('Bu uygulamanın kaydıyla ölçülmüyor; denetimle değerlendirilir.') };
      const m = olcum[i];
      let durum;
      if (engel) durum = 'bekliyor';
      else if (m.durum === 'veri_az') { durum = 'veri_az'; engel = true; } else if (m.gecti) { durum = 'gecti'; mevcut = a.no + 1; } else { durum = 'devam'; engel = true; }
      return { no: a.no, ad: a.ad, durum, kanit: m.kanit };
    });
    return { tip, ad: t.ad, ekipmanSayisi: ek.length, mevcutAdim: Math.min(mevcut, 5), adimlar };
  });
}
