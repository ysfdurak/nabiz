// Planlı bakım tablosu (V3): Arıza Defteri'nin bakım takvimi + Nabız Analiz'in aralık önerisi → ekipman başına durum.
//
// Üç ayrı soru, üç ayrı durum:
//   gecikti         : takvimdeki planlı bakım günü geçti, bakım yapılmadı (şirketin kendi kuralına göre geç)
//   oneriye_gore    : takvim henüz gelmedi ama bakımdan beri geçen gün, analizin önerdiği aralığı aştı
//                     (veri "daha sık bakım" diyor; şirket kuralı değişmediyse bu bir uyarı, gecikme değil)
//   yaklasiyor      : takvimdeki bakıma 3 gün ya da daha az kaldı
//   kayit_yok       : hiç planlı bakım kaydı yok; "zamanında" denemez (AD-04, 24 Aralık 2026: hiç bakım görmemiş ekipman
//                     yeşil "Zamanında" görünüyordu)
// Sayaç: bakımdan beri çalışılan saat ve bir takvim periyodunun ortalama çalışma saati (Arıza Defteri, surum 4).
// Saf fonksiyon: test edilir, sunucu da MCP de aynı tabloyu kullanır.
import { gunEkle, gunFarki } from './zaman.js';

export const YAKLASIYOR_GUN = 3;
const SIRA = { gecikti: 0, oneriye_gore: 1, yaklasiyor: 2, kayit_yok: 3, normal: 4 };

/**
 * @param {object[]} ekipmanlar  Arıza Defteri /v1/ozet → ekipmanlar (kod, ad, tip, tipAd, bakim)
 * @param {object[]|null} oneriler Nabız Analiz → tipler (tip, onerilen_gun, sinirda, sayac?) ; yoksa null
 * @param {string} bugun YYYY-AA-GG
 */
export function bakimTablosu(ekipmanlar, oneriler, bugun) {
  const oneri = new Map((oneriler || []).map((t) => [t.tip, t]));
  const satirlar = ekipmanlar.filter((e) => e.bakim).map((e) => {
    const b = e.bakim;
    const o = oneri.get(e.tip);
    const bakimdanBeriGun = b.sonBakim ? gunFarki(b.sonBakim, bugun) : null;
    // Öneri yalnız "kısalt" diyorsa ve sınıra dayanmıyorsa uyarı üretir; "uzatılabilir" bir gecikme değildir
    const onerilenGun = o && !o.sinirda && o.onerilen_gun < o.mevcut_gun * 0.9 ? Math.round(o.onerilen_gun) : null;
    const kalanGun = b.sonrakiPlan ? gunFarki(bugun, b.sonrakiPlan) : null;
    const durum = b.gecikmede ? 'gecikti'
      : kalanGun == null ? 'kayit_yok'
      : onerilenGun != null && bakimdanBeriGun != null && bakimdanBeriGun > onerilenGun ? 'oneriye_gore'
        : kalanGun <= YAKLASIYOR_GUN ? 'yaklasiyor' : 'normal';
    return {
      kod: e.kod, ad: e.ad, tip: e.tip, tipAd: e.tipAd,
      sonBakim: b.sonBakim, sonrakiPlan: b.sonrakiPlan, kalanGun, gecikmeGun: b.gecikmeGun || 0,
      bakimdanBeriGun, bakimdanBeriSaat: b.bakimdanBeriSaat ?? null, periyotSaat: b.periyotSaat ?? null,
      onerilenGun, onerilenSaat: o?.sayac?.onerilen_saat != null && onerilenGun != null ? Math.round(o.sayac.onerilen_saat) : null,
      durum,
    };
  }).sort((x, y) => SIRA[x.durum] - SIRA[y.durum] || (y.gecikmeGun - x.gecikmeGun) || ((x.kalanGun ?? 0) - (y.kalanGun ?? 0)) || x.kod.localeCompare(y.kod));
  const say = (d) => satirlar.filter((s) => s.durum === d).length;
  return { satirlar, sayilar: { gecikti: say('gecikti'), oneriyeGore: say('oneriye_gore'), yaklasiyor: say('yaklasiyor'), kayitYok: say('kayit_yok'), tarihli: satirlar.filter((s) => s.sonrakiPlan).length } };
}

