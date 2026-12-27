// A3 taslağı: bir arıza türü için problem çözme sayfasının ilk hâli. Kural tabanlı; boşluklar ekip tarafından doldurulur.
// A3: tek sayfa, soldan sağa: konu → arka plan → mevcut durum → analiz → hedef → karşı önlemler → takip.
// Veriler: Arıza Defteri (kayıtlar, özet, bulgular) + Nabız Analiz (güvenilirlik). Hiçbiri yoksa ilgili bölüm "veri yok" der.

import '../../server/i18n.js';
import { yuzde } from './bicim.js';
import { haftaGunu, istanbulGunu } from './zaman.js';
import { KONTROL_LISTELERI } from './kontrol-listeleri.js';
const GUN_ADLARI = [__n('Pazar'), __n('Pazartesi'), __n('Salı'), __n('Çarşamba'), __n('Perşembe'), __n('Cuma'), __n('Cumartesi')];
// Biçimleyiciler modül düzeyinde bir kez kurulur (çağrı başına Intl nesnesi yerel bellek biriktirir; tests/zaman.test.js).
const BICIM = new Map();
const tr = (x, b = 1) => {
  if (x == null) return '—';
  if (!BICIM.has(b)) BICIM.set(b, new Intl.NumberFormat('tr-TR', { maximumFractionDigits: b }));
  return BICIM.get(b).format(Number(x));
};

/**
 * @param {object} g
 * @param {string} g.tur              arıza türü kodu
 * @param {object} g.turBilgi         { kod, ad, tip, kayip, kayipAd }
 * @param {object[]} g.kayitlar       bu türün kayıtları (Arıza Defteri görünümü), dönem içinde
 * @param {object[]} g.pareto         dönem Pareto'su (pay için)
 * @param {object|null} g.guvenilirlik Nabız Analiz tür sonucu
 * @param {object|null} g.aralik       Nabız Analiz tip bakım aralığı önerisi
 * @param {object[]} g.bulgular        Arıza Defteri bulguları
 * @param {number} g.donemGun
 */
/** Bakım aralığı önerisi yönüne göre: kısalt / uygun / uzatılabilir. Model yalnız arıza duruşunu görür; uzatma önerisinde
 * emniyet muayenesi ve üretici talimatı ayrıca bakılmalı (surum 6: gerçek sıklıkta öneriler çoğunlukla uzatma yönünde). */
export function aralikCumlesi(tipAd, a) {
  const m = a.mevcut_gun, o = Math.round(a.onerilen_gun);
  if (o < m * 0.9) return __('{0} bakım aralığının kısaltılması değerlendirilmeli ({1} → {2} gün).', [tipAd, m, o]);
  if (o > m * 1.1) return __('{0} için mevcut {1} günlük bakım aralığı bu arıza için yeterli; maliyet modeli {2} gösteriyor, ama emniyet muayenesi ve üretici talimatı ayrıca bakılmalı.', [tipAd, m, a.sinirda ? __('uzatmayı') : __('{0} güne uzatmayı', [o])]);
  return __('{0} için mevcut {1} günlük bakım aralığı uygun.', [tipAd, m]);
}

/** İlk n değer; kalanı da yazılır ki satırın toplamı arıza sayısını versin. */
function dagilim(satirlar, n) {
  const kalan = satirlar.slice(n).reduce((t, [, x]) => t + x, 0);
  return [...satirlar.slice(0, n).map(([a, x]) => `${a} (${x})`), ...(kalan ? [__('diğer ({0})', [kalan])] : [])].join(', ') || '—';
}

