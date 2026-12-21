// Açılışın bekleme zincirini kısaltır (blocking, <head>'in başında; ~1 KB).
// 1) İngilizce katalog (i18n-en.js, ~90 KB) yalnız İngilizce açılışta yüklenir. <head>'de engelleyen betikti: Türkçede kullanılmadığı
//    hâlde her ziyarette iniyor, ilk boyamayı ve kişi penceresini geciktiriyordu (gece istemci ölçümü LCP 3007 ms; 20 Aralık 2026
//    ekran testi kayma bölümü telefonda LCP 2540 ms). Aynı yol Emanet'te (web/i18n-yukle.js, 14 Aralık 2026).
//    Dil kuralı i18n.js ile aynı: ?lang → localStorage "dil" → Türkçe. document.write: katalog i18n.js ve app.js'ten önce,
//    sırayla çalışmalı; dil düğmesi sayfayı yeniden yüklediği için (dilDegistir) sonradan yükleme gerekmez.
// 2) İlk ekranın verisi (/v1/baslangic) app.js inip çalışmayı beklemeden burada istenir; app.js basla() bu yanıtı kullanır
//    (window.NABIZ_BASLANGIC). Zincir katalog → i18n.js → app.js → /v1/baslangic idi: telefonda yavaş ağda kişi penceresi
//    2,3 sn (İngilizce 3,0 sn) sonra çiziliyordu (21 Aralık 2026). İngilizcede i18n.js'in fetch'e eklediği "X-Dil: en" burada elle.
(function () {
  'use strict';
  var dil = null;
  var q = /[?&]lang=(en|tr)(?:&|$)/.exec(location.search);
  if (q) dil = q[1];
  else try { dil = localStorage.getItem('dil'); } catch (e) { /* depolama kapalı: Türkçe */ }
  if (window.fetch) {
    var baslik = { Accept: 'application/json' };
    if (dil === 'en') baslik['X-Dil'] = 'en';
    var p = window.fetch('/v1/baslangic', { headers: baslik });
    p.catch(function () { /* hata app.js'te (api) ağ hatası olarak işlenir */ });
    window.NABIZ_BASLANGIC = p;
  }
  if (dil === 'en') document.write('<script src="i18n-en.js"><\/script>');
})();
