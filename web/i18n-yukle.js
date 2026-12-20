// İngilizce katalog (i18n-en.js, ~90 KB) yalnız İngilizce açılışta yüklenir. <head>'de engelleyen betikti: Türkçede kullanılmadığı
// hâlde her ziyarette iniyor, ilk boyamayı ve kişi penceresini geciktiriyordu (gece istemci ölçümü LCP 3007 ms; 20 Aralık 2026
// ekran testi kayma bölümü telefonda LCP 2540 ms). Aynı yol Emanet'te (web/i18n-yukle.js, 14 Aralık 2026).
// Dil kuralı i18n.js ile aynı: ?lang → localStorage "dil" → Türkçe. document.write: katalog i18n.js ve app.js'ten önce,
// sırayla çalışmalı; dil düğmesi sayfayı yeniden yüklediği için (dilDegistir) sonradan yükleme gerekmez.
(function () {
  'use strict';
  var dil = null;
  var q = /[?&]lang=(en|tr)(?:&|$)/.exec(location.search);
  if (q) dil = q[1];
  else try { dil = localStorage.getItem('dil'); } catch (e) { /* depolama kapalı: Türkçe */ }
  if (dil === 'en') document.write('<script src="i18n-en.js"><\/script>');
})();