/**
 * Bakım takvimi (17 Aralık 2026 kör testi): önümüzdeki günlere düşen planlı bakımlar, gün gün. Her ekipmanın sıradaki
 * planı Arıza Defteri'nden gelir; sonrakiler tipin bakım aralığıyla (bakimGun) ileri yazılır. Gecikmiş bakım bugüne
 * değil kendi gününe yazılır ve `gecikti` işaretlenir: bugünün işi gibi görünüp gecikme gizlenmesin.
 * @param {object[]} satirlar bakimTablosu satırları
 * @param {Record<string,{bakimGun:number}>} tipler
 */
export function bakimTakvimi(satirlar, tipler, bugun, gunSayisi = 42) {
  const son = gunEkle(bugun, gunSayisi - 1);
  const olaylar = [];
  for (const s of satirlar) {
    const aralik = tipler[s.tip]?.bakimGun;
    let g = s.sonrakiPlan;
    if (!g) continue;
    if (g < bugun) { olaylar.push({ gun: g, kod: s.kod, ad: s.ad, tip: s.tip, gecikti: true, tahmini: false }); g = aralik ? gunEkle(bugun, aralik) : null; }
    for (let i = 0; g && g <= son && i < 50; i++) {
      olaylar.push({ gun: g, kod: s.kod, ad: s.ad, tip: s.tip, gecikti: false, tahmini: i > 0 || s.sonrakiPlan < bugun });
      g = aralik ? gunEkle(g, aralik) : null;
    }
  }
  olaylar.sort((a, b) => a.gun.localeCompare(b.gun) || a.kod.localeCompare(b.kod));
  const gunler = [];
  for (const o of olaylar) {
    if (gunler.at(-1)?.gun !== o.gun) gunler.push({ gun: o.gun, kalanGun: gunFarki(bugun, o.gun), bakimlar: [] });
    gunler.at(-1).bakimlar.push(o);
  }
  return { bas: bugun, bit: son, gunler };
}

/** P(X ≥ k), X ~ Poisson(m). */
export function poissonUstKuyruk(k, m) {
  if (k <= 0) return 1;
  let p = Math.exp(-m), toplam = p;
  for (let i = 1; i < k; i++) { p *= m / i; toplam += p; }
  return Math.max(0, 1 - toplam);
}

/**
 * Melez bakım aralığı (17 Aralık 2026 kör testi): aralık tip düzeyinde önerilir (bir ekipmanın birkaç arızası aralık
 * hesaplamaya yetmez), ama tipinden belirgin sık arıza yapan ekipman ayrıca işaretlenir. Kıyas, aynı tipin DİĞER
 * ekipmanlarının arıza hızıdır (planlı süreye göre). İşaret için üç koşul birden: en az 3 arıza, beklenenin en az 1,5 katı
 * ve Poisson üst kuyruk olasılığı < 0,05 (şansla bu kadar arıza görme olasılığı düşük).
 * @param {object[]} ekipmanlar Arıza Defteri /v1/ozet → ekipmanlar (kod, ad, tip, arizaSayisi, planliDk)
 */
export function ekipmanSapmalari(ekipmanlar, { enAz = 3, kat = 1.5, p = 0.05 } = {}) {
  const sonuc = [];
  for (const e of ekipmanlar) {
    const digerleri = ekipmanlar.filter((x) => x.tip === e.tip && x.kod !== e.kod && x.planliDk > 0);
    const dAriza = digerleri.reduce((t, x) => t + (x.arizaSayisi || 0), 0), dSure = digerleri.reduce((t, x) => t + x.planliDk, 0);
    if (!digerleri.length || !dSure || !e.planliDk) continue;
    const beklenen = (dAriza / dSure) * e.planliDk;
    const gozlenen = e.arizaSayisi || 0;
    const olasilik = poissonUstKuyruk(gozlenen, Math.max(beklenen, 0.5));
    if (gozlenen >= enAz && gozlenen >= kat * beklenen && olasilik < p) {
      sonuc.push({ kod: e.kod, ad: e.ad, tip: e.tip, ariza: gozlenen, beklenen: Math.round(beklenen * 10) / 10, kat: beklenen > 0 ? Math.round((gozlenen / beklenen) * 10) / 10 : null, olasilik: Math.round(olasilik * 1000) / 1000, enSikTur: e.enSikTur ?? null });
    }
  }
  return sonuc.sort((a, b) => a.olasilik - b.olasilik);
}