export function a3Taslagi(g) {
  const kapali = g.kayitlar.filter((k) => k.sure_dk != null);
  const durus = kapali.reduce((t, k) => t + k.sure_dk, 0);
  const p = g.pareto.find((x) => x.kod === g.tur);
  const say = (fn) => {
    const m = new Map();
    for (const k of g.kayitlar) { const a = fn(k); m.set(a, (m.get(a) || 0) + 1); }
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const ekipman = say((k) => k.ekipman.kod);
  const vardiya = say((k) => __('{0}. vardiya', [k.vardiya]));
  const gunler = say((k) => __d(GUN_ADLARI[haftaGunu(istanbulGunu(Date.parse(k.baslangic)))]));
  const cozen = say((k) => k.cozen?.ad ?? __('yazılmamış'));
  const ilgiliBulgular = g.bulgular.filter((b) => b.arizaTuru === g.tur || (b.tip && b.tip === g.turBilgi.tip));
  const gv = g.guvenilirlik;

  const onlemler = [];
  if (gv?.sinif === 'asinma') {
    onlemler.push(__('Aşınma (β {0}, %90 aralık {1}–{2}): planlı bakım bu arızayı önler.{3}', [tr(gv.beta, 2), tr(gv.beta_alt, 2), tr(gv.beta_ust, 2), g.aralik ? ` ${aralikCumlesi(g.turBilgi.tipAd ?? g.turBilgi.tip, g.aralik)}` : '']));
    onlemler.push(__('Bakım talimatına bu arızanın parçası için ölçülebilir kontrol (aşınma payı, sızdırmazlık) eklenmeli.'));
  } else if (gv?.sinif === 'rastgele') {
    // Listede bu türe bağlı madde zaten varsa "ekle" demek yanlış yönlendirir: soru, maddenin neden yakalamadığıdır
    const madde = (KONTROL_LISTELERI[g.turBilgi.tip] || []).find((m) => m.tur === g.tur);
    onlemler.push(madde
      ? __('Rastgele (β {0}): planlı bakımı sıklaştırmak azaltmaz. Vardiya başı kontrol listesinde ilgili madde var ("{1}"): kontrolün bu arızayı neden önceden yakalamadığına bakılmalı, kök neden 5 Neden ile aranmalı.', [tr(gv.beta, 2), __d(madde.metin)])
      : __('Rastgele (β {0}): planlı bakımı sıklaştırmak azaltmaz. Vardiya başı kontrol listesine erken belirti maddesi eklenmeli, kök neden 5 Neden ile aranmalı.', [tr(gv.beta, 2)]));
  } else if (gv?.sinif === 'erken') {
    onlemler.push(__('Erken dönem (β {0}): bakımdan hemen sonra sık. Bakım sonrası kontrol (ayar, tork, test çalıştırma) ve bakım talimatı gözden geçirilmeli.', [tr(gv.beta, 2)]));
  } else {
    onlemler.push(__('Güvenilirlik analizi yok ya da veri yetersiz: önce kayıt disiplini (her duruşun kaydı) sağlanmalı.'));
  }
  for (const b of ilgiliBulgular) {
    if (b.tur === 'tekrarlayan_gun') onlemler.push(__('Tekrarlayan gün: {0} O günün öncesindeki iş, vardiya ve bakım düzeni incelenmeli.', [__d(b.metin)]));
    if (b.tur === 'tek_kisi') onlemler.push(__('Tek kişiye bağımlılık: {0} Emanet\'te çapraz eğitim planı açılmalı.', [__d(b.metin)]));
  }
  if (ekipman[0] && g.kayitlar.length >= 5 && ekipman[0][1] / g.kayitlar.length >= 0.5) {
    onlemler.push(__('En çok arıza {0} ekipmanında (tüm arızaların {1}): önce bu ekipmana odaklanılmalı (ekipmana özgü durum: yaş, kullanım, konum).', [ekipman[0][0], yuzde(ekipman[0][1] / g.kayitlar.length)]));
  }

  return {
    baslik: `${g.turBilgi.ad} (${g.tur})`,
    donemGun: g.donemGun,
    bolumler: [
      { ad: __('Konu'), metin: [__('{0} ekipmanında "{1}" kaynaklı duruşları azaltmak.', [g.turBilgi.tipAd ?? g.turBilgi.tip, g.turBilgi.ad])] },
      { ad: __('Arka plan'), metin: [
        __('Son {0} günde {1} kez, toplam {2} saat duruş ({3}).', [g.donemGun, g.kayitlar.length, tr(durus / 60), g.turBilgi.kayipAd ?? g.turBilgi.kayip]),
        p ? __('Depodaki kayıtlı kayıp süresindeki payı {0}; Pareto\'da {1}. sırada.', [yuzde(p.pay), g.pareto.indexOf(p) + 1]) : null,
        kapali.length ? __('Ortalama onarım {0} dakika.', [Math.round(durus / kapali.length)]) : null,
      ].filter(Boolean) },
      { ad: __('Mevcut durum'), metin: [
        __('Ekipman: {0}', [dagilim(ekipman, 4)]),
        __('Vardiya: {0}', [dagilim(vardiya, 3)]),
        __('Gün: {0}', [dagilim(gunler, 3)]),
        __('Çözen: {0}', [dagilim(cozen, 3)]),
      ] },
      { ad: __('Analiz'), metin: [
        gv ? __('Güvenilirlik: {0} (β {1}, {2} arıza, {3} bakım döngüsü). {4}', [gv.sinif === 'asinma' ? __('aşınma') : gv.sinif === 'erken' ? __('erken dönem') : gv.sinif === 'rastgele' ? __('rastgele') : __('yetersiz veri'), tr(gv.beta, 2), gv.n, gv.dongu, __d(gv.yorum)]) : __('Güvenilirlik analizi alınamadı.'),
        // Tek kişi bulgusu tipin bütün onarımlarından, "Çözen" satırı yalnız bu türden: taban yazılmazsa iki pay çelişir
        ...ilgiliBulgular.map((b) => (b.tip ? __('Bulgu (tipin bütün arıza türleri): {0}', [__d(b.metin)]) : __('Bulgu: {0}', [__d(b.metin)]))),
        __('5 Neden: 1) ... 2) ... 3) ... 4) ... 5) ... (ekip doldurur)'),
      ] },
      { ad: __('Hedef'), metin: [__('90 günde ortalama {0} saat olan duruşu {1} saate (yarıya) indirmek; sonraki 90 günde ölçülür.', [tr(durus / 60 / g.donemGun * 90), tr(durus / 60 / g.donemGun * 90 / 2)])] },
      { ad: __('Karşı önlemler'), metin: onlemler },
      { ad: __('Takip'), metin: [__('Haftalık: bu türün adet ve duruşu (Nabız → Kayıp).'), __('Sorumlu ve tarih: ... (karşı önlem Nabız\'da kırmızı etiketle, sorumlu ve hedef tarihle izlenebilir)')] },
    ],
  };
}
