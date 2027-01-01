// Açılışın bekleme zincirini kısaltır. <head>'de engelleyen TEK betik; öteki betikler defer (tests/acilis.test.js).
//
// Neden (1 Ocak 2027): <meta http-equiv="Content-Security-Policy"> Chrome'un önden tarayıcısını (preload scanner) kapatır;
// <head>'deki her engelleyen betik bir öncekinin çalışması bitince istenir, her biri bir gidiş-dönüş (yavaş 4G'de ~580 ms).
// Önceden i18n.js, ortak-arayuz.js, ortak-zaman.js, saat-dilimi.js ve İngilizce katalog engelleyen betikti: yerel Lighthouse
// (gerçek kısıtlama) TR LCP ~3,7 sn, EN ~4,8 sn. Ölçümler ve seçim: docs/PROJE.md "Telefonda açılış". Aynı yol Zimmet ve Emanet'te.
//
// 1) İngilizce katalog (i18n-en.js, ~100 KB) yalnız İngilizce açılışta, defer ile yazılır: bu etiket i18n.js ve app.js'ten
//    önce geldiği için onlardan önce ve sırayla çalışır (i18n.js kataloğu kat() ile her çeviride okur).
//    Dil kuralı i18n.js ile aynı: ?lang → localStorage "dil" → Türkçe. Dil düğmesi sayfayı yeniden yükler (dilDegistir).
// 2) Defer betikler ilk boyamadan sonra çalışır: İngilizce açılışta index.html'deki hazır Türkçe metinler bir an görünmesin
//    diye gövde ayrıştırılınca (readystatechange → interactive, defer betiklerden önce) küçük sözlükle çevrilir. i18n.js
//    bunları zaten çevrilmiş sayar (katalogdaki metinle aynı). Sözlük katalogla aynı olmalı ve index.html'deki her hazır
//    metni kapsamalı (tests/acilis.test.js).
// 3) İlk ekranın verisi (/v1/baslangic) app.js inip çalışmayı beklemeden burada istenir; app.js basla() bu yanıtı kullanır
//    (window.NABIZ_BASLANGIC). İngilizcede i18n.js'in fetch'e eklediği "X-Dil: en" burada elle.
(function () {
  'use strict';
  /* ACILIS_EN başı */
  var ACILIS_EN = {
    "Kişi seç": "Choose a person",
    "Ekipman": "Equipment",
    "Etiket": "Tag",
    "Kayıp": "Loss",
    "Bakım": "Maintenance",
    "Özet": "Summary",
    "Yükleniyor…": "Loading…",
    "Kim olarak çalışıyorsun?": "Who are you working as?",
    "Kontrol ve etiket kayıtlarına bu ad yazılır. Kırmızı etiketi yalnız teknisyen ve mühendislik yöneticisi kapatabilir.": "This name is written on check and tag records. Only a technician or shift lead can close a red tag.",
    "Kapat": "Close",
    "Portföy projesi:": "Portfolio project:",
    "· Ekipman ve kişi kaynağı:": "· Equipment and people source:",
    "· PolyForm Shield 1.0.0 ·": "· PolyForm Shield 1.0.0 ·",
    "kaynak": "source",
    "Gizlilik": "Privacy",
    "Geri bildirim ver": "Give feedback",
    "Kurum girişi": "Organisation sign-in",
    "Bölümler": "Sections"
  };
  /* ACILIS_EN sonu */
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
  if (dil !== 'en') return;
  document.write('<script src="i18n-en.js" defer><\/script>');
  // Gövde henüz yok: hazır metinler gövde ayrıştırılınca, ilk boyamadan önce çevrilir
  document.addEventListener('readystatechange', function cevir() {
    document.removeEventListener('readystatechange', cevir);
    var c = function (v) { return Object.prototype.hasOwnProperty.call(ACILIS_EN, v) && ACILIS_EN[v] ? ACILIS_EN[v] : v; };
    document.querySelectorAll('[data-i18n],[data-i18n-attr]').forEach(function (e) {
      if (e.hasAttribute('data-i18n')) e.textContent = c(e.textContent.trim());
      (e.getAttribute('data-i18n-attr') || '').split(/\s+/).forEach(function (n) {
        var v = n && e.getAttribute(n); if (v) e.setAttribute(n, c(v));
      });
    });
    // Dil düğmesi öbür dili gösterir (app.js aynısını yapar)
    var d = document.getElementById('dil');
    if (d) { d.textContent = 'Türkçe'; d.lang = 'tr'; }
    document.documentElement.lang = 'en';
  });
})();
