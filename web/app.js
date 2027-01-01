// Anonim kullanım ölçümü ve geri bildirim düğmesi (ortak servis: olcum.ysfdurak.com; kaynak: ysfdurak.com → sunucu/olcum).
// Yalnız resmî demo adresinde yüklenir: kurum kurulumları dışarıya hiç istek atmaz (çalışan takibi yapılmaz).
// Gönderilenler: ekran ve işlem adı (ör. "kontrol"), aktif süre, cihaz türü, dil. Ekipman kodu, not, fotoğraf, kişi gönderilmez.
// Dil düğmesi (i18n.js + i18n-en.js, anahtar tabanlı): İngilizcedeyken Türkçeye, Türkçedeyken İngilizceye geçer
const dilDugmesi = document.getElementById('dil');
if (dilDugmesi) {
  dilDugmesi.textContent = window.DIL === 'en' ? 'Türkçe' : 'English';
  dilDugmesi.lang = window.DIL === 'en' ? 'tr' : 'en';
  dilDugmesi.addEventListener('click', () => window.dilDegistir(window.DIL === 'en' ? 'tr' : 'en'));
}

const OLCUM_ACIK = location.hostname === 'nabiz.ysfdurak.com';
if (OLCUM_ACIK) {
  const s = document.createElement('script');
  s.src = 'https://olcum.ysfdurak.com/olcum.js';
  s.defer = true;
  s.dataset.proje = 'nabiz';
  s.dataset.renk = '#1f3a5f';
  document.head.appendChild(s);
} else {
  // Resmî demo dışında (kurum kurulumu, yerel kopya) ortak ölçüm yüklenmez; yerine ağ isteği göndermeyen
  // "Geri bildirim ver" düğmesi gelir (ysfdurak.com/sablonlar/geri-bildirim). Ayarı index.html'deki
  // <meta name="geri-bildirim">; kurum adresi ve kapatma sunucuda NABIZ_GERI_BILDIRIM_ADRES / NABIZ_GERI_BILDIRIM=kapali.
  const g = document.createElement('script');
  g.src = '/geri-bildirim.js';
  g.defer = true;
  // Telefonda köşe düğmesi kontrolün "Sorun var" ve etiketin "Kapat" düğmesinin üstüne biniyordu: dar ekranda köşede değil,
  // sayfanın altında durur (şablonun data-dugme="yok" ayarı). Kurum kapattıysa alttaki de görünmez.
  if (window.innerWidth < 600) {
    g.dataset.dugme = 'yok';
    g.addEventListener('load', () => {
      const d = document.getElementById('geri-bildirim-alt');
      if (!d || !window.geriBildirim || window.geriBildirim.kapali) return;
      d.hidden = false;
      d.querySelector('button').addEventListener('click', () => window.geriBildirim.ac());
    });
  }
  document.head.appendChild(g);
}
function olc(tur, ad) {
  if (!OLCUM_ACIK) return;
  if (window.olcum && window.olcum[tur]) window.olcum[tur](ad);
  else (window.olcumKuyruk ||= []).push([tur, ad]);
}
// İşlem adı yalnız sabit yol parçalarından: /v1/etiket/12/kapat → "islem:etiket_kapat" (kimlikler atılır).
const islemAdi = (yol) => 'islem:' + yol.split('?')[0].split('/').filter((p) => /^[a-z-]+$/.test(p) && p !== 'v1').join('_');

// Nabız telefon arayüzü. Adres çubuğundaki #/... yolu sayfayı seçer; QR kodu #/e/<kod> açar.
// Güvenlik: sayfaya giden her metin textContent ile yazılır (el yardımcısı); innerHTML kullanılmaz.
'use strict';

const $ = (id) => document.getElementById(id);
const icerik = $('icerik');
let S = null; // /v1/baslangic: ekipmanlar, kişiler, kontrol listeleri, bağlantılar

function el(etiket, ozellik = {}, ...cocuklar) {
  const e = document.createElement(etiket);
  for (const [k, v] of Object.entries(ozellik)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  // Sunucudan ve Arıza Defteri'nden gelen değer İngilizcede __d() ile katalogdan çevrilir; kullanıcının yazdığı metin
  // translate="no" öğede durur ve çevrilmez.
  const cevir = ozellik.translate === 'no' ? String : (x) => window.__d(String(x));
  for (const c of cocuklar.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(cevir(c)));
  return e;
}

/** SVG öğesi (grafikler için; yine yalnız DOM API, metin textContent ile). */
function svg(etiket, ozellik = {}, ...cocuklar) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', etiket);
  for (const [k, v] of Object.entries(ozellik)) if (v != null) e.setAttribute(k, String(v));
  for (const c of cocuklar.flat()) if (c != null) e.append(c instanceof Node ? c : document.createTextNode(window.__d(String(c))));
  return e;
}

// --- yardımcılar --------------------------------------------------------------------------------
const istemciKimligi = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
const depo = {
  oku(a) { try { return localStorage.getItem(a); } catch { return null; } },
  yaz(a, d) { try { localStorage.setItem(a, d); return true; } catch { return false; /* depo dolu ya da kapalı */ } },
};
/**
 * Bağlantısız kontrol kuyruğu. Kontrol gönderilirken ağ yoksa (raf arası kapsama boşluğu) telefonda saklanır; bağlantı
 * gelince, uygulama açılınca ve dakikada bir yeniden gönderilir. Her kontrolün istemciId'si vardır: sunucu aynı kontrolü
 * ikinci kez yazmaz. Kural hatası (ör. 12 saatten eski) gelen kayıt kuyruktan düşer ve kullanıcıya söylenir.
 */
const KUYRUK = 'nabiz_bekleyen_kontrol';   // etiketler de burada bekler (tip: 'etiket'); ad eski sürümdeki kayıtlar kaybolmasın diye aynı
const kuyruk = {
  oku() { try { return JSON.parse(depo.oku(KUYRUK) || '[]'); } catch { return []; } },
  yaz(l) { const tamam = depo.yaz(KUYRUK, JSON.stringify(l.slice(-50))); bekleyenSerit(); return tamam; },
  /** false: telefona yazılamadı. Çağıran "saklandı" demez, formu açık bırakır (24 Aralık 2026: dolu depoda kontrol kayboluyordu). */
  ekle(k) { return this.yaz([...this.oku(), k]); },
};
const saklanamadi = () => __('Bağlantı yok, telefonun deposu da dolu ya da kapalı: kayıt saklanamadı. Bu sayfayı kapatma; bağlantı gelince yeniden gönder.');
/** Kayıt oturumdaki kişiden başkasına mı ait (yalnız GIRIS=kisi ve şef olmayan oturum)? */
const baskasininKaydi = (k) => { const o = S ? oturumKisisi() : null; return !!o && o.rol !== 'sef' && !!k.kisi && k.kisi !== o.kod; };
const agHatasi = (err) => err instanceof TypeError || err?.durum === 0;
function bekleyenSerit() {
  const l = kuyruk.oku(), n = l.length, e = l.filter((x) => x.tip === 'etiket').length, s = $('bekleyen-serit');
  if (!s) return;
  s.classList.toggle('gizli', !n);
  const digerKisi = l.filter(baskasininKaydi).length;
  s.textContent = (!n ? '' : !e ? __('{0} kontrol telefonda bekliyor: bağlantı gelince kendiliğinden gönderilecek.', [n])
    : n === e ? __('{0} etiket telefonda bekliyor: bağlantı gelince kendiliğinden gönderilecek.', [e])
      : __('{0} kontrol ve {1} etiket telefonda bekliyor: bağlantı gelince kendiliğinden gönderilecek.', [n - e, e]))
    + (digerKisi ? ' ' + __('{0} kayıt başka kişinin: o kişi kendi PIN\'iyle girince gider.', [digerKisi]) : '');
}
async function kuyruguGonder() {
  if (kuyruguGonder.calisiyor) return;
  kuyruguGonder.calisiyor = true;
  try {
    for (const k of kuyruk.oku()) {
      // Ortak telefon (GIRIS=kisi): başka kişinin bekleyen kaydı bu oturumla gönderilmez (sunucu 403 verir, kayıt silinirdi);
      // sahibi kendi PIN'iyle girince gider. Şef vekaleten gönderebilir (sunucu izini tutar).
      if (baskasininKaydi(k)) continue;
      const { tip, ...govde } = k;
      const etiketMi = tip === 'etiket';
      try {
        await api(etiketMi ? '/v1/etiket' : '/v1/kontrol', { method: 'POST', govde });
        kuyruk.yaz(kuyruk.oku().filter((x) => x.istemciId !== k.istemciId));
        bildir(etiketMi ? __('{0} etiketi gönderildi.', [k.ekipman]) : __('{0} kontrolü gönderildi.', [k.ekipman]));
      } catch (err) {
        // ağ yok, sunucu meşgul ya da oturum bitmiş (yeniden girince gider): kayıt durur
        if (agHatasi(err) || err.durum >= 500 || err.durum === 429 || err.durum === 401) break;
        kuyruk.yaz(kuyruk.oku().filter((x) => x.istemciId !== k.istemciId));
        bildir(etiketMi ? __('{0} etiketi gönderilemedi ({1}): {2}', [k.ekipman, k.aciklama, err.message]) : __('{0} kontrolü gönderilemedi: {1}', [k.ekipman, err.message]), 'hata');
      }
    }
  } finally { kuyruguGonder.calisiyor = false; }
}
/**
 * Yarım kalan form ve kontrol: yenileme, geri tuşu, dil ve kişi değişimi ekranı yeniden çizer; yazılan kaybolmasın. Yalnız bu
 * sekmede (sessionStorage) ve en çok 2 saat durur; kaydedilince silinir. Fotoğraf yalnız bellekte tutulur, yenilemede gider.
 */
// Taslak yazan kişinindir: ortak telefonda Cem'in işaretlediği emniyet maddesi Derya'nın adıyla kaydedilmesin. Kişi seçmeden
// yazılan form ("-") sahipsizdir; ilk seçilen kişiye geçer.
const taslak = {
  fotolar: new Map(),
  anahtar: (ad, kim = kisi()?.kod || '-') => `nabiz_taslak:${kim}:${ad}`,
  oku(ad, omurMs = 2 * 3_600_000) {
    try {
      const x = JSON.parse(sessionStorage.getItem(this.anahtar(ad)) ?? sessionStorage.getItem(this.anahtar(ad, '-')));
      return x && Date.now() - x.zaman < omurMs ? x.veri : null;
    } catch { return null; }
  },
  yaz(ad, veri) {
    try {
      sessionStorage.setItem(this.anahtar(ad), JSON.stringify({ zaman: Date.now(), veri }));
      if (kisi()) sessionStorage.removeItem(this.anahtar(ad, '-'));
    } catch { /* depolama kapalı */ }
  },
  sil(ad) {
    this.fotoSil(ad);
    try { sessionStorage.removeItem(this.anahtar(ad)); sessionStorage.removeItem(this.anahtar(ad, '-')); } catch { /* depolama kapalı */ }
  },
  foto(ad) { return this.fotolar.get(this.anahtar(ad)) ?? this.fotolar.get(this.anahtar(ad, '-')) ?? null; },
  fotoYaz(ad, b) { this.fotolar.set(this.anahtar(ad), b); },
  fotoSil(ad) { this.fotolar.delete(this.anahtar(ad)); this.fotolar.delete(this.anahtar(ad, '-')); },
  /** Tek alanlı form (kapatma notu): eski değeri koyar, yazdıkça saklar. */
  bagla(ad, alan) { alan.value = this.oku(ad) || ''; alan.addEventListener('input', () => this.yaz(ad, alan.value)); return alan; },
};
// Gün.ay İngilizcede ay adıyla ("17 Dec"): "09.01" ve "09/01" ABD'li okura 1 Eylül'dür. yil: yıl da yazılır.
const GUN_EN = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const gunYaz = (g, yil = false) => (window.DIL === 'en' ? `${GUN_EN.format(new Date(`${g.slice(0, 10)}T12:00:00Z`))}${yil ? ` ${g.slice(0, 4)}` : ''}` : `${g.slice(8, 10)}.${g.slice(5, 7)}${yil ? `.${g.slice(0, 4)}` : ''}`);
const saat = (iso) => (iso ? iso.slice(11, 16) : '');
const gunSaat = (iso) => (iso ? `${gunYaz(iso)} ${iso.slice(11, 16)}` : '');
/** Hedef gün (YYYY-AA-GG) → "28.11"; gecikmişse kırmızı rozet. */
const hedefGun = (g) => (g ? gunYaz(g) : '');
const hedefRozeti = (t) => (t.durum !== 'acik' || !t.hedef ? null : t.gecikti ? rozet('kirmizi koyu', __('{0} gün gecikti', [t.gecikmeGun])) : rozet('gri', __('Hedef {0}', [hedefGun(t.hedef)])));
/** Hedefi ileri alınmış açık etiket: gecikme rozeti kalksa da ilk hedef görünür kalır. */
const ertelemeRozeti = (t) => (t.durum === 'acik' && t.erteleme ? rozet('turuncu', __('Ertelendi · ilk hedef {0}', [hedefGun(t.ilkHedef)])) : null);
/** Sorumlu olabilecekler: kırmızıda teknisyen, beyazda operatör ve teknisyen (kurallar.js ile aynı). */
const sorumlular = (renk) => aktifKisiler().filter((k) => (renk === 'kirmizi' ? k.rol === 'teknisyen' : ['operator', 'teknisyen'].includes(k.rol)));
/** datetime-local alanının değeri, kurulumun saatiyle (sunucu da öyle okur). */
const yerelAn = (kaymaMs = 0) => OrtakSaat.kurulumYerel(Date.now() + kaymaMs);
const bugunGun = () => OrtakSaat.kurulumGunu();
// Yüzde işareti Türkçede başta (%36), İngilizcede sonda (36%)
const yuzdeIsareti = (n) => (window.DIL === 'en' ? `${n}%` : `%${n}`);
const yuzde = (x) => (x == null ? '–' : yuzdeIsareti(Math.round(x * 100)));
const yuzde1 = (x) => (x == null ? '–' : yuzdeIsareti((x * 100).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })));
const sayi = (x, b = 0) => (x == null ? '–' : Number(x).toLocaleString('tr-TR', { maximumFractionDigits: b }));
const saatDk = (dk) => (dk == null ? '–' : dk >= 120 ? __('{0} sa', [sayi(dk / 60, 1)]) : __('{0} dk', [sayi(dk)]));
const SINIF = { asinma: [__('Aşınma'), 'kirmizi'], rastgele: [__('Rastgele'), 'gri'], erken: [__('Erken dönem'), 'sari'], yetersiz: [__('Yetersiz veri'), 'beyaz'] };
const KAYIP_AD = { ariza: __('Ekipman arızası'), ayar: __('Kurulum ve ayar'), kucuk_durus: __('Küçük duruşlar'), hiz: __('Hız düşüklüğü'), kalite: __('Hata ve hasar'), baslangic: __('Başlangıç kayıpları') };
/** Yatay çubuk: oran 0-1, CSSOM ile genişlik (CSP satır içi stile izin vermez). */
function cubuk(oran, sinif = '') {
  const ic = el('span', { class: `cubuk-ic ${sinif}` });
  ic.style.width = `${Math.max(0, Math.min(1, oran || 0)) * 100}%`;
  return el('span', { class: 'cubuk', 'aria-hidden': 'true' }, ic);
}
/** Excel (CSV) bağlantısı düz gezinmedir, dil başlığı taşımaz: dil adrese yazılır. */
const csvAdresi = (yol) => `${yol}${window.DIL === 'en' ? '&lang=en' : ''}`;
/** Duran ekipmanın nedeni (sunucudan: etiket, durus, emniyet). */
const DURMA_NEDENI = {
  emniyet: __('Kontrolde emniyet sorunu işaretlendi, etiketi açılmadı: ekipmanı kullanma.'),
  etiket: __('"Ekipman çalışamıyor" etiketi açık: ekipmanı kullanma.'),
  durus: __('Süren bir duruş kaydı var.'),
};
const durmaCumlesi = (nedenler) => [__('Ekipman duruyor.'), ...['emniyet', 'etiket', 'durus'].filter((n) => nedenler.includes(n)).map((n) => DURMA_NEDENI[n])].join(' ');
/** Kontrolde işaretlenip etiketi açılmamış sorunlar: her satır etiketi açmaya götürür. */
function etiketsizKutusu(liste, ekipman) {
  if (!liste?.length) return null;
  return el('section', { class: 'grup etiketsiz' }, el('h2', {}, __('Etiketi açılmamış sorunlar ({0})', [liste.length])),
    el('ul', { class: 'liste' }, ...liste.map((x) => {
      const kod = x.ekipman || ekipman;
      return el('li', {}, el('a', { class: 'satir', href: `#/etiket-ac/${kod}?madde=${encodeURIComponent(x.madde)}&kontrol=${encodeURIComponent(x.kontrol)}` },
        el('span', { class: 'satir-ana' }, el('strong', {}, kod), ' ', sorunMetni(x.metin)),
        el('span', { class: 'satir-yan soluk' }, `${gunSaat(x.zaman)} · ${x.kisiAd} `, x.emniyet ? rozet('kirmizi koyu', __('Emniyet')) : null, ' ', rozet(x.renk, x.renk === 'kirmizi' ? __('Kırmızı etiket aç') : __('Beyaz etiket aç')))));
    })));
}
/** Liste maddeleri olumlu yazılıdır ("Fren tutuyor"): sorun olarak gösterilirken öyle okunmasın. */
const sorunMetni = (metin) => __('Uygun değil: "{0}"', [window.__d(metin)]);
const ROL = { operator: __('Operatör'), teknisyen: __('Teknisyen'), sef: __('Mühendislik yöneticisi') };
const HEDEF = { ariza_bildir: __('Arıza Defteri: arıza bildir'), ariza_kapat: __('Arıza Defteri: arızayı kapat'), ariza_yeniden_ac: __('Arıza Defteri: arızayı yeniden aç') };
const GDURUM = { bekliyor: __('Gönderilecek'), gonderildi: __('Gönderildi'), hata: __('Gönderilemedi'), benzetim: __('Benzetim') };
const ekipmanBul = (kod) => S.ekipmanlar.find((e) => e.kod === kod);
/** Arıza Defteri Tanımlar'da pasife alınan kişi ve tür yeni işlemde seçilmez (eski kayıtlarda adı görünür). */
const pasifAd = (ad, x) => (x.pasif ? `${ad} · ${__('pasif')}` : ad);
const aktifKisiler = () => S.kisiler.filter((k) => !k.pasif);
const aktifTurler = (tip) => S.arizaTurleri.filter((t) => t.tip === tip && !t.pasif);
// GIRIS=kisi: kişi oturumdan gelir; mühendislik yöneticisi vekaleten başka birini seçebilir (sunucu iz kaydı tutar).
const oturumKisisi = () => (S?.oturumKisi ? S.kisiler.find((k) => k.kod === S.oturumKisi) || null : null);
const kisi = () => {
  const o = oturumKisisi();
  const secili = S?.kisiler.find((k) => k.kod === depo.oku('nabiz_kisi')) || null;
  if (o && o.rol !== 'sef') return o;
  if (o) return secili || o;
  return secili;
};

/**
 * Alt bildirim. Bilgi ve uyarı 4 sn'de kaybolur. Hata (ör. bağlantı yokken "Etiketi aç") kullanıcı dokunana ya da ekran
 * değişene kadar kalır: raf arasında telefonu cebine koyan operatör 4 sn'lik iletiyi kaçırır ve formu kaydedildi sanar.
 * (Kullanıcı gibi deneyen ajan, Aralık 2026: duruş ve etiket ekranında "bağlantı kopunca ekranda uyarı yok".)
 */
function bildir(metin, tur = 'bilgi') {
  const b = $('bildirim');
  b.textContent = metin;
  b.className = `bildirim ${tur}`;
  b.setAttribute('role', tur === 'hata' ? 'alert' : 'status');
  clearTimeout(bildir.z);
  if (tur === 'hata') {
    b.title = __('Kapatmak için dokun');
    // Kalıcı hata ekranın altındaki tam genişlik düğmenin (Kaydet, Etiketi aç) üstüne biniyordu: "tekrar dene" için
    // düğmeye dokunulamıyordu (ajan, ortak gece yük testi 4–5 Aralık 2026). main altta boşluk bırakır (style.css);
    // az önce dokunulan düğme bildirimin üstüne kaydırılır.
    const odak = document.activeElement;
    if (odak && odak !== document.body && odak.getBoundingClientRect().bottom > b.getBoundingClientRect().top - 8) odak.scrollIntoView({ block: 'center' });
    return;
  }
  b.title = '';
  bildir.z = setTimeout(() => b.classList.add('gizli'), 4000);
}
const bildirimKapat = () => { clearTimeout(bildir.z); $('bildirim').classList.add('gizli'); };

// fetch yalnız ağ düzeyinde (bağlantı yok, DNS, sunucu kapalı) düşer ve tarayıcının ham İngilizce iletisini taşır ("Failed to
// fetch" Chrome'da, "Load failed" Safari'de). Kullanıcı ne olduğunu ve ne yapacağını Türkçe görsün. Hata durum 0 ve ag=true ile
// işaretlenir: bağlantısız kuyruk ve ekranlar onu ağ hatası olarak tanımaya devam eder.
// (Kullanıcı gibi deneyen ajan, ortak gece yük testi, Aralık 2026.)
const BAGLANTI_OKU = __('Sunucuya ulaşılamıyor. İnternet bağlantını kontrol et; bağlantı gelince sayfayı yenile.');
const BAGLANTI_YAZ = __('Bağlantı yok, kaydedilmedi. Bağlantı gelince tekrar dene; yazdıkların silinmedi.');
const YANIT_OKU = __('Sunucudan beklenmeyen bir yanıt geldi: araya ağın giriş sayfası girmiş olabilir. Sayfayı yenile.');
const YANIT_YAZ = __('Sunucudan beklenmeyen bir yanıt geldi, kaydedilmedi: araya ağın giriş sayfası girmiş olabilir. Ağa giriş yapıp tekrar dene; yazdıkların silinmedi.');
// istek: önceden başlatılmış yanıt sözü (açılışta i18n-yukle.js /v1/baslangic'i app.js'i beklemeden ister); yanıt aynı yoldan işlenir.
async function api(yol, { method = 'GET', govde, ham, tur, ekransiz = false, istek = null } = {}) {
  const ayar = { method, headers: { Accept: 'application/json' } };
  // Özet ekranının kişi kırılımı yalnız şefe (ön test kararı 18 Aralık 2026). GIRIS=kisi'de sunucu kimliği oturumdan alır,
  // bu başlığa bakmaz; demoda ve ortak girişte telefonda seçilen kişi okumada bu başlıkla gider.
  // Ortak girişte PIN'siz şefe sunucu özeti kırılımsız ve sefPin:true ile verir (403 değil).
  const okuyan = S ? kisi() : null;
  if (okuyan) ayar.headers['X-Nabiz-Kisi'] = okuyan.kod;
  if (govde) { ayar.headers['Content-Type'] = 'application/json'; ayar.body = JSON.stringify(govde); }
  if (ham) { ayar.headers['Content-Type'] = tur; ayar.body = ham; }
  // Okuma sürerken başka ekrana geçildiyse geç gelen yanıt yeni ekranın (yarım yazılmış formun) üstüne çizmesin: çağıran beklemede kalır
  const ekranNo = yonlendir.no;
  // ekransiz: yanıt bir ekrana değil uygulamaya aittir (/v1/baslangic), ekran değişse de beklenir. Girişte location.hash = '#/'
  // ekran numarasını artırıyor, yanıt bayat sayılıyor ve giriş ekranı takılı kalıyordu (ortak gece yük testi, 17 Aralık 2026).
  const bayat = () => !ekransiz && method === 'GET' && ekranNo !== yonlendir.no;
  const bekle = () => new Promise(() => {});
  let y;
  try { y = await (istek || fetch(yol, ayar)); } catch (e) {
    if (bayat()) return bekle();
    const h = new Error(method === 'GET' ? BAGLANTI_OKU : BAGLANTI_YAZ); h.durum = 0; h.ag = true; h.cause = e; throw h;
  }
  // 200 durumuyla JSON olmayan yanıt: araya ağın giriş ya da vekil sayfası girmiş, istek sunucuya ulaşmamış. Ağ hatası sayılır;
  // yoksa bekleyen kontrol "gönderildi" denip telefondan siliniyordu (1 Ocak 2027).
  let v;
  try { v = await y.json(); } catch (e) {
    if (bayat()) return bekle();
    if (y.ok) { const h = new Error(method === 'GET' ? YANIT_OKU : YANIT_YAZ); h.durum = 0; h.ag = true; h.cause = e; throw h; }
    v = {};
  }
  if (bayat()) return bekle();
  if (y.status === 401 && v.kod === 'alan_yok') { location.reload(); throw new Error(v.hata); }
  if (!y.ok) { const h = new Error(v.hata || __('İstek başarısız.')); h.kod = v.kod; h.durum = y.status; h.girisModu = v.girisModu; h.benzer = v.benzer; h.engel = v.engel; throw h; }
  if (method === 'POST' && yol !== '/v1/giris') olc('olay', islemAdi(yol));
  return v;
}

function sayfa(...cocuklar) {
  icerik.replaceChildren(...cocuklar.flat().filter((c) => c != null && c !== false)); // koşullu bölümler null gelebilir
  const b = icerik.querySelector('h1'); // her ekranın kendi sekme başlığı olsun (geçmiş listesi, ekran okuyucu)
  document.title = [b?.textContent, 'Nabız'].filter(Boolean).join(' · ');
  icerik.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
const hataKutusu = (m) => el('p', { class: 'hata' }, m);
const geri = (href, metin = __('Geri')) => el('a', { class: 'geri', href }, `← ${metin}`);
const rozet = (renk, metin) => el('span', { class: `rozet ${renk}` }, metin);

function kisiZorunlu() {
  const k = kisi();
  if (!k) { kisiSec(); bildir(__('Önce kim olarak çalıştığını seç.'), 'uyari'); }
  return k;
}

// --- kişi seçimi ---------------------------------------------------------------------------------
function kisiDugmesi() {
  const k = kisi();
  const o = oturumKisisi();
  $('kisi-dugme').textContent = k ? `${k.ad} · ${ROL[k.rol]}${o && k.kod !== o.kod ? ` (${__('vekaleten')})` : ''}` : __('Kişi seç');
}
/**
 * Kişi girişinden çıkış (GIRIS=kisi). Ön test 18 Aralık 2026: ileti "çıkış yapıp gir" diyordu ama çıkış düğmesi yoktu; ortak
 * telefonda sonraki vardiya önceki kişinin 12 saatlik oturumuyla, onun adına kayıt açıyordu. Telefonda bekleyen kayıtlar silinmez:
 * sahibi yeniden girince gönderilir (kuyruguGonder).
 */
async function cikisYap() {
  try { await api('/v1/cikis', { method: 'POST' }); } catch (err) { bildir(err.message, 'hata'); return; }
  depo.yaz('nabiz_kisi', '');
  location.hash = '#/';
  location.reload();
}
const cikisDugmesi = (o) => {
  const bekleyen = kuyruk.oku().filter((x) => x.kisi === o.kod).length;
  return [
    bekleyen ? el('p', { class: 'uyari-kutu' }, __('Telefonda {0} kaydın bekliyor; silinmez, kendi PIN\'inle yeniden girince gönderilir.', [bekleyen])) : null,
    el('button', { type: 'button', class: 'dugme', onclick: cikisYap }, __('Çıkış yap ({0})', [o.ad])),
  ];
};

function kisiSec(rolSecili, rolListesi) {
  const o = oturumKisisi();
  if (o && o.rol !== 'sef') {
    $('kisi-listesi').replaceChildren(el('p', {}, __('{0} olarak giriş yaptın. Başka kişiyle çalışmak için çıkış yapıp o kişinin PIN\'iyle gir.', [o.ad])), ...cikisDugmesi(o).filter(Boolean));
    if (!$('kisi-penceresi').open) $('kisi-penceresi').showModal();
    return;
  }
  // Önce rol, sonra kişi: 26 kişilik tek liste ilk kez gelen için ilk ekranda 41 seçenek demekti (Aralık 2026 taraması).
  // Seçili bir kişi varsa onun rolüyle açılır; "Rol değiştir" ile geri dönülür.
  const rol = rolListesi ? null : (rolSecili || kisi()?.rol);
  const ROL_ACIKLAMA = { operator: __('Vardiya kontrolü yapar, sorun görünce etiket açar.'), teknisyen: __('Etiketleri üstlenir, onarır, kapatır.'), sef: __('Geciken işleri görür, sorumlu atar, kaybı izler.') };
  if (!rol) {
    $('kisi-listesi').replaceChildren(el('fieldset', {}, el('legend', {}, __('Rolün ne?')),
      ...['operator', 'teknisyen', 'sef'].map((r) => el('button', {
        type: 'button', class: 'kisi-secenek', onclick: () => kisiSec(r),
      }, ROL[r], el('small', {}, __('{0} · {1} kişi', [ROL_ACIKLAMA[r], aktifKisiler().filter((k) => k.rol === r).length]))))));
  } else {
    $('kisi-listesi').replaceChildren(el('fieldset', {},
      el('legend', {}, ROL[rol]),
      ...aktifKisiler().filter((k) => k.rol === rol).map((k) => el('button', {
        type: 'button', class: 'kisi-secenek' + (k.kod === kisi()?.kod ? ' secili' : ''),
        onclick: () => { if (k.kod !== depo.oku('nabiz_kisi')) sefDogrulamasiniKapat(); depo.yaz('nabiz_kisi', k.kod); kisiDugmesi(); $('kisi-penceresi').close(); bildir(__('{0} olarak çalışıyorsun.', [k.ad])); yonlendir(); },
      }, k.ad, el('small', {}, __('{0}. vardiya', [k.vardiya]))))),
      el('button', { type: 'button', class: 'metin-dugme', onclick: () => kisiSec(undefined, true) }, __('← Rol değiştir')));
  }
  // Demo kimliği listeden seçilir; kurumda kimlik PIN'den gelir (ön test kararı 18 Aralık 2026): ziyaretçi farkı bilsin
  if (S.demo && !o) $('kisi-listesi').append(el('p', { class: 'ipucu demo-kimlik' }, __('Demoda rolleri denemek için kişiyi listeden seçersin. Kurumda herkes kendi PIN\'iyle girer ve yalnız kendi adına işlem yapar.')));
  if (o) $('kisi-listesi').append(...cikisDugmesi(o).filter(Boolean)); // şef: vekaleten kişi seçer, kendisi de çıkabilir
  if (!$('kisi-penceresi').open) $('kisi-penceresi').showModal();
}

// --- sayfalar ------------------------------------------------------------------------------------
async function ekipmanSayfasi() {
  const v = await api('/v1/ekipman');
  const bolgeler = [...new Set(v.ekipmanlar.map((e) => e.bolge))];
  const yapilan = v.ekipmanlar.filter((e) => e.calisiyor && e.kontrol).length;
  const beklenen = v.ekipmanlar.filter((e) => e.calisiyor).length;
  // Deneme adımı, kontrolü gerçekten eksik ve çalışan bir ekipmanı göstersin. Öyle biri yoksa duran ama kontrolü eksik
  // ekipman (21 Aralık 2026: tek eksik duran RT-02 iken öneri kontrolü yapılmış RT-03'e düşüyordu); o da yoksa ilk ekipman.
  const eksik = v.ekipmanlar.filter((e) => e.calisiyor && !e.kontrol);
  const oneri = (eksik.find((e) => !e.duruyor) ?? eksik[0] ?? v.ekipmanlar[0])?.kod ?? 'RT-03';
  sayfa(
    el('div', { class: 'baslik-satir' }, el('h1', {}, __('Ekipman')), el('span', { class: 'soluk' }, v.vardiya.no ? __('{0}. vardiya · kontrol {1}/{2}', [v.vardiya.no, yapilan, beklenen]) : __('Şu an vardiya dışı'))),
    el('p', { class: 'ipucu' }, __('Ekipmanın üzerindeki QR kodu telefon kamerasıyla okutursan doğrudan kartı açılır.')),
    // Demo ziyaretçisi (mülakatçı) 5 dakikada değeri görsün: üç adımlı yol
    S.demo ? el('div', { class: 'dene' }, el('strong', {}, __('5 dakikada dene')), el('ol', {},
      el('li', {}, el('a', { href: `#/kontrol/${oneri}` }, __('{0} vardiya kontrolünü yap', [oneri])), __(', bir maddeyi "Sorun var" işaretle ve etiket aç.')),
      el('li', {}, el('a', { href: '#/etiketler?durum=acik&ek=geciken' }, __('Geciken etiketlere')), (' ' + __('bak; teknisyen olarak birine sorumlu ata.'))),
      el('li', {}, el('a', { href: '#/kayip' }, __('Kayıp')), ' ' + __('ve') + ' ', el('a', { href: '#/bakim' }, __('Bakım')), __(': OEE, geciken bakımlar, bakım aralığı önerisi, Pareto\'dan A3 taslağı.')))) : null,
    ...bolgeler.map((b) => el('section', { class: 'grup' },
      el('h2', {}, b),
      el('ul', { class: 'liste' }, ...v.ekipmanlar.filter((e) => e.bolge === b).map((e) => el('li', {},
        el('a', { class: 'satir', href: `#/e/${e.kod}` },
          el('span', { class: 'satir-ana' }, el('strong', {}, e.kod), ' ', e.ad.replace(/\s*\(.*\)$/, '')),
          el('span', { class: 'satir-yan', 'data-kod': e.kod },
            !e.calisiyor ? rozet('gri', __('Bu vardiya çalışmıyor'))
              : e.kontrol ? rozet(e.kontrol.nokSayisi ? 'sari' : 'yesil', e.kontrol.nokSayisi ? __('Kontrol {0} · {1} sorun', [e.kontrol.saat, e.kontrol.nokSayisi]) : __('Kontrol {0}', [e.kontrol.saat]))
                : rozet('turuncu', __('Kontrol yok')),
            e.acikEtiket.kirmizi ? rozet('kirmizi', __('{0} kırmızı', [e.acikEtiket.kirmizi])) : null,
            e.acikEtiket.beyaz ? rozet('beyaz', __('{0} beyaz', [e.acikEtiket.beyaz])) : null,
            e.duruyor ? rozet('kirmizi koyu', __('Duruyor')) : null,
            e.etiketsiz.some((x) => x.emniyet) ? rozet('kirmizi koyu', __('Emniyet: etiket açılmadı')) : e.etiketsiz.length ? rozet('turuncu', __('{0} sorunun etiketi yok', [e.etiketsiz.length])) : null,
            e.acikEtiket.geciken ? rozet('turuncu', __('{0} gecikti', [e.acikEtiket.geciken])) : null))))))),
  );
  // Planlı bakım gecikmesi Arıza Defteri'nden gelir: liste beklemesin, gelince rozet eklensin (gelmezse sessiz)
  bakimAl().then((b) => {
    for (const x of b?.satirlar || []) {
      if (x.durum !== 'gecikti') continue;
      const yer = document.querySelector(`.satir-yan[data-kod="${x.kod}"]`);
      if (yer) yer.append(' ', rozet('kirmizi', __('Bakım {0} gün gecikti', [x.gecikmeGun])));
    }
  });
}

/** Bakım tablosu (sunucuda 1 dk önbellekli); hata olursa null. */
async function bakimAl() {
  try { return await api('/v1/bakim'); } catch { return null; }
}
const BAKIM_DURUM = { gecikti: ['kirmizi', __('Takvime göre gecikti')], oneriye_gore: ['turuncu', __('Önerilen aralık aşıldı')], yaklasiyor: ['sari', __('Yaklaşıyor')], kayit_yok: ['gri', __('Bakım kaydı yok')], normal: ['yesil', __('Zamanında')] };
const gunAy = (g) => (g ? gunYaz(g) : '–');
/** Bakım satırının tek cümlesi: son bakım, sayaç, sıradaki. */
const bakimCumlesi = (x) => x.durum === 'kayit_yok' ? __('Son planlı bakımın tarihi bilinmiyor; bir kez girilince takvim işler.') : __('Son bakım {0} · {1} gün{2} · sıradaki {3}{4}', [gunAy(x.sonBakim), x.bakimdanBeriGun ?? '–', x.bakimdanBeriSaat != null ? ' / ' + __('{0} çalışma saati', [sayi(x.bakimdanBeriSaat)]) : '', gunAy(x.sonrakiPlan), x.durum === 'gecikti' ? (' ' + __('({0} gün geç)', [x.gecikmeGun])) : '']);

async function kartSayfasi(kod) {
  const v = await api(`/v1/ekipman/${encodeURIComponent(kod)}`);
  const e = v.ekipman;
  const bakimYeri = el('p', { class: 'soluk bakim-satir' });
  bakimAl().then((b) => {
    const x = b?.satirlar.find((y) => y.kod === e.kod);
    if (!x) return;
    bakimYeri.replaceChildren(rozet(BAKIM_DURUM[x.durum][0], BAKIM_DURUM[x.durum][1]), ' ', bakimCumlesi(x),
      x.onerilenGun ? (' ' + __('· veri {0} günde bir öneriyor', [x.onerilenGun])) : '');
  });
  sayfa(
    geri('#/', __('Ekipman')),
    el('div', { class: 'kart-baslik' }, el('p', { class: 'soluk' }, `${e.tipAd} · ${e.bolge}`), el('h1', {}, `${e.kod} · ${e.ad}`)),
    e.pasif ? el('p', { class: 'uyari-kutu', role: 'status' }, __('Bu ekipman pasife alınmış: yeni kontrol, etiket ya da duruş açılmaz.')) : null,
    v.duruyor ? el('p', { class: 'durum kirmizi' }, durmaCumlesi(v.duruyor)) : null,
    v.buVardiya
      ? el('p', { class: `durum ${v.buVardiya.nokSayisi ? 'sari' : 'yesil'}` }, __('Bu vardiyanın kontrolü yapıldı: {0}, {1}{2}', [saat(v.buVardiya.bitis), v.buVardiya.kisiAd, v.buVardiya.nokSayisi ? (' ' + __('· {0} sorunlu madde', [v.buVardiya.nokSayisi])) : (' ' + __('· sorun yok'))]))
      : el('p', { class: 'durum turuncu' }, __('Bu vardiyanın kontrolü henüz yapılmadı.')),
    el('div', { class: 'dugmeler' },
      el('a', { class: 'dugme birincil', href: `#/kontrol/${e.kod}` }, v.buVardiya ? __('Yeniden kontrol et') : __('Vardiya kontrolünü başlat')),
      el('a', { class: 'dugme', href: `#/etiket-ac/${e.kod}` }, __('Etiket aç'))),
    etiketsizKutusu(v.etiketsiz, e.kod),
    bakimYeri,
    !e.pasif && ['teknisyen', 'sef'].includes(kisi()?.rol) ? el('p', {}, el('a', { class: 'dugme kucuk', href: `#/durus/${e.kod}?planli=1` }, __('Planlı bakım yapıldı'))) : null,
    el('section', { class: 'grup' }, el('h2', {}, __('Açık etiketler ({0})', [v.acikEtiketler.length])),
      v.acikEtiketler.length ? etiketListesi(v.acikEtiketler) : el('p', { class: 'soluk' }, __('Açık etiket yok.'))),
    el('section', { class: 'grup' }, el('h2', {}, __('Son kontroller')),
      v.sonKontroller.length ? el('ul', { class: 'liste sade' }, ...v.sonKontroller.map((k) => el('li', {},
        `${gunSaat(k.bitis)} · ${vardiyaAd(k.vardiya)} · ${k.kisiAd} · ${__('{0} sn', [k.sureSn])} · `,
        k.nokSayisi ? rozet('sari', __('{0} sorun', [k.nokSayisi])) : rozet('yesil', __('sorun yok'))))) : el('p', { class: 'soluk' }, __('Son 7 günde kontrol yok.'))),
    v.kapananEtiketler.length ? el('section', { class: 'grup' }, el('h2', {}, __('Son kapanan etiketler')), etiketListesi(v.kapananEtiketler)) : null,
    el('section', { class: 'grup' }, el('div', { class: 'baslik-satir' }, el('h2', {}, __('Duruşlar')), el('a', { class: 'dugme kucuk', href: `#/durus/${e.kod}` }, __('Duruş kaydet'))),
      v.duruslar.length ? el('ul', { class: 'liste sade' }, ...v.duruslar.map(durusSatiri)) : el('p', { class: 'soluk' }, __('Elle kaydedilmiş duruş yok. Arıza dışındaki kayıpları (ayar, küçük duruş, hız) da buradan kaydedebilirsin.'))),
    el('section', { class: 'grup' }, el('h2', {}, __('Arıza Defteri: son 30 gün')),
      v.sonArizalar == null ? el('p', { class: 'soluk' }, __('Arıza Defteri\'ne şu an ulaşılamıyor ya da bağlantı tanımlı değil.'))
        : v.sonArizalar.length ? el('ul', { class: 'liste sade' }, ...v.sonArizalar.map((a) => el('li', {},
          `${gunSaat(a.baslangic)} · ${a.tur.ad} · `, a.durum === 'acik' ? rozet('turuncu', __('açık')) : `${__('{0} dk', [a.sure_dk])}${a.cozen ? `, ${a.cozen.ad}` : ''}`)))
          : el('p', { class: 'soluk' }, __('Son 30 günde arıza yok.'))),
  );
}

/** Nabız Analiz'in gerekçesi: servis Türkçe yazar ("2,8 katı"); İngilizcede cümle çevrilir, ondalık virgül nokta olur. */
const gerekceMetni = (m) => (window.DIL === 'en' ? window.__d(m).replace(/(\d),(\d)/g, '$1.$2') : m);

/** Vardiya adı; 0: vardiya saatlerinin dışında. */
const vardiyaAd = (no) => (no ? __('{0}. vardiya', [no]) : __('vardiya dışı'));
/** "3. vardiya (00-08)": saatler Arıza Defteri'nin takviminden (kurumda 07-15-23 olabilir). */
const saatMetni = (s) => { const dk = ((Math.round(s * 60) % 1440) + 1440) % 1440, d = dk % 60; return String(Math.floor(dk / 60) || (s >= 24 ? 24 : 0)).padStart(2, '0') + (d ? `:${String(d).padStart(2, '0')}` : ''); };
const vardiyaSaatli = (v) => __('{0}. vardiya ({1}-{2})', [v.no, saatMetni(v.basSaat), saatMetni(v.bitSaat)]);

/** Etiket aşamaları (17 Aralık 2026 kör testi): renk ve rozet; sunucudaki kurallar.js ASAMALAR ile aynı sıra. */
const ASAMA_AD = { acik: __('Açık'), atandi: __('Atandı'), mudahale: __('Müdahalede'), beklemede: __('Beklemede'), onay: __('Onay bekliyor'), kapali: __('Kapalı') };
const ASAMA_RENK = { acik: 'turuncu', atandi: 'turuncu', mudahale: 'mavi', beklemede: 'sari', onay: 'mavi', kapali: 'yesil' };
const NEDEN_AD = { parca: __('Parça'), dis_servis: __('Dış servis'), ekipman_bos: __('Ekipmanın boşalması'), onay: __('Yetkili onayı'), diger: __('Diğer') };
const asamaRozeti = (t) => rozet(ASAMA_RENK[t.asama] || 'gri', ASAMA_AD[t.asama] || t.asama);

function etiketListesi(liste) {
  return el('ul', { class: 'liste' }, ...liste.map((t) => el('li', {},
    el('a', { class: 'satir', href: `#/etiket/${t.id}` },
      el('span', { class: 'satir-ana' }, rozet(t.renk, t.renk === 'kirmizi' ? __('Kırmızı') : __('Beyaz')), ' ', el('strong', {}, t.ekipman), ' ', t.aciklama),
      el('span', { class: 'satir-yan soluk' },
        t.durum === 'acik' ? `${gunSaat(t.olusturma)} · ${t.sorumluAd ? __('Sorumlu: {0}', [t.sorumluAd]) : t.renk === 'kirmizi' ? __('Sorumlu yok') : t.kisiAd}` : __('Kapandı {0} · {1}', [gunSaat(t.kapanis), t.kapatanAd]),
        ' ', t.asama && !['acik', 'kapali'].includes(t.asama) ? [asamaRozeti(t), ' '] : null, hedefRozeti(t), ' ', ertelemeRozeti(t), t.ret ? [' ', rozet('kirmizi', __('{0} kez reddedildi', [t.ret]))] : null, t.emniyet ? [' ', rozet(t.durum === 'acik' ? 'kirmizi koyu' : 'gri', __('Emniyet'))] : null,
        // Kapanan etiket ekipmanı durdurmaz: "Duruyor" yalnız açık etikette
        t.durus && t.durum === 'acik' ? [' ', rozet('kirmizi koyu', __('Duruyor'))] : null)))));
}

function durusSatiri(d) {
  const li = el('li', { class: 'durus' },
    el('div', {}, el('strong', {}, d.turAd), ' ', rozet(d.bitis ? 'gri' : 'turuncu', d.bitis ? saatDk(d.sureDk) : __('Devam ediyor'))),
    el('p', { class: 'soluk' }, `${gunSaat(d.baslangic)} · ${KAYIP_AD[d.kayip] || d.kayip} · ${d.kisiAd}${d.bitirenAd && d.bitiren !== d.kisi ? ` → ${__('bitiren {0}', [d.bitirenAd])}` : ''}${d.aciklama ? ` · ${d.aciklama}` : ''}`));
  // Arıza duruşunu teknisyen ya da mühendislik yöneticisi bitirir; ayar, küçük duruş gibileri ekipmanı yeniden çalıştıran operatör de (kurallar.js)
  const k = kisi();
  const bitirebilir = !k || d.kayip !== 'ariza' || ['teknisyen', 'sef'].includes(k.rol);
  if (!d.bitis && !bitirebilir) li.append(el('p', { class: 'soluk' }, __('Arıza duruşunu teknisyen ya da mühendislik yöneticisi bitirir.')));
  if (!d.bitis && bitirebilir) {
    const not = taslak.bagla(`bitir:${d.id}`, el('input', { type: 'text', maxlength: 300, placeholder: __('Ne yapıldı?'), required: true, 'aria-label': __('Yapılan işlem') }));
    li.append(el('form', { class: 'satir-form', onsubmit: async (ev) => {
      ev.preventDefault();
      const k = kisiZorunlu();
      if (!k) return;
      try {
        await api(`/v1/durus/${d.id}/bitir`, { method: 'POST', govde: { kisi: k.kod, not: not.value } });
        taslak.sil(`bitir:${d.id}`);
        bildir(__('Duruş bitirildi.'));
        yonlendir();
      } catch (err) { bildir(err.message, 'hata'); }
    } }, not, el('button', { type: 'submit', class: 'dugme kucuk' }, __('Bitir'))));
  }
  return li;
}

/** planli: aynı form planlı bakım için (tür sorulmaz, bitmiş iş girilir). */
function durusSayfasi(kod, planli = false) {
  const e = ekipmanBul(kod);
  if (!e) throw new Error(__('Ekipman bulunamadı.'));
  const turler = aktifTurler(e.tip);
  const sec = el('select', { id: 'tur', required: true }, el('option', { value: '' }, __('Tür seç')),
    ...Object.entries(KAYIP_AD).map(([k, ad]) => {
      const l = turler.filter((t) => t.kayip === k);
      return l.length ? el('optgroup', { label: ad }, ...l.map((t) => el('option', { value: t.kod }, t.ad))) : null;
    }));
  const sure = el('input', { type: 'number', id: 'sure', min: 1, max: 600, step: 1, inputmode: 'numeric', placeholder: __('ör. 25') });
  const devam = el('input', { type: 'checkbox', id: 'devam' });
  const aciklama = el('input', { type: 'text', id: 'aciklama', maxlength: 300, placeholder: __('Kısa not (isteğe bağlı)') });
  const basla = el('input', { type: 'datetime-local', id: 'baslangic', max: yerelAn(), min: yerelAn(-7 * 86400e3) });
  const baslaAlani = el('div', { class: 'alan' }, el('label', { for: 'baslangic' }, __('Ne zaman başladı? (isteğe bağlı)')), basla,
    el('small', { class: 'soluk' }, planli ? __('Boş bırakırsan bakım az önce bitti sayılır. En çok 7 gün geriye girilir.') : __('Boş bırakırsan: bitmiş duruş az önce bitti, süren duruş şimdi başladı sayılır.')));
  const sureAlani = el('div', { class: 'alan' }, el('label', { for: 'sure' }, __('Kaç dakika sürdü?')), sure);
  const devamGuncelle = () => { sureAlani.classList.toggle('gizli', devam.checked); sure.required = !devam.checked; };
  devam.addEventListener('change', devamGuncelle);
  const ad = `${planli ? 'bakim' : 'durus'}:${kod}`;
  const t = taslak.oku(ad);
  if (t) { sec.value = t.tur; sure.value = t.sure; devam.checked = t.devam; aciklama.value = t.aciklama; basla.value = t.baslangic; }
  devamGuncelle();
  const sakla = () => taslak.yaz(ad, { tur: sec.value, sure: sure.value, devam: devam.checked, aciklama: aciklama.value, baslangic: basla.value });
  const gonder = el('button', { type: 'submit', class: 'dugme birincil genis' }, __('Kaydet'));
  sayfa(geri(`#/e/${kod}`, e.kod), el('h1', {}, planli ? __('{0} planlı bakım', [e.kod]) : __('{0} duruş kaydı', [e.kod])),
    el('p', { class: 'ipucu' }, planli ? (S.demo || !S.baglantilar.arizaYazma ? __('Deneme alanında kaydedilir ama Arıza Defteri\'nin bakım takvimini değiştirmez.')
      : __('Bakım bitince gir. Arıza Defteri\'ne gider; son bakım, sayaç ve sıradaki bakım tarihi buna göre yenilenir.')) : S.demo || !S.baglantilar.arizaYazma
      ? __('Bitmiş duruş Kayıp sayfasında hemen görünür: duruş süresi, kullanılabilirlik, 6 büyük kayıp ve Pareto. Hız ve kalite kaydı yalnız Pareto\'ya girer; bu iki oran üretim verisinden hesaplanır.')
      : __('Kayıt Arıza Defteri\'ne gider; kapanınca 6 büyük kayıp ve Pareto\'da görünür. OEE oranları Arıza Defteri\'nin vardiya üretim verisinden hesaplanır.')),
    el('form', { class: 'form', oninput: sakla, onchange: sakla, onsubmit: async (ev) => {
      ev.preventDefault();
      const k = kisiZorunlu();
      if (!k) return;
      gonder.disabled = true;
      try {
        await api('/v1/durus', { method: 'POST', govde: { ekipman: kod, ...(planli ? { planli: true } : { tur: sec.value }), kisi: k.kod, devam: devam.checked, sureDk: devam.checked ? null : Number(sure.value), baslangic: basla.value || null, aciklama: aciklama.value || null } });
        taslak.sil(ad);
        bildir(planli ? __('Planlı bakım kaydedildi; takvim bir iki dakikada yenilenir.') : __('Duruş kaydedildi.'));
        location.hash = `#/e/${kod}`;
      } catch (err) { bildir(err.message, 'hata'); gonder.disabled = false; }
    } },
    planli ? null : el('div', { class: 'alan' }, el('label', { for: 'tur' }, __('Duruş türü')), sec),
    planli ? null : el('label', { class: 'onay notr' }, devam, el('span', {}, __('Duruş hâlâ devam ediyor (bitince karttan bitir)'))),
    sureAlani, baslaAlani,
    el('div', { class: 'alan' }, el('label', { for: 'aciklama' }, __('Açıklama')), aciklama),
    gonder));
}

/** Günlük OEE çizgisi (SVG). Değerler 0-1; dünya sınıfı %85 çizgisi kesik. */
function oeeCizgisi(gunler, ad = null) {
  // Çizim genişliği ekranınkiyle aynı: sabit 640 birim telefonda küçülüyor, 11 px'lik eksen yazısı 6 px'e iniyordu
  const G = Math.max(280, Math.min(720, icerik.clientWidth - 46)), Y = 160, sol = 40, alt = 22, ust = 10;
  const x = (i) => sol + (i * (G - sol - 8)) / Math.max(1, gunler.length - 1);
  const y = (v) => ust + (1 - v) * (Y - ust - alt);
  const nokta = gunler.map((g, i) => `${x(i)},${y(g.oee ?? 0)}`).join(' ');
  return el('figure', { class: 'grafik' },
    svg('svg', { viewBox: `0 0 ${G} ${Y}`, role: 'img', 'aria-label': ad || __('Günlük depo OEE') },
      ...[0.5, 0.75, 1].map((v) => [svg('line', { x1: sol, x2: G - 8, y1: y(v), y2: y(v), class: 'izgara' }), svg('text', { x: 2, y: y(v) + 4, class: 'eksen' }, yuzdeIsareti(v * 100))]),
      svg('line', { x1: sol, x2: G - 8, y1: y(0.85), y2: y(0.85), class: 'hedef' }),
      svg('polyline', { points: nokta, class: 'cizgi' }),
      ...gunler.map((g, i) => svg('circle', { cx: x(i), cy: y(g.oee ?? 0), r: 2.5, class: 'nokta' }, svg('title', {}, `${g.gun}: ${yuzde1(g.oee)}`))),
      svg('text', { x: sol, y: Y - 4, class: 'eksen' }, gunler[0] ? gunYaz(gunler[0].gun) : ''),
      svg('text', { x: G - 8, y: Y - 4, class: 'eksen', 'text-anchor': 'end' }, gunler.length ? gunYaz(gunler.at(-1).gun) : '')),
    el('figcaption', { class: 'soluk' }, __('{0}. Kesik çizgi: dünya sınıfı %85 (yol gösterici).', [ad || __('Günlük depo OEE')])));
}

/**
 * "Nasıl hesaplandı?" (17 Aralık 2026 kör testi): oranlar formülle birlikte, ekrandaki sayılarla açılır. Bütün girdiler
 * oeeTopla'nın kayıp dakikalarından gelir: ideal süre = değerli iş + kalite kaybı, çalışma = planlı − duruş.
 */
function oeeHesabi(o, h = null) {
  const k = o.kayipDk, idealDk = k.deger + k.kalite, calisma = o.planliDk - o.durusDk;
  const satir = (ad, formul, deger) => el('li', {}, el('strong', {}, ad), ' = ', formul, ' = ', el('strong', {}, deger));
  return el('details', { class: 'yontem' }, el('summary', {}, __('Bu sayılar nasıl hesaplandı?')),
    el('ul', { class: 'liste sade hesap' },
      el('li', {}, __('Planlı süre {0} (vardiya süresi, planlı bakım düşülmüş); duruş {1}; çalışılan süre {2}.', [saatDk(o.planliDk), saatDk(o.durusDk), saatDk(calisma)])),
      h?.idealHiz ? el('li', {}, __('İdeal hız saatte {0} {1}, yani bir iş {2} sn. Yapılan {3} işin ideal süresi {4}; {5} tanesi hatalı.', [sayi(h.idealHiz), __d(h.birim), sayi(h.cevrimSn, 1), sayi(o.uretilen), saatDk(idealDk), sayi(o.hatali)]))
        : el('li', {}, __('Yapılan işin ideal hızdaki süresi {0}; hatalı iş {1} adet.', [saatDk(idealDk), sayi(o.hatali)])),
      satir(__('Kullanılabilirlik'), __('çalışılan ÷ planlı = {0} ÷ {1}', [saatDk(calisma), saatDk(o.planliDk)]), yuzde1(o.kullanilabilirlik)),
      satir(__('Performans'), __('ideal süre ÷ çalışılan = {0} ÷ {1}', [saatDk(idealDk), saatDk(calisma)]), yuzde1(o.performans)),
      satir(__('Kalite'), __('hatasız işin ideal süresi ÷ ideal süre = {0} ÷ {1}', [saatDk(k.deger), saatDk(idealDk)]), yuzde1(o.kalite)),
      satir('OEE', __('kullanılabilirlik × performans × kalite = değerli iş ÷ planlı = {0} ÷ {1}', [saatDk(k.deger), saatDk(o.planliDk)]), yuzde1(o.oee))),
    el('p', { class: 'soluk kucuk-yazi' }, __('Oranların ortalaması alınmaz: vardiyaların süreleri ve adetleri toplanır, oran sonra hesaplanır.')));
}

/** Türkiye günü (YYYY-AA-GG), n gün önce. */
const trGunu = (n = 0) => OrtakZaman.gunEkle(OrtakSaat.kurulumGunu(), -n);

/**
 * Ekipman OEE ayrıntısı (17 Aralık 2026 kör testi): tarih aralığı ve vardiya seçilir; o dönemin oranları, nasıl
 * hesaplandığı, günlük seyir, vardiya kıyası, arıza/duruş kayıtları ve kontrol sonuçları.
 */
async function oeeEkipmanSayfasi(kod, q) {
  const p = new URLSearchParams();
  for (const k of ['bas', 'bit', 'vardiya']) if (q.get(k)) p.set(k, q.get(k));
  const v = await api(`/v1/oee/${encodeURIComponent(kod)}?${p}`);
  const o = v.ozet;
  const bugun = trGunu();
  const adres = (bas, bit, vardiya) => `#/oee/${encodeURIComponent(kod)}?bas=${bas}&bit=${bit}${vardiya ? `&vardiya=${vardiya}` : ''}`;
  const basG = el('input', { type: 'date', value: v.bas, max: bugun, 'aria-label': __('Başlangıç') });
  const bitG = el('input', { type: 'date', value: v.bit, max: bugun, 'aria-label': __('Bitiş') });
  const kpi = (ad, x, not) => el('div', { class: 'kpi' }, el('span', {}, ad), el('strong', {}, yuzde1(x)), el('small', {}, not), x != null ? cubuk(x) : null);
  const durusTur = v.turler.filter((t) => !['hiz', 'kalite', 'planli'].includes(t.kayip));
  const tarih = (g) => gunYaz(g, true);
  sayfa(
    geri('#/kayip', __('Kayıp ve OEE')),
    el('div', { class: 'baslik-satir' }, el('h1', {}, `${v.ekipman.kod} · ${__d(v.ekipman.ad)}`), el('a', { class: 'dugme kucuk', href: `#/e/${v.ekipman.kod}` }, __('Ekipman kartı'))),
    el('form', { class: 'donem-sec', onsubmit: (ev) => { ev.preventDefault(); location.hash = adres(basG.value || v.bas, bitG.value || v.bit, v.vardiya); } },
      el('span', { class: 'filtreler' }, ...[[7, __('Son 7 gün')], [30, __('Son 30 gün')], [90, __('Son 90 gün')]].map(([n, ad]) => {
        const sec = v.bit === bugun && v.bas === trGunu(n - 1);
        return el('a', { class: 'filtre' + (sec ? ' secili' : ''), 'aria-current': sec ? 'true' : null, href: adres(trGunu(n - 1), bugun, v.vardiya) }, ad);
      })),
      el('div', { class: 'satir-alanlar' }, el('label', {}, __('Başlangıç'), ' ', basG), el('label', {}, __('Bitiş'), ' ', bitG), el('button', { type: 'submit', class: 'dugme kucuk' }, __('Göster'))),
      el('span', { class: 'filtreler' }, ...[['', __('Bütün vardiyalar')], ...[...S.vardiyalar].sort((x, y) => x.basSaat - y.basSaat).map((x) => [String(x.no), vardiyaSaatli(x)])].map(([no, ad]) => {
        const sec = String(v.vardiya ?? '') === no;
        return el('a', { class: 'filtre' + (sec ? ' secili' : ''), 'aria-current': sec ? 'true' : null, href: adres(v.bas, v.bit, no) }, ad);
      }))),
    el('p', { class: 'sonuc' }, o.planliDk
      ? __('{0} – {1}{2}: {3} vardiyada OEE {4}. Planlı sürenin {5} duruşa, {6} hıza, {7} kaliteye gitti.', [tarih(v.bas), tarih(v.bit), v.vardiya ? ` · ${__('{0}. vardiya', [v.vardiya])}` : '', v.hesap.vardiyaSayisi, yuzde1(o.oee), yuzde1(o.kayipDk.durus / o.planliDk), yuzde1(o.kayipDk.hiz / o.planliDk), yuzde1(o.kayipDk.kalite / o.planliDk)])
      : __('Bu dönemde vardiya üretimi (iş adedi) yok; OEE hesaplanamaz.')),
    o.uyari ? el('p', { class: 'uyari-kutu', role: 'alert' }, __('Performans %100\'ü geçiyor: ideal hız düşük tanımlanmış ya da iş adedi yanlış sayılmış.')) : null,
    el('div', { class: 'kpiler dort' },
      kpi('OEE', o.oee, __('dünya sınıfı %85')),
      kpi(__('Kullanılabilirlik'), o.kullanilabilirlik, __('{0} duruş', [saatDk(o.durusDk)])),
      kpi(__('Performans'), o.performans, __('ideal hıza göre')),
      kpi(__('Kalite'), o.kalite, __('{0} hatalı iş', [sayi(o.hatali)]))),
    o.planliDk ? oeeHesabi(o, v.hesap) : null,
    v.gunluk.length > 1 ? el('section', { class: 'grup' }, el('h2', {}, __('Günlük OEE')), oeeCizgisi(v.gunluk, __('{0} günlük OEE', [v.ekipman.kod]))) : null,
    v.vardiyalar.length > 1 ? el('section', { class: 'grup' }, el('h2', {}, __('Vardiyalara göre')),
      el('div', { class: 'tablo-kap' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, __('Vardiya')), el('th', { class: 'sag' }, 'OEE'), el('th', { class: 'sag' }, __('Kullanılabilirlik')), el('th', { class: 'sag' }, __('Performans')), el('th', { class: 'sag' }, __('Kalite')), el('th', { class: 'sag' }, __('Duruş')))),
        el('tbody', {}, ...v.vardiyalar.map((x) => el('tr', {}, el('td', {}, el('a', { href: adres(v.bas, v.bit, x.no), 'aria-current': x.no === v.vardiya ? 'true' : null }, __('{0}. vardiya', [x.no]))),
          el('td', { class: 'sag' }, yuzde1(x.oee)), el('td', { class: 'sag' }, yuzde1(x.kullanilabilirlik)), el('td', { class: 'sag' }, yuzde1(x.performans)), el('td', { class: 'sag' }, yuzde1(x.kalite)), el('td', { class: 'sag' }, saatDk(x.durusDk)))))))) : null,
    el('section', { class: 'grup' }, el('h2', {}, __('Bu dönemin arıza ve duruşları')),
      durusTur.length ? el('ul', { class: 'liste sade' }, ...durusTur.map((t) => el('li', {}, el('a', { href: `#/a3/${t.kod}` }, el('strong', {}, t.kod), ' ', __d(t.ad)), ' · ', t.adet ? __('{0} kez · {1}', [t.adet, saatDk(t.sureDk)]) : saatDk(t.sureDk),
          t.oncedenDk ? el('span', { class: 'soluk' }, ` · ${__('{0} önceden başlayan kayıttan', [saatDk(t.oncedenDk)])}`) : null)))
        : el('p', { class: 'soluk' }, __('Bu dönemde arıza ya da duruş kaydı yok.')),
      v.kayitlar.length ? el('details', {}, el('summary', {}, __('Kayıtlar ({0})', [v.kayitSayisi])),
        el('ul', { class: 'liste sade' }, ...v.kayitlar.map((x) => el('li', {}, `${String(x.baslangic).slice(0, 16).replace('T', ' ')} · `, vardiyaAd(x.vardiya), ' · ', el('strong', {}, x.tur.kod), ' ', __d(x.tur.ad), ` · ${saatDk(x.sure_dk)}`, x.yerel ? el('span', { class: 'soluk' }, ` · ${__('burada kaydedildi')}`) : null))),
        v.kayitSayisi > v.kayitlar.length || v.kayitKesildi ? el('p', { class: 'soluk kucuk-yazi' }, __('Son 50 kayıt gösteriliyor.')) : null) : null),
    el('section', { class: 'grup' }, el('h2', {}, __('Vardiya kontrolleri')),
      el('p', {}, v.kontrol.toplam ? __('Bu dönemde {0} kontrol yapıldı; {1} tanesinde sorun işaretlendi.', [v.kontrol.toplam, v.kontrol.sorunlu]) : __('Bu dönemde kontrol kaydı yok.'))),
  );
}

/** Kayıp sayfasının tek cümlelik sonucu: yönetici "bu ne diyor?" diye sorar. */
function kayipCumlesi(d, enBuyukTur, gun) {
  const t = d.planliDk || 1;
  const kayip = [[__('hız'), d.kayipDk.hiz, __('ekipman çalışıyor ama ideal hızın altında')], [__('duruş'), d.kayipDk.durus, __('ekipman duruyor')], [__('kalite'), d.kayipDk.kalite, __('hatalı iş')]]
    .sort((a, b) => b[1] - a[1])[0];
  return __('Son {0} günde değerli işe giden süre: planlı sürenin {1}. En büyük kayıp {2} ({3}): {4}.{5}', [gun, yuzde(d.kayipDk.deger / t), kayip[0], yuzde(kayip[1] / t), kayip[2], enBuyukTur ? (' ' + __('Duruşta ilk sıradaki tür {0} ({1}); A3 için aşağıdaki listeden aç.', [enBuyukTur.kod, window.__d(enBuyukTur.ad).toLocaleLowerCase(window.DIL === 'en' ? 'en' : 'tr')])) : '']);
}

/** İş adedi girilmemiş kurum (NB-05): OEE hesaplanamaz; ölçülen kullanılabilirlik ve duruşlar gösterilir, yorum uydurulmaz. */
function kayipUretimsiz(v, gun) {
  const k = v.kullanilabilirlik;
  const duranlar = v.kayiplar.filter((x) => !['hiz', 'kalite'].includes(x.kod)), enBuyuk = Math.max(...duranlar.map((x) => x.sureDk), 1);
  const satirlar = [...v.ekipmanlar].sort((a, b) => (a.kullanilabilirlik ?? 2) - (b.kullanilabilirlik ?? 2));
  sayfa(
    el('div', { class: 'baslik-satir' }, el('h1', {}, __('Kayıp ve kullanılabilirlik')),
      el('span', { class: 'filtreler' }, ...['7', '30', '90'].map((g) => el('a', { class: 'filtre' + (g === gun ? ' secili' : ''), 'aria-current': g === gun ? 'true' : null, href: `#/kayip?gun=${g}` }, __('{0} gün', [g]))))),
    el('p', { class: 'sonuc' }, k ? __('Son {0} günde kullanılabilirlik {1}: planlı {2} sürenin {3} kadarı duruşa gitti.', [gun, yuzde1(k.oran), saatDk(k.planliDk), saatDk(k.durusDk)]) : __('Bu dönemde planlı çalışma süresi yok.')),
    el('p', { class: 'ipucu' }, __('OEE için vardiya başına iş adedi gerekir; bu dönemde girilmemiş. Arıza Defteri → Tanımlar → "Geçmiş ve üretim" sekmesinden WMS çıktısını alınca performans, kalite ve OEE burada görünür.')),
    el('section', { class: 'grup' }, el('h2', {}, __('Duruş kayıpları')),
      duranlar.some((x) => x.adet) ? el('ul', { class: 'liste sade cubuklu' }, ...duranlar.map((x) => el('li', {}, el('span', {}, x.ad), cubuk(x.sureDk / enBuyuk), el('span', { class: 'sag' }, __('{0} · {1} kayıt', [saatDk(x.sureDk), x.adet]))))) : el('p', { class: 'soluk' }, __('Bu dönemde arıza ya da duruş kaydı yok.'))),
    v.pareto.length ? el('section', { class: 'grup' }, el('h2', {}, __('Pareto: en çok süre kaybettiren türler')),
      el('ol', { class: 'liste pareto' }, ...v.pareto.map((p) => el('li', {}, el('a', { class: 'satir', href: `#/a3/${p.kod}` }, el('span', { class: 'satir-ana' }, el('strong', {}, p.kod), ' ', p.ad), cubuk(p.durusDk / (v.pareto[0].durusDk || 1)),
        el('span', { class: 'satir-yan soluk' }, __('{0} · {1} kez · kümülatif {2}', [saatDk(p.durusDk), p.adet, yuzde(p.kumulatif)])))))), paretoDigeri(v)) : null,
    el('section', { class: 'grup' }, el('h2', {}, __('Ekipman (en düşük kullanılabilirlikten)')),
      el('div', { class: 'tablo-kap' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, __('Ekipman')), el('th', { class: 'sag' }, __('Kullanılabilirlik')), el('th', { class: 'sag' }, __('Arıza')), el('th', { class: 'sag' }, __('Duruş')))),
        el('tbody', {}, ...satirlar.map((x) => el('tr', {}, el('td', {}, el('a', { href: `#/e/${x.kod}` }, x.kod)), el('td', { class: 'sag' }, x.kullanilabilirlik == null ? '–' : yuzde1(x.kullanilabilirlik)), el('td', { class: 'sag' }, String(x.arizaSayisi)), el('td', { class: 'sag' }, saatDk(x.durusDk)))))))),
  );
}

/** Pareto'nun kesilen kısmı: liste ilk 10 türü gösterir, kalanı tek satırda söylenir. */
const paretoDigeri = ({ paretoDiger: x }) => (x ? el('p', { class: 'soluk kucuk-yazi pareto-diger' }, __('Diğer {0} tür: {1} · {2} kez', [x.tur, saatDk(x.durusDk), x.adet])) : null);

async function kayipSayfasi(q) {
  const gun = q.get('gun') || '30';
  const v = await api(`/v1/kayip?gun=${encodeURIComponent(gun)}`);
  if (!v.uretimVar) return kayipUretimsiz(v, gun);
  const d = v.oee.depo;
  const toplamDk = d.planliDk || 1;
  const parca = (ad, dk, sinif) => {
    const s = el('span', { class: `selale-parca ${sinif}`, title: `${ad}: ${saatDk(dk)}` });
    s.style.width = `${(dk / toplamDk) * 100}%`;
    return s;
  };
  const kpi = (ad, deger, not, hedef) => el('div', { class: 'kpi' }, el('span', {}, ad), el('strong', {}, deger), el('small', {}, not), hedef != null ? cubuk(hedef) : null);
  const orandan = v.kayiplar.filter((k) => ['hiz', 'kalite'].includes(k.kod));
  const duranlar = v.kayiplar.filter((k) => !['hiz', 'kalite'].includes(k.kod));
  const enBuyuk = Math.max(...duranlar.map((k) => k.sureDk), 1);
  const kayipSatiri = (k, olcek) => el('li', {}, el('span', {}, k.ad), cubuk(k.sureDk / olcek), el('span', { class: 'sag' }, __('{0} · {1} kayıt', [saatDk(k.sureDk), k.adet])));
  const paretoEnBuyuk = v.pareto[0]?.durusDk || 1;
  sayfa(
    el('div', { class: 'baslik-satir' }, el('h1', {}, __('Kayıp ve OEE')),
      el('span', { class: 'filtreler' }, ...['7', '30', '90'].map((g) => el('a', { class: 'filtre' + (g === gun ? ' secili' : ''), 'aria-current': g === gun ? 'true' : null, href: `#/kayip?gun=${g}` }, __('{0} gün', [g]))),
        el('a', { class: 'dugme kucuk', href: csvAdresi(`/v1/disa/oee.csv?gun=${encodeURIComponent(gun)}`), download: '' }, __('Excel\'e aktar (CSV)')))),
    el('p', { class: 'sonuc' }, kayipCumlesi(d, v.pareto.find((p) => !['hiz', 'kalite'].includes(p.kayip)), gun)),
    ...[d, ...v.oee.ekipman].filter((x) => x.uyari === 'performans_100_ustu').slice(0, 1).map(() => el('p', { class: 'uyari-kutu', role: 'alert' },
      __('Performans %100\'ü geçiyor ({0}): ideal hız düşük tanımlanmış ya da iş adedi yanlış sayılmış. Önce tipin ideal hızını kontrol edin; bu düzelmeden OEE yanıltıcıdır.', [v.oee.ekipman.filter((x) => x.uyari).map((x) => x.kod).join(', ') || 'depo']))),
    el('div', { class: 'kpiler dort' },
      kpi(__('Depo OEE'), yuzde1(d.oee), __('dünya sınıfı %{0}', [Math.round(v.dunyaSinifi.oee * 100)]), d.oee),
      kpi(__('Kullanılabilirlik'), yuzde1(d.kullanilabilirlik), __('{0} duruş', [saatDk(d.durusDk)]), d.kullanilabilirlik),
      kpi(__('Performans'), yuzde1(d.performans), __('ideal hıza göre'), d.performans),
      kpi(__('Kalite'), yuzde1(d.kalite), __('{0} hatalı iş', [sayi(d.hatali)]), d.kalite)),
    el('p', { class: 'soluk kucuk-yazi' }, S.demo || !S.baglantilar.arizaYazma
      ? __('Duruş, bitmiş duruş kayıtlarından hesaplanır (Arıza Defteri ve burada kaydettiklerin). Süren duruş ile etiketteki "Ekipman çalışamıyor" süresi sayılmaz.')
      : __('Duruş, Arıza Defteri\'nin bitmiş vardiya verisinden gelir. Süren duruş ve açık etiketin süresi burada sayılmaz.')),
    el('section', { class: 'grup' }, el('h2', {}, __('Planlı süre nereye gitti?')),
      el('div', { class: 'selale' }, parca(__('Değerli iş'), d.kayipDk.deger, 'deger'), parca(__('Duruş'), d.kayipDk.durus, 'durus'), parca(__('Hız'), d.kayipDk.hiz, 'hiz'), parca(__('Kalite'), d.kayipDk.kalite, 'kalite')),
      el('ul', { class: 'lejant' },
        el('li', {}, el('i', { class: 'deger' }), __('Değerli iş {0}', [yuzde1(d.kayipDk.deger / toplamDk)])),
        el('li', {}, el('i', { class: 'durus' }), __('Duruş {0}', [yuzde1(d.kayipDk.durus / toplamDk)])),
        el('li', {}, el('i', { class: 'hiz' }), __('Hız {0}', [yuzde1(d.kayipDk.hiz / toplamDk)])),
        el('li', {}, el('i', { class: 'kalite' }), __('Kalite {0}', [yuzde1(d.kayipDk.kalite / toplamDk)])))),
    v.oee.gun.length > 1 ? el('section', { class: 'grup' }, el('h2', {}, __('Günlük OEE')), oeeCizgisi(v.oee.gun)) : null,
    oeeHesabi(d),
    el('section', { class: 'grup' }, el('h2', {}, __('6 büyük kayıp')),
      el('p', { class: 'ipucu' }, __('Duruş kayıpları (kullanılabilirliği düşürür), toplam {0}:', [saatDk(duranlar.reduce((t, k) => t + k.sureDk, 0))])),
      el('ul', { class: 'liste sade cubuklu' }, ...duranlar.map((k) => kayipSatiri(k, enBuyuk))),
      v.oeeDisiDurusDk > 0 ? el('p', { class: 'soluk kucuk-yazi' }, __('Bunun {0} kadarı OEE\'ye girmedi: planlı kullanım süresinin dışında kaldı ya da vardiyası henüz bitmedi.', [saatDk(v.oeeDisiDurusDk)])) : null,
      el('p', { class: 'ipucu ara' }, __('Hız ve kalite kaybı (duruş değil; performans ve kalite oranından hesaplanır):')),
      el('ul', { class: 'liste sade cubuklu' }, ...orandan.map((k) => kayipSatiri(k, toplamDk)))),
    el('section', { class: 'grup' }, el('h2', {}, __('Pareto: en çok süre kaybettiren türler')),
      el('p', { class: 'ipucu' }, __('Kayıtlı süreye göre, hız ve kalite kayıtları dahil. Bir türe dokun: A3 problem çözme taslağı açılır.')),
      el('ol', { class: 'liste pareto' }, ...v.pareto.map((p) => el('li', {}, el('a', { class: 'satir', href: `#/a3/${p.kod}` },
        el('span', { class: 'satir-ana' }, el('strong', {}, p.kod), ' ', p.ad),
        cubuk(p.durusDk / paretoEnBuyuk),
        el('span', { class: 'satir-yan soluk' }, __('{0} · {1} kez · kümülatif {2}', [saatDk(p.durusDk), p.adet, yuzde(p.kumulatif)])))))), paretoDigeri(v)),
    el('section', { class: 'grup' }, el('h2', {}, __('Ekipman OEE (en düşükten)')),
      el('div', { class: 'tablo-kap' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, __('Ekipman')), el('th', { class: 'sag' }, 'OEE'), el('th', { class: 'sag' }, __('Kullanılabilirlik')), el('th', { class: 'sag' }, __('Performans')), el('th', { class: 'sag' }, __('Kalite')))),
        el('tbody', {}, ...v.oee.ekipman.map((x) => el('tr', {}, el('td', {}, el('a', { href: `#/oee/${x.kod}?bas=${trGunu(Number(gun) - 1)}&bit=${trGunu()}` }, x.kod)),
          el('td', { class: 'sag' }, x.oee != null && x.oee < 0.6 ? rozet('turuncu', yuzde1(x.oee)) : yuzde1(x.oee)),
          el('td', { class: 'sag' }, yuzde1(x.kullanilabilirlik)), el('td', { class: 'sag' }, x.uyari ? rozet('turuncu', yuzde1(x.performans)) : yuzde1(x.performans)), el('td', { class: 'sag' }, yuzde1(x.kalite))))))),
      el('p', { class: 'soluk kucuk-yazi' }, __('Bir ekipmana dokun: tarih aralığı ve vardiya seçerek ayrıntısını gör.'))),
  );
}

async function analizSayfasi() {
  // Bakım tablosu (Arıza Defteri) ve analiz (Nabız Analiz) ayrı servisler: biri düşerse diğeri yine gösterilir
  // Nabız Analiz tanımlı değilse istenmez (her açılışta 503 kaydı düşüyordu; ön test 18 Aralık 2026, hoyrat); neden yine yazılır
  const analizYok = Promise.reject(new Error(__('{0} bağlantısı bu kurulumda tanımlı değil.', ['Nabız Analiz'])));
  analizYok.catch(() => {});
  const [bs, rs] = await Promise.allSettled([api('/v1/bakim'), S.baglantilar?.analiz ? api('/v1/guvenilirlik') : analizYok]);
  const b = bs.status === 'fulfilled' ? bs.value : null;
  const r = rs.status === 'fulfilled' ? rs.value : null;
  if (!b && !r) throw new Error(rs.reason?.message || bs.reason?.message || __('Bakım verisi alınamadı.'));
  const tipAd = Object.fromEntries(Object.entries(S.tipler).map(([k, t]) => [k, t.ad]));
  // Ölçek bütün türleri kapsar: sabit 0,25–4, β 5,5 (3,8–7,4) olan türü 4'e kırpıp güven aralığını çizmiyordu
  const betalar = (r?.turler || []).filter((t) => t.beta != null);
  const betaAlt = Math.min(0.25, ...betalar.map((t) => t.beta_alt)), betaUst = Math.max(4, ...betalar.map((t) => t.beta_ust));
  const betaCubugu = (t) => {
    if (t.beta == null) return el('span', { class: 'soluk' }, '–');
    const x = (b) => 6 + (Math.log(b) - Math.log(betaAlt)) / (Math.log(betaUst) - Math.log(betaAlt)) * 188; // log ölçek, bütün kartlarda aynı
    return svg('svg', { viewBox: '0 0 200 22', class: 'beta', role: 'img', 'aria-label': __('β {0}, aralık {1}–{2}', [t.beta, t.beta_alt, t.beta_ust]) },
      svg('line', { x1: x(1), x2: x(1), y1: 2, y2: 20, class: 'bir' }),
      svg('line', { x1: x(t.beta_alt), x2: x(t.beta_ust), y1: 11, y2: 11, class: `aralik ${t.sinif}` }),
      svg('circle', { cx: x(t.beta), cy: 11, r: 4, class: `nokta ${t.sinif}` }));
  };
  const aralikMetni = (t) => (t.sinirda && t.onerilen_gun >= t.mevcut_gun ? __('uzatılabilir') : t.sinirda ? __('{0} gün veya daha sık', [Math.round(t.onerilen_gun)]) : __('{0} gün', [Math.round(t.onerilen_gun)]));
  const rt = r?.tipler || [];
  const kisalt = rt.filter((t) => t.onerilen_gun < t.mevcut_gun * 0.9);
  const uzat = rt.filter((t) => t.onerilen_gun > t.mevcut_gun * 1.1);
  const say = (s) => (r?.turler || []).filter((t) => t.sinif === s).length;
  // "forklift, konveyör hattı ve sorter": ad katalogdan çevrilir, bağlaç Intl.ListFormat'tan (İngilizcede "and")
  const liste = (l) => new Intl.ListFormat('tr', { type: 'conjunction' }).format(l.map((t) => window.__d(t.ad).toLocaleLowerCase(window.DIL === 'en' ? 'en' : 'tr')));
  const yeterli = (r?.turler || []).some((t) => t.sinif !== 'yetersiz');
  // Kayıt azken "sıklaştırmak gerekmiyor" ya da "0 tür aşınıyor" denmez: veri yok, sonuç da yok (24 Aralık 2026)
  const sonucMaddeleri = !rt.length || !yeterli ? [__('Bakım aralığı önermek için yeterli arıza kaydı yok; şirketin kendi aralığıyla devam et.')] : [
    r.yetersizTipler?.length ? __('{0} için yeterli arıza kaydı yok; öneri verilmedi.', [liste(r.yetersizTipler)]) : '',
    kisalt.length ? __('{0} için bakım sıklaştırılmalı ({1} gün).', [liste(kisalt), kisalt.map((t) => `${sayi(t.mevcut_gun)} → ${Math.round(t.onerilen_gun)}`).join(', ')]) : __('Hiçbir tipte bakımı sıklaştırmak gerekmiyor.'),
    uzat.length ? __('{0} için aralık uzatılabilir; bu yalnız arıza duruşu hesabıdır, emniyet muayenesi ve üretici talimatı ayrıca bakılmalı.', [liste(uzat)]).replace(/^./, (h) => h.toLocaleUpperCase('tr-TR')) : '',
    __('{0} arıza türü aşınıyor (planlı bakımla önlenir), {1} tür rastgele (bakım sıklığı etkilemez; kontrol listesi ve kök neden analizi azaltır){2}.', [say('asinma'), say('rastgele'), say('erken') ? __(', {0} türde bakımdan hemen sonra arıza artıyor (bakım işinin kalitesine bakılmalı)', [say('erken')]) : '']),
  ].filter(Boolean).map((m) => m.replace(/^./, (h) => h.toLocaleUpperCase('tr-TR')));
  const turKarti = (t) => el('li', { class: 'tur-satir' },
    el('div', { class: 'tur-ust' }, el('a', { href: `#/a3/${t.tur}` }, el('strong', {}, t.tur)), ' ', t.ad, ' ', rozet(SINIF[t.sinif][1], SINIF[t.sinif][0])),
    el('div', { class: 'tur-alt' }, betaCubugu(t), el('span', { class: 'soluk' }, __('β {0} · {1} · ort. {2} dk', [t.beta == null ? '–' : sayi(t.beta, 2), arizaSayisiMetni(t), sayi(t.ortSureDk)]))));
  // Bakım takvimi: dikkat isteyenler açık, zamanında olanlar açılır bölümde
  const dikkat = b ? b.satirlar.filter((x) => x.durum !== 'normal') : [];
  const normal = b ? b.satirlar.filter((x) => x.durum === 'normal') : [];
  const bakimSatiri = (x) => el('li', {}, el('a', { class: 'satir', href: `#/e/${x.kod}` },
    el('span', { class: 'satir-ana' }, el('strong', {}, x.kod), ' ', x.ad.replace(/\s*\(.*\)$/, '')),
    el('span', { class: 'satir-yan soluk' }, bakimCumlesi(x), ' ', rozet(BAKIM_DURUM[x.durum][0], BAKIM_DURUM[x.durum][1]),
      x.durum === 'oneriye_gore' ? (' ' + __('öneri {0} gün{1}', [x.onerilenGun, x.onerilenSaat ? (' ' + __('/ {0} sa', [sayi(x.onerilenSaat)])) : ''])) : '')));
  const bakimOzet = b ? [
    // Hiç bakım kaydı yokken "geciken yok" iyi haber sanılıyordu (NB-06): bilinmeyen, zamanında değildir
    b.sayilar.gecikti ? __('{0} ekipmanın planlı bakımı takvime göre gecikti.', [b.sayilar.gecikti])
      : !b.sayilar.kayitYok ? __('Takvime göre geciken bakım yok.')
        : b.sayilar.tarihli ? __('Bakım tarihi bilinen {0} ekipmanda geciken yok.', [b.sayilar.tarihli])
          : __('Bakımların gecikip gecikmediği bilinmiyor.'),
    b.sayilar.yaklasiyor ? __('{0} bakım 3 gün içinde.', [b.sayilar.yaklasiyor]) : '',
    b.sayilar.kayitYok ? __('{0} ekipmanın hiç planlı bakım kaydı yok: son bakımını ekipman kartından gir ya da geçmişi Arıza Defteri\'nin Tanımlar ekranından al.', [b.sayilar.kayitYok]) : '',
    b.sayilar.oneriyeGore ? __('{0} ekipman analizin önerdiği aralığı aştı (takvim henüz gelmedi).', [b.sayilar.oneriyeGore]) : '',
    b.sapma?.length ? __('{0} ekipman tipinden belirgin sık arıza yapıyor: {1}.', [b.sapma.length, b.sapma.map((x) => x.kod).join(', ')]) : '',
  ].filter(Boolean) : [__('Bakım takvimi alınamadı (Arıza Defteri).')];
  // Takvim (17 Aralık 2026 kör testi): önümüzdeki 6 haftanın bakımları gün gün; sonrakiler tipin aralığıyla tahmin
  const gunAdi = (g) => new Date(`${g}T12:00:00Z`).toLocaleDateString(window.DIL === 'en' ? 'en-GB' : 'tr-TR', { weekday: 'short', day: '2-digit', month: window.DIL === 'en' ? 'short' : '2-digit', timeZone: 'UTC' });
  const takvimBolumu = (t) => el('section', { class: 'grup' }, el('h2', {}, __('Bakım takvimi (önümüzdeki 6 hafta)')),
    t.gunler.length ? takvimListesi(t.gunler.filter((g) => g.kalanGun <= 14)) : null,
    t.gunler.some((g) => g.kalanGun > 14) ? el('details', {}, el('summary', {}, __('Sonraki 4 hafta ({0} gün)', [t.gunler.filter((g) => g.kalanGun > 14).length])), takvimListesi(t.gunler.filter((g) => g.kalanGun > 14))) : null,
    !t.gunler.length ? el('p', { class: 'soluk' }, b.sayilar.kayitYok && !b.sayilar.tarihli ? __('Takvim, ilk bakım girilince başlar.') : __('Bu dönemde planlı bakım yok.')) : null,
    el('p', { class: 'ipucu' }, __('Sıradaki bakım tarihi Arıza Defteri\'nden; sonrakiler tipin bakım aralığıyla hesaplandı ("aralığa göre"). Gecikmiş bakım kendi gününde kalır.')));
  function takvimListesi(gunler) {
    return el('ol', { class: 'liste takvim' }, ...gunler.map((g) => el('li', { class: g.kalanGun < 0 ? 'gecmis' : g.kalanGun === 0 ? 'bugun' : '' },
      el('div', { class: 'takvim-gun' }, el('strong', {}, gunAdi(g.gun)), el('small', { class: 'soluk' }, g.kalanGun < 0 ? __('{0} gün geçti', [-g.kalanGun]) : g.kalanGun === 0 ? __('bugün') : __('{0} gün sonra', [g.kalanGun]))),
      el('ul', { class: 'liste sade' }, ...g.bakimlar.map((x) => el('li', {}, el('a', { href: `#/e/${x.kod}` }, el('strong', {}, x.kod)), ' ', __d(x.ad).replace(/\s*\(.*\)$/, ''),
        x.gecikti ? [' ', rozet('kirmizi', __('Gecikti'))] : x.tahmini ? el('span', { class: 'soluk' }, ` · ${__('aralığa göre')}`) : null))))));
  }
  // Melez aralık: öneri tip düzeyinde; tipinden belirgin ayrışan ekipman ayrıca gösterilir
  const sapmaBolumu = (l, gun) => el('section', { class: 'grup' }, el('h2', {}, __('Tipinden sapan ekipman')),
    l.length ? el('ul', { class: 'liste' }, ...l.map((x) => el('li', { class: 'sapma' },
      el('div', {}, el('a', { href: `#/oee/${x.kod}` }, el('strong', {}, x.kod)), ' ', __d(x.ad), ' ', rozet('turuncu', __('{0} kat', [sayi(x.kat, 1)]))),
      el('p', {}, __('Son {0} günde {1} arıza; aynı tipteki diğerlerinin arıza hızıyla beklenen {2}.', [gun, x.ariza, sayi(x.beklenen, 1)])),
      x.enSikTur ? el('p', { class: 'soluk' }, __('En sık tür: '), el('a', { href: `#/a3/${x.enSikTur.kod}` }, `${x.enSikTur.kod} ${__d(x.enSikTur.ad)}`), ` (${x.enSikTur.adet})`) : null,
      el('p', { class: 'ipucu' }, __('Tipin bakım aralığı bu ekipmana yetmeyebilir: önce kök nedene (A3) bak; sürüyorsa bu ekipmana ayrı, daha kısa aralık tanımla.')))))
      : el('p', { class: 'soluk' }, __('Son {0} günde tipinden belirgin sık arıza yapan ekipman yok.', [gun])),
    el('details', { class: 'yontem' }, el('summary', {}, __('Nasıl belirleniyor?')),
      el('p', {}, __('Bakım aralığı tip düzeyinde önerilir: tek ekipmanın birkaç arızası aralık hesaplamaya yetmez. Ama bir ekipman aynı tipteki diğerlerinden belirgin sık arıza yapıyorsa burada çıkar. Kıyas planlı süreye göredir; üç koşul birden aranır: en az 3 arıza, beklenenin en az 1,5 katı ve bu kadar arızanın şansla görülme olasılığı %5\'ten az (Poisson).'))));
  const sayacSatiri = (t) => (t.sayac ? el('p', { class: 'soluk' },
    (__('Sayaç: takvimle bir döngü {0}-{1} çalışma saati (yoğun sezonda uzun). Sayaç önerisi {2} saat (≈ {3} gün).', [sayi(t.sayac.donem_saat_alt), sayi(t.sayac.donem_saat_ust), sayi(t.sayac.onerilen_saat), Math.round(t.sayac.onerilen_saat / t.sayac.gunluk_saat)]) + ' '),
    Math.abs(t.sayac.kazanc) < 0.02 ? __('Takvimden sayaca geçmenin kazancı %2\'den az: takvim yeterli.') : __('Sayaca geçmenin kazancı {0}.', [yuzde(t.sayac.kazanc)])) : null);
  sayfa(
    el('h1', {}, __('Bakım')),
    // Servislerden biri düştüyse kullanıcı eksik bölümün nedenini görsün (Aralık 2026 taraması: bölüm sessizce kayboluyordu)
    !b ? el('p', { class: 'durum sari', role: 'status' }, __('Bakım takvimi şu an alınamıyor (Arıza Defteri\'ne ulaşılamadı). Birkaç dakika sonra sayfayı yenile.')) : null,
    !r ? el('p', { class: 'durum sari', role: 'status' }, __('Bakım aralığı önerisi şu an alınamıyor (Nabız Analiz servisine ulaşılamadı). Bakım takvimi aşağıda.')) : null,
    el('ul', { class: 'sonuc maddeli' }, ...[...bakimOzet, ...(r ? sonucMaddeleri : [])].map((m) => el('li', {}, m))),
    r?.uyari ? el('p', { class: 'durum sari' }, r.uyari) : null,
    r?.veriKaynagi && !r.veriKaynagi.kalibre ? el('p', { class: 'durum sari' }, __('Kalibre edilmedi: {0}', [__d(r.veriKaynagi.not)])) : null, // GH-015
    b?.takvim ? takvimBolumu(b.takvim) : null,
    b?.sapma ? sapmaBolumu(b.sapma, b.sapmaDonemGun) : null,
    b ? el('section', { class: 'grup' }, el('h2', {}, __('Ekipman bakım durumu')),
      dikkat.length ? el('ul', { class: 'liste' }, ...dikkat.map(bakimSatiri)) : el('p', { class: 'soluk' }, __('Dikkat isteyen bakım yok.')),
      normal.length ? el('details', {}, el('summary', {}, __('Zamanında olan {0} ekipman', [normal.length])), el('ul', { class: 'liste' }, ...normal.map(bakimSatiri))) : null,
      el('p', { class: 'ipucu' }, b.sayilar.oneriyeGore ? __('Takvim ve sayaç Arıza Defteri\'nden. "Önerilen aralık aşıldı": takvim gelmedi ama veri daha sık bakım diyor; bu bir gecikme değil, karar konusu.') : __('Takvim ve sayaç Arıza Defteri\'nden.')))
      : el('p', { class: 'durum sari' }, __('Bakım takvimi alınamadı (Arıza Defteri).')),
    r && !r.tipler.length ? null : r ? el('section', { class: 'grup' }, el('h2', {}, __('Bakım aralığı önerisi')),
      el('ul', { class: 'liste sade' }, ...r.tipler.map((t) => el('li', { class: 'aralik-oneri' },
        el('div', { class: 'baslik-satir' }, el('strong', {}, t.ad), el('span', { class: 'aralik-sayi' }, (__('{0} gün →', [sayi(t.mevcut_gun)]) + ' '), el('b', {}, aralikMetni(t)))),
        el('p', {}, gerekceMetni(t.gerekce)),
        // Kör test (17 Aralık 2026): bilgiler tek paragrafta değil, her biri kendi satırında
        el('dl', { class: 'bilgi-satirlari' },
          el('dt', {}, __('Duruş maliyeti')), el('dd', {}, __('{0} → {1} dk/gün{2}', [sayi(t.maliyet_mevcut, 1), sayi(t.maliyet_onerilen, 1), t.maliyet_mevcut ? ` (${__('{0} az', [yuzde(1 - t.maliyet_onerilen / t.maliyet_mevcut)])})` : '']), el('small', { class: 'soluk' }, ` ${__('ekipman başına')}`)),
          // Aralık uzayınca duruş azalsa da arıza sayısı artabilir: ikisi birlikte okunmalı
          t.ariza_yil_mevcut != null && t.ariza_yil_onerilen != null ? [el('dt', {}, __('Beklenen arıza')), el('dd', {}, __('{0} → {1} / yıl', [sayi(t.ariza_yil_mevcut, 1), sayi(t.ariza_yil_onerilen, 1)]))] : null,
          el('dt', {}, __('Aralığı belirleyen')), el('dd', {}, t.asinanTurler.length ? t.asinanTurler.flatMap((k, i) => [i ? ', ' : '', el('a', { href: `#/a3/${k}` }, k)]) : __('aşınan tür yok'))),
        t.sayac ? el('details', {}, el('summary', {}, __('Sayaçla bakım')), sayacSatiri(t)) : null)))) : el('p', { class: 'durum sari' }, __('Nabız Analiz\'e ulaşılamadı: {0}', [rs.reason?.message || ''])),
    r ? el('section', { class: 'grup' }, el('h2', {}, __('Arıza türleri')),
      el('p', { class: 'ipucu' }, __('Kartta yalnız bakımla ilgisi olanlar (aşınma, erken dönem) gösterilir; rastgele türler adıyla listelenir. Bir türe dokun: A3 taslağı açılır.')),
      ...Object.keys(S.tipler).map((tip) => {
        const l = r.turler.filter((t) => t.tip === tip);
        if (!l.length) return null;
        const onemli = l.filter((t) => ['asinma', 'erken'].includes(t.sinif));
        const diger = l.filter((t) => !['asinma', 'erken'].includes(t.sinif));
        return el('div', { class: 'tur-grup' }, el('h3', {}, tipAd[tip]),
          onemli.length ? el('ul', { class: 'liste sade' }, ...onemli.map(turKarti)) : null,
          diger.length ? el('div', {}, el('small', { class: 'soluk' }, __('Rastgele ya da verisi yetersiz ({0}):', [diger.length])),
            el('ul', { class: 'tur-kisa' }, ...diger.map((t) => el('li', {}, el('a', { href: `#/a3/${t.tur}` }, t.tur), ` ${t.ad}${t.sinif === 'yetersiz' ? (' ' + __('(veri az)')) : ''}`)))) : null);
      })) : null,
    r ? el('details', { class: 'yontem' }, el('summary', {}, __('β nedir, nasıl okunur?')),
      el('p', {}, __('β, bakımdan sonra arıza sıklığının zamanla nasıl değiştiğini gösterir. β > 1 aşınma: bakımdan uzaklaştıkça arıza sıklaşır, planlı bakım önler. β ≈ 1 rastgele: zamandan bağımsız, bakım sıklığı etkilemez. β < 1 erken dönem: bakımdan hemen sonra arıza artar, bakım işinin kalitesine bakılmalı. Grafikte nokta β tahmini, çizgi %90 güven aralığı, dikey çizgi β = 1; aralık 1\'i kesiyorsa tür rastgele sayılır ve bakım aralığı hesabında β = 1 alınır.')),
      el('p', {}, r.yontem),
      el('p', { class: 'soluk' }, __('Rapor: {0} · {1} gün · {2} kayıt · Nabız Analiz (Python)', [gunSaat(r.olusturma), r.donemGun, sayi(r.kayit)]))) : null,
  );
}

const ADIM_DURUM = { gecti: ['yesil', __('Geçildi')], devam: ['turuncu', __('Şu an burada')], veri_az: ['gri', __('Veri az')], bekliyor: ['beyaz', __('Bekliyor')], olculmuyor: ['beyaz', __('Ölçülmüyor')] };
async function olgunlukSayfasi() {
  const o = await api('/v1/olgunluk');
  sayfa(
    geri('#/ozet', __('Özet')),
    el('h1', {}, __('Otonom bakım: 7 adım')),
    el('p', { class: 'sonuc' }, (__('TPM\'de operatörün kendi ekipmanına bakması 7 adımda olgunlaşır. Bir adım beyanla değil, son {0} günün kontrol ve etiket kaydıyla geçilmiş sayılır; bir adım geçilmeden sonrakine bakılmaz.', [o.donemGun]) + ' '),
      o.tipler.map((t) => __('{0} {1}. adımda', [t.ad, t.mevcutAdim])).join(', '), '.'),
    ...o.tipler.map((t) => el('section', { class: 'grup' }, el('h2', {}, __('{0} · {1} ekipman · {2}. adım', [t.ad, t.ekipmanSayisi, t.mevcutAdim])),
      el('ol', { class: 'liste sade adimlar' }, ...t.adimlar.map((a) => el('li', { class: `adim ${a.durum}` },
        el('div', { class: 'baslik-satir' }, el('strong', {}, `${a.no}. ${a.ad}`), rozet(ADIM_DURUM[a.durum][0], ADIM_DURUM[a.durum][1])),
        el('p', { class: 'soluk' }, a.kanit)))))),
    el('details', { class: 'yontem' }, el('summary', {}, __('Ölçütler nereden geliyor?')),
      el('p', {}, __('1: kontrol uyumu en az %85. 2: beyaz etiketlerin en az %80\'i hedef tarihinde kapanıyor, geciken beyaz yok. 3: hızlı (madde başına 6 sn altı) kontrol en çok %5 ve geciken emniyet etiketi yok. 4: kırmızı etiketlerin en az %60\'ı vardiya kontrolünde bulunmuş (sorun bozulmadan yakalanıyor). 5-7 (otonom muayene, standardizasyon, otonom yönetim) bu uygulamanın kaydıyla ölçülmez; denetimle değerlendirilir. Eşikler kurulumda kurumun kendi hedefleriyle değiştirilebilir.'))),
  );
}

async function a3Sayfasi(tur) {
  const a = await api(`/v1/a3/${encodeURIComponent(tur)}`);
  const metin = () => [`A3: ${a.baslik}`, ...a.bolumler.map((b) => `\n## ${b.ad}\n${b.metin.map((m) => `- ${m}`).join('\n')}`)].join('\n');
  sayfa(
    el('div', { class: 'baslik-satir yazdirma-gizli' }, geri('#/kayip', __('Kayıp')),
      el('span', { class: 'dugmeler-satir' },
        el('button', { type: 'button', class: 'dugme kucuk', onclick: async () => { try { await navigator.clipboard.writeText(metin()); bildir(__('A3 metni kopyalandı.')); } catch { bildir(__('Kopyalanamadı; yazdırmayı dene.'), 'uyari'); } } }, __('Metni kopyala')),
        el('button', { type: 'button', class: 'dugme kucuk', onclick: () => window.print() }, __('Yazdır')))),
    el('h1', {}, `A3 · ${a.baslik}`),
    el('p', { class: 'ipucu' }, __('Son {0} günün verisinden kural tabanlı taslak. Kök nedeni ve sorumluları ekip doldurur.', [a.donemGun])),
    el('div', { class: 'a3' }, ...a.bolumler.map((b, i) => el('section', { class: 'a3-bolum' }, el('h2', {}, `${i + 1}. ${b.ad}`), el('ul', {}, ...b.metin.map((m) => el('li', {}, m)))))),
  );
}

async function kontrolSayfasi(kod) {
  const e = ekipmanBul(kod);
  if (!e) throw new Error(__('Ekipman bulunamadı.'));
  const liste = S.kontrolListeleri[e.tip] || [];
  // Arıza Defteri'nde yeni eklenen tipin listesi yoksa ya da ekipman pasifse kontrol açılmaz (sunucu da reddeder)
  if (e.pasif || !liste.length) {
    sayfa(geri(`#/e/${kod}`, e.kod), el('h1', {}, __('Vardiya kontrolü')),
      el('p', { class: 'uyari-kutu', role: 'status' }, e.pasif ? __('Bu ekipman pasife alınmış: yeni kontrol, etiket ya da duruş açılmaz.') : __('Bu ekipman tipi için kontrol listesi tanımlı değil. Mühendislik yöneticisi, Özet → Tanımlar\'dan ekler.')),
      kisi()?.rol === 'sef' && !e.pasif ? el('a', { class: 'dugme', href: `#/tanimlar?tip=${encodeURIComponent(e.tip)}` }, __('Tanımlar')) : null);
    return;
  }
  const ad = `kontrol:${kod}`;
  // Yarım kalan kontrol 30 dakika durur (sunucu da kontrolün başlangıcını en çok 30 dakika geriye kabul eder)
  const eski = taslak.oku(ad);
  const devamEden = eski && Date.now() - eski.baslangic < 30 * 60_000 ? eski : null;
  const baslangic = devamEden?.baslangic ?? Date.now();
  const secim = {};
  const kaydet = el('button', { type: 'button', class: 'dugme birincil genis', disabled: true }, __('Kaydet'));
  const sayac = el('span', { class: 'soluk' }, `0/${liste.length}`);
  const guncelle = () => {
    const n = Object.keys(secim).length;
    sayac.textContent = `${n}/${liste.length}`;
    kaydet.disabled = n !== liste.length;
  };
  const maddeler = liste.map((m) => {
    const tamam = el('button', { type: 'button', class: 'secim tamam', 'aria-pressed': 'false' }, __('Tamam'));
    const sorun = el('button', { type: 'button', class: 'secim sorun', 'aria-pressed': 'false' }, __('Sorun var'));
    const sec = (d, sakla = true) => {
      secim[m.kod] = d;
      if (sakla) taslak.yaz(ad, { baslangic, secim });
      tamam.setAttribute('aria-pressed', String(d === 'ok'));
      sorun.setAttribute('aria-pressed', String(d === 'nok'));
      guncelle();
    };
    tamam.addEventListener('click', () => sec('ok'));
    sorun.addEventListener('click', () => sec('nok'));
    if (['ok', 'nok'].includes(devamEden?.secim[m.kod])) sec(devamEden.secim[m.kod], false);
    return el('li', { class: 'madde' }, el('p', { id: `madde-${m.kod}` }, m.emniyet ? [rozet('kirmizi koyu', __('Emniyet')), ' '] : null, m.metin), el('div', { class: 'secimler', role: 'group', 'aria-labelledby': `madde-${m.kod}` }, tamam, sorun));
  });
  kaydet.addEventListener('click', async () => {
    const k = kisiZorunlu();
    if (!k) return;
    kaydet.disabled = true;
    const govde = { ekipman: kod, kisi: k.kod, baslangicMs: baslangic, bitisMs: Date.now(), istemciId: istemciKimligi(), sonuc: Object.entries(secim).map(([madde, durum]) => ({ madde, durum })) };
    try {
      const s = await api('/v1/kontrol', { method: 'POST', govde });
      taslak.sil(ad);
      kontrolSonucu(kod, s);
    } catch (err) {
      if (agHatasi(err)) {
        if (!kuyruk.ekle(govde)) {
          bildir(saklanamadi(), 'hata');
          kaydet.disabled = false;
          return undefined;
        }
        taslak.sil(ad);
        const sorunlu = liste.filter((m) => secim[m.kod] === 'nok');
        return sayfa(
          el('h1', {}, __('Bağlantı yok: kontrol telefonda saklandı')),
          el('p', { class: 'durum sari' }, __('Bağlantı gelince kendiliğinden gönderilecek; kontrolün saati telefonda bitirdiğin an olarak yazılır. Bu sayfayı kapatabilirsin.')),
          sorunlu.length ? el('p', { class: 'uyari-kutu' }, __('{0} maddede sorun işaretledin. Etiketini şimdi aç; o da telefonda saklanır, bağlantı gelince gönderilir.', [sorunlu.length]), sorunlu.some((m) => m.emniyet) ? ` ${__('Emniyet maddesi sorunlu: ekipmanı kullanma.')}` : '') : null,
          sorunlu.length ? sorunluListesi(kod, sorunlu) : null,
          el('a', { class: 'dugme', href: `#/e/${kod}` }, __('Ekipmana dön')));
      }
      bildir(err.message, 'hata');
      kaydet.disabled = false;
    }
  });
  // Açık etiket ve duran ekipman kontrolden önce görünsün; kart bağlantı yoksa gelmez, kontrol yine yapılır
  const durumYeri = el('div', {});
  api(`/v1/ekipman/${encodeURIComponent(kod)}`).then((v) => durumYeri.replaceChildren(...[
    v.duruyor ? el('p', { class: 'durum kirmizi' }, durmaCumlesi(v.duruyor)) : null,
    v.acikEtiketler.length ? el('section', { class: 'grup' }, el('h2', {}, __('Açık etiketler ({0})', [v.acikEtiketler.length])), etiketListesi(v.acikEtiketler)) : null,
    etiketsizKutusu(v.etiketsiz, kod)].filter(Boolean)), () => {});
  guncelle();
  sayfa(
    geri(`#/e/${kod}`, e.kod),
    el('div', { class: 'baslik-satir' }, el('h1', {}, __('{0} vardiya kontrolü', [e.kod])), sayac),
    el('p', { class: 'ipucu' }, __('Her maddeye bakarak tek tek işaretle; 1-2 dakika sürer. Sorun gördüğün maddeye etiket açacaksın. Emniyet maddesinde sorun varsa ekipmanı kullanma.')),
    devamEden ? el('p', { class: 'durum sari', role: 'status' }, __('Yarım kalan kontrolün geri geldi. İşaretli maddelere de baktığından emin ol.')) : null,
    durumYeri,
    el('ol', { class: 'maddeler' }, ...maddeler),
    kaydet,
  );
}

/** Kontrolde sorunlu işaretlenen maddeler: her biri etiket açmaya götürür. */
const sorunluListesi = (kod, sorunlu, kontrolId = null) => el('ul', { class: 'liste' }, ...sorunlu.map((m) => el('li', {},
  el('a', { class: 'satir', href: `#/etiket-ac/${kod}?madde=${encodeURIComponent(m.kod)}${kontrolId ? `&kontrol=${encodeURIComponent(kontrolId)}` : ''}` },
    el('span', { class: 'satir-ana' }, sorunMetni(m.metin)),
    el('span', { class: 'satir-yan' }, m.emniyet ? [rozet('kirmizi koyu', __('Emniyet: ekipmanı kullanma')), ' '] : null, rozet(m.renk, m.renk === 'kirmizi' ? __('Kırmızı etiket aç') : __('Beyaz etiket aç')))))));

/** Kontrolde "Sorun var" denen maddeler sırayla etiket açmaya götürülür (17 Aralık 2026 kör testi: kaydet → listeden
 *  maddeyi seç → formda aynı maddeyi yeniden seç üç adımdı). Kalan maddeler adreste taşınır; yenileme sırayı bozmaz. */
const sorunSirasi = (kod, kodlar, kontrolId, adim, toplam) => `#/etiket-ac/${kod}?${new URLSearchParams({
  madde: kodlar[0], ...(kontrolId ? { kontrol: kontrolId } : {}), ...(kodlar.length > 1 ? { sira: kodlar.slice(1).join(',') } : {}), adim: String(adim), toplam: String(toplam) })}`;

function kontrolSonucu(kod, s) {
  if (s.sorunlu.length) {
    bildir(s.sorunlu.length > 1 ? __('Kontrol kaydedildi. {0} sorun için sırayla etiket aç.', [s.sorunlu.length]) : __('Kontrol kaydedildi. Sorun için etiketi aç.'));
    location.hash = sorunSirasi(kod, s.sorunlu.map((m) => m.kod), s.kontrol.id, 1, s.sorunlu.length);
    return;
  }
  // "Vardiyaya hazır" yalnız ekipman durmuyorsa ve açık sorunu yoksa denir
  const temiz = !s.sorunlu.length && !s.duruyor && !s.etiketsiz.length && !s.acikEtiketler.length;
  const cumle = s.sorunlu.length ? __('{0} maddede sorun işaretledin; her biri için etiket aç.', [s.sorunlu.length])
    : temiz ? __('Ekipman vardiyaya hazır.') : s.duruyor ? __('Bu kontrolde yeni sorun yok, ama ekipman vardiyaya hazır değil.') : __('Bu kontrolde yeni sorun yok; ekipmanın açık sorunları aşağıda.');
  sayfa(
    el('h1', {}, s.sorunlu.length ? __('Kontrol kaydedildi, sorun var') : __('Kontrol kaydedildi')),
    el('p', { class: `durum ${temiz ? 'yesil' : s.duruyor ? 'kirmizi' : 'sari'}` }, __('{0} saniye sürdü.', [s.kontrol.sureSn]), ' ', cumle),
    s.duruyor ? el('p', { class: 'durum kirmizi' }, durmaCumlesi(s.duruyor)) : null,
    s.sorunlu.length ? sorunluListesi(kod, s.sorunlu, s.kontrol.id) : null,
    etiketsizKutusu(s.etiketsiz, kod),
    s.acikEtiketler.length ? el('section', { class: 'grup' }, el('h2', {}, __('Açık etiketler ({0})', [s.acikEtiketler.length])), etiketListesi(s.acikEtiketler)) : null,
    el('div', { class: 'dugmeler' }, el('a', { class: 'dugme', href: `#/e/${kod}` }, __('Ekipman kartına dön')), el('a', { class: 'dugme', href: '#/' }, __('Ekipman listesi'))),
  );
}

/** Telefonda seçilen resmi en çok 1280 piksele küçültüp JPEG'e çevirir (sunucu yalnız JPEG kabul eder). */
async function fotoHazirla(dosya) {
  const resim = await createImageBitmap(dosya);
  const oran = Math.min(1, 1280 / Math.max(resim.width, resim.height));
  const tuval = el('canvas', { width: Math.round(resim.width * oran), height: Math.round(resim.height * oran) });
  tuval.getContext('2d').drawImage(resim, 0, 0, tuval.width, tuval.height);
  for (const kalite of [0.8, 0.65, 0.5]) {
    const blob = await new Promise((r) => tuval.toBlob(r, 'image/jpeg', kalite));
    if (blob && blob.size <= 1_400_000) return blob;
  }
  throw new Error(__('Fotoğraf küçültülemedi.'));
}

function etiketAcSayfasi(kod, q) {
  const e = ekipmanBul(kod);
  if (!e) throw new Error(__('Ekipman bulunamadı.'));
  const liste = S.kontrolListeleri[e.tip] || [];
  const madde = liste.find((m) => m.kod === q.get('madde')) || null;
  const turler = aktifTurler(e.tip);

  const renkSecimi = ['kirmizi', 'beyaz'].map((r) => el('label', { class: `renk-secenek ${r}` },
    el('input', { type: 'radio', name: 'renk', value: r, checked: (madde?.renk || 'beyaz') === r }),
    el('span', {}, el('strong', {}, r === 'kirmizi' ? __('Kırmızı') : __('Beyaz')), el('small', {}, r === 'kirmizi' ? __('Bakım ekibi gerekir') : __('Kendim giderebilirim')))));
  const maddeSec = el('select', { id: 'madde' }, el('option', { value: '' }, __('Kontrol maddesiyle ilgili değil')),
    ...liste.map((m) => el('option', { value: m.kod, selected: m.kod === madde?.kod }, m.metin)));
  const aciklama = el('textarea', { id: 'aciklama', rows: 3, maxlength: 300, required: true, placeholder: __('Ne gördün? Ör. sol silindirin altında yağ damlası') });
  // Kırmızı etiket "bakım ekibi gerekir" demektir, "ekipman duruyor" değil: soru kırmızıda bir kez sorulur, varsayılanı yoktur
  // (17 Aralık 2026 kör testi: renk ve kutu ayrı ayrı seçiliyordu; kırmızı = duruyor sayılsa kullanılabilirlik yanlış düşerdi).
  const durusHayir = el('input', { type: 'radio', name: 'durus', value: 'hayir' });
  const durusEvet = el('input', { type: 'radio', name: 'durus', value: 'evet' });
  const duruyor = () => durusHayir.checked;
  const durusCevaplandi = () => durusHayir.checked || durusEvet.checked;
  const turSec = el('select', { id: 'tur' }, el('option', { value: '' }, __('Arıza türü seç')), ...turler.map((t) => el('option', { value: t.kod }, t.ad)));
  const turNot = el('small', { class: 'soluk' }, __('Bu maddenin arıza türü tanımlı değil; en yakın olanı seç, arıza ona yazılır.'));
  const turAlani = el('div', { class: 'alan gizli' }, el('label', { for: 'tur' }, __('Arıza türü')), turSec, turNot);
  const maddeTuru = () => turler.some((t) => t.kod === liste.find((m) => m.kod === maddeSec.value)?.tur);
  const turGerekli = () => duruyor() && turler.length > 0 && !maddeTuru();
  const foto = el('input', { type: 'file', id: 'foto', accept: 'image/*', capture: 'environment', hidden: true });
  // capture olan alan telefonda yalnız kamerayı açar; önceden çekilmiş fotoğraf için ikinci alan
  const fotoSec = el('input', { type: 'file', id: 'foto-sec', accept: 'image/*', hidden: true });
  fotoSec.addEventListener('change', () => { if (!fotoSec.files.length) return; const d = new DataTransfer(); d.items.add(fotoSec.files[0]); foto.files = d.files; fotoSec.value = ''; foto.dispatchEvent(new Event('change')); });
  const fotoDugmeleri = el('div', { class: 'dugmeler', role: 'group', 'aria-labelledby': 'foto-baslik' },
    el('button', { type: 'button', class: 'dugme kucuk', onclick: () => foto.click() }, __('Fotoğraf çek')),
    el('button', { type: 'button', class: 'dugme kucuk', onclick: () => fotoSec.click() }, __('Galeriden seç')));
  const onizleme = el('img', { class: 'onizleme gizli', alt: __('Seçilen fotoğraf') });
  const fotoHata = el('small', { class: 'hata-metin', role: 'alert', id: 'foto-hata' });
  const durusAlani = el('fieldset', { class: 'renkler durus-soru gizli' }, el('legend', {}, __('Ekipman çalışabiliyor mu?')),
    el('label', { class: 'renk-secenek' }, durusEvet, el('span', {}, el('strong', {}, __('Evet')), el('small', {}, __('Çalışıyor, bakım bekleyebilir')))),
    el('label', { class: 'renk-secenek kirmizi' }, durusHayir, el('span', {}, el('strong', {}, __('Hayır')), el('small', {}, __('Duruyor; Arıza Defteri\'ne arıza olarak da düşer')))));
  const sorumluSec = el('select', { id: 'sorumlu' });
  const sorumluAlani = el('div', { class: 'alan' }, el('label', { for: 'sorumlu' }, __('Sorumlu (isteğe bağlı)')), sorumluSec);
  const hedefTarih = el('input', { type: 'date', id: 'hedef', min: bugunGun() });
  const hedefAlani = el('div', { class: 'alan' }, el('label', { for: 'hedef' }, __('Hedef tarih (isteğe bağlı)')), hedefTarih,
    el('small', { class: 'soluk' }, __('Boş bırakırsan: emniyet maddesi bugün, ekipman duruyorsa 1 gün, kırmızı 3 gün, beyaz 7 gün.')));
  const sorumluDoldur = () => {
    const onceki = sorumluSec.value;
    sorumluSec.replaceChildren(el('option', { value: '' }, renk() === 'kirmizi' ? __('Sonra atanacak') : __('Ben gideririm')),
      ...sorumlular(renk()).map((x) => el('option', { value: x.kod }, `${x.ad} (${ROL[x.rol]})`)));
    if ([...sorumluSec.options].some((o) => o.value === onceki)) sorumluSec.value = onceki;
  };
  // Kırmızı etikette sorumluyu ve hedefi bakım belirler; operatör yalnız "kimi çağırdım" notu düşer (sunucu da uygular).
  const cagrilanSec = el('select', { id: 'cagrilan' }, el('option', { value: '' }, __('Kimseyi çağırmadım')),
    ...aktifKisiler().filter((x) => ['teknisyen', 'sef'].includes(x.rol)).map((x) => el('option', { value: x.kod }, `${x.ad} (${ROL[x.rol]})`)));
  const cagrilanAlani = el('div', { class: 'alan gizli' }, el('label', { for: 'cagrilan' }, __('Kimi çağırdın? (isteğe bağlı)')), cagrilanSec,
    el('small', { class: 'soluk' }, __('Sorumluyu ve hedef tarihi bakım ekibi belirler; çağırdığın kişi etikette görünür.')));
  const operatorKirmizi = () => kisi()?.rol === 'operator' && renk() === 'kirmizi';
  const emniyetUyari = el('p', { class: 'durum kirmizi gizli' }, __('Emniyet maddesi: ekipmanı kullanma, mühendislik yöneticisine haber ver. Etiket kırmızı açılır, ekipman duruyor sayılır, hedef bugün.'));
  const gonder = el('button', { type: 'submit', class: 'dugme birincil genis' }, __('Etiketi aç'));
  let fotoBlob = null;
  let fotoIsi = null; // küçültme sürerken gönderilirse fotoğraf beklenir
  let kirmiziElle = false; // kullanıcı Kırmızı'yı kendisi seçti: madde seçimi bunu Beyaz'a indirmez
  const benzerYeri = el('div', {});
  // Kontrolden gelindiyse: kaçıncı sorun, sıradaki hangisi
  const sira = (q.get('sira') || '').split(',').filter((x) => liste.some((m) => m.kod === x));
  const adim = Number(q.get('adim')) || 1;
  const toplam = Number(q.get('toplam')) || 0;
  const sonraki = () => (sira.length ? sorunSirasi(kod, sira, q.get('kontrol'), adim + 1, toplam) : null);

  const renk = () => document.querySelector('input[name=renk]:checked')?.value;
  const alanlariGuncelle = () => {
    // Emniyet maddesi: kırmızı ve "çalışamıyor" zorunlu (sunucu da aynı kuralı uygular)
    const emniyet = liste.find((x) => x.kod === maddeSec.value)?.emniyet === true;
    emniyetUyari.classList.toggle('gizli', !emniyet);
    renkSecimi.forEach((r) => { r.querySelector('input').disabled = emniyet && r.querySelector('input').value !== 'kirmizi'; });
    if (emniyet) { document.querySelector('input[name=renk][value=kirmizi]').checked = true; durusHayir.checked = true; }
    durusEvet.disabled = emniyet;
    if (renk() !== 'kirmizi') { durusHayir.checked = false; durusEvet.checked = false; }
    durusAlani.classList.toggle('gizli', renk() !== 'kirmizi');
    // Hazır listenin türü bu kurumda yoksa (NB-02) madde seçili olsa da tür sorulur
    turAlani.classList.toggle('gizli', !turGerekli());
    turNot.classList.toggle('gizli', !maddeSec.value);
    sorumluDoldur();
    const ok = operatorKirmizi();
    sorumluAlani.classList.toggle('gizli', ok);
    hedefAlani.classList.toggle('gizli', ok);
    cagrilanAlani.classList.toggle('gizli', !ok);
  };
  const renkSec = (r) => { document.querySelector(`input[name=renk][value=${r}]`).checked = true; };
  renkSecimi.forEach((r) => r.querySelector('input').addEventListener('change', () => { kirmiziElle = renk() === 'kirmizi'; alanlariGuncelle(); }));
  [durusEvet, durusHayir].forEach((r) => r.addEventListener('change', alanlariGuncelle));
  maddeSec.addEventListener('change', () => {
    const m = liste.find((x) => x.kod === maddeSec.value);
    if (m && !(kirmiziElle && m.renk === 'beyaz')) renkSec(m.renk);
    alanlariGuncelle();
  });
  const fotoGoster = (blob) => {
    if (onizleme.src) URL.revokeObjectURL(onizleme.src);
    onizleme.src = URL.createObjectURL(blob);
    onizleme.classList.remove('gizli');
  };
  const fotoDurumu = (hata) => {
    fotoHata.textContent = hata || '';
    if (hata) { foto.setAttribute('aria-invalid', 'true'); foto.setAttribute('aria-describedby', 'foto-hata'); } else foto.removeAttribute('aria-invalid');
  };
  foto.addEventListener('change', () => {
    fotoBlob = null;
    taslak.fotoSil(ad);
    onizleme.classList.add('gizli');
    fotoDurumu('');
    const dosya = foto.files[0];
    fotoIsi = dosya ? (async () => {
      try {
        fotoBlob = await fotoHazirla(dosya);
        taslak.fotoYaz(ad, fotoBlob);
        fotoGoster(fotoBlob);
      } catch {
        // Tarayıcının ham iletisi ("The source image could not be decoded") yerine ne yapılacağı; alan boşaltılır
        foto.value = '';
        fotoDurumu(__('Bu dosya fotoğraf olarak açılamadı. Başka bir fotoğraf seç ya da etiketi fotoğrafsız aç.'));
      }
    })() : null;
  });

  // Taslak: yenileme, dil ve kişi değişimi formu yeniden çizer
  const ad = `etiket:${kod}:${q.get('madde') || ''}`;
  const sakla = () => taslak.yaz(ad, { renk: renk(), kirmiziElle, madde: maddeSec.value, aciklama: aciklama.value, durus: duruyor() ? 'hayir' : durusEvet.checked ? 'evet' : '', tur: turSec.value,
    sorumlu: sorumluSec.value, hedef: hedefTarih.value, cagrilan: cagrilanSec.value, foto: !!fotoBlob || !!foto.files[0] });
  const telefondaSakla = (govde) => {
    // Ağ yok: etiket kontrol gibi kuyruğa girer. Fotoğraf telefon deposuna sığmayabilir, saklanmaz (açıkça söylenir).
    if (!kuyruk.ekle({ ...govde, tip: 'etiket', istemciId: istemciKimligi(), olusturmaMs: Date.now(), yineDeAc: true })) {
      bildir((govde.durus ? `${__('Ekipmanı kullanma ve mühendislik yöneticisine haber ver: etiket henüz bakım ekibine ulaşmadı.')} ` : '') + saklanamadi(), 'hata');
      gonder.disabled = false;
      return;
    }
    const fotoVar = !!fotoBlob;
    taslak.sil(ad);
    sayfa(
      el('h1', {}, __('Bağlantı yok: etiket telefonda saklandı')),
      el('p', { class: 'durum sari' }, __('Bağlantı gelince kendiliğinden gönderilecek; açılış saati şimdiki an olarak yazılır. Bu sayfayı kapatabilirsin.')),
      govde.durus ? el('p', { class: 'durum kirmizi' }, __('Ekipmanı kullanma ve mühendislik yöneticisine haber ver: etiket henüz bakım ekibine ulaşmadı.'))
        : govde.renk === 'kirmizi' ? el('p', { class: 'uyari-kutu' }, __('Etiket henüz bakım ekibine ulaşmadı; acilse ayrıca haber ver.')) : null,
      fotoVar ? el('p', { class: 'uyari-kutu' }, __('Fotoğraf saklanamadı: etiket fotoğrafsız gönderilecek.')) : null,
      el('a', { class: 'dugme', href: `#/e/${kod}` }, __('Ekipmana dön')));
  };
  const gonderEtiket = async (yineDeAc = false) => {
    const k = kisiZorunlu();
    if (!k) return;
    if (renk() === 'kirmizi' && !durusCevaplandi()) {
      bildir(__('Ekipman çalışabiliyor mu? Evet ya da Hayır seç.'), 'hata');
      durusEvet.focus();
      return;
    }
    if (turGerekli() && !turSec.value) {
      bildir(__('Ekipman çalışamıyorsa arıza türü seçilmeli.'), 'hata');
      turSec.focus();
      return;
    }
    gonder.disabled = true;
    benzerYeri.replaceChildren();
    await fotoIsi;
    const govde = {
      ekipman: kod, renk: renk(), madde: maddeSec.value || null, aciklama: aciklama.value, kisi: k.kod,
      durus: duruyor(), tur: turGerekli() ? turSec.value || null : null, kontrol: q.get('kontrol') || null,
      ...(operatorKirmizi() ? (cagrilanSec.value ? { cagrilan: cagrilanSec.value } : {})
        : { ...(sorumluSec.value ? { sorumlu: sorumluSec.value } : {}), ...(hedefTarih.value ? { hedefTarih: hedefTarih.value } : {}) }),
    };
    try {
      const t = await api('/v1/etiket', { method: 'POST', govde: { ...govde, yineDeAc } });
      if (fotoBlob) {
        try { await api(`/v1/etiket/${t.id}/foto`, { method: 'POST', ham: fotoBlob, tur: 'image/jpeg' }); } catch (err) { bildir(__('Etiket açıldı ama fotoğraf yüklenemedi: {0}', [err.message]), 'uyari'); }
      }
      taslak.sil(ad);
      bildir(__('Etiket açıldı.'));
      location.hash = sonraki() ?? (toplam > 1 ? `#/e/${kod}` : `#/etiket/${t.id}`);
    } catch (err) {
      gonder.disabled = false;
      if (agHatasi(err)) {
        return telefondaSakla(govde);
      }
      if (err.kod === 'benzer') {
        benzerYeri.replaceChildren(el('div', { class: 'uyari-kutu', role: 'alert' }, el('p', {}, err.message),
          el('div', { class: 'dugmeler' }, el('a', { class: 'dugme', href: `#/etiket/${err.benzer.id}` }, __('Açık etikete git')),
            el('button', { type: 'button', class: 'dugme', onclick: () => gonderEtiket(true) }, __('Yine de yeni etiket aç')),
            sonraki() ? el('a', { class: 'dugme', href: sonraki() }, __('Sıradaki soruna geç')) : null)));
        benzerYeri.scrollIntoView({ block: 'center' });
        return;
      }
      bildir(err.message, 'hata');
    }
  };

  const form = el('form', { class: 'form', oninput: sakla, onchange: sakla, onsubmit: (ev) => { ev.preventDefault(); gonderEtiket(); } },
  emniyetUyari,
  el('fieldset', { class: 'renkler' }, el('legend', {}, __('Etiket rengi')), ...renkSecimi),
  durusAlani,
  el('div', { class: 'alan' }, el('label', { for: 'madde' }, __('Kontrol maddesi')), maddeSec),
  el('div', { class: 'alan' }, el('label', { for: 'aciklama' }, __('Açıklama')), aciklama),
  el('div', { class: 'alan' }, el('span', { class: 'etiket-yazi', id: 'foto-baslik' }, __('Fotoğraf (isteğe bağlı)')), fotoDugmeleri, foto, fotoSec, fotoHata, onizleme),
  turAlani, sorumluAlani, hedefAlani, cagrilanAlani, benzerYeri, gonder);

  sayfa(geri(`#/e/${kod}`, e.kod), el('h1', {}, __('{0} için etiket', [e.kod])),
    toplam > 1 ? el('p', { class: 'durum sari', role: 'status' }, __('Kontrol kaydedildi · sorun {0}/{1}', [adim, toplam])) : null,
    el('p', { class: 'ipucu' }, __('Beyaz etiketi kendin giderip kapatırsın; kırmızı etiket bakım ekibinin iş listesine düşer, sorumlusunu ve hedef tarihini bakım belirler.')), form);
  const es = taslak.oku(ad);
  if (es) {
    kirmiziElle = es.kirmiziElle;
    maddeSec.value = es.madde;
    if (es.renk) renkSec(es.renk);
    aciklama.value = es.aciklama;
    if (es.durus === 'hayir' || es.durus === true) durusHayir.checked = true;
    else if (es.durus === 'evet') durusEvet.checked = true;
    turSec.value = es.tur;
    hedefTarih.value = es.hedef;
    cagrilanSec.value = es.cagrilan;
  }
  if (!es && madde && q.get('kontrol')) aciklama.value = sorunMetni(madde.metin);
  alanlariGuncelle();
  if (es?.sorumlu) sorumluSec.value = es.sorumlu;
  if (sorumluSec.selectedIndex < 0) sorumluSec.value = '';
  fotoBlob = taslak.foto(ad);
  if (fotoBlob) fotoGoster(fotoBlob); else if (es?.foto) fotoHata.textContent = __('Sayfa yenilendi: fotoğrafı yeniden seç.');
}

/**
 * Arıza Defteri gönderimi, bildiren/çözen kişi orada ayrıldığı için durdu (400 'ayrildi'): kayıt silinmez; şef başka kişi
 * seçip yeniden gönderir. Diğer roller durumu görür (18 Aralık 2026).
 */
function gonderimKisiFormu(g, yenile) {
  const eski = g.sonuc.kisi ? S.kisiler.find((x) => x.kod === g.sonuc.kisi)?.ad ?? g.sonuc.kisi : '–';
  const k = kisi();
  const sec = el('select', { 'aria-label': __('Yeni kişi') }, el('option', { value: '' }, __('Kişi seç')),
    ...aktifKisiler().map((x) => el('option', { value: x.kod }, `${x.ad} (${ROL[x.rol]})`)));
  return el('div', { class: 'gonderim-kisi' },
    el('p', { class: 'hata-metin' }, g.sonuc.kisiGerekli === 'cozen'
      ? __('Çözen kişi ({0}) Arıza Defteri\'nde ayrılmış görünüyor. Kayıt silinmedi; başka bir kişi seçilince yeniden gönderilir.', [eski])
      : __('Bildiren kişi ({0}) Arıza Defteri\'nde ayrılmış görünüyor. Kayıt silinmedi; başka bir kişi seçilince yeniden gönderilir.', [eski])),
    k?.rol === 'sef' ? el('form', { class: 'form satir-form', onsubmit: async (ev) => {
      ev.preventDefault();
      if (!sec.value) return bildir(__('Yeni kişi seçilmeli.'), 'hata');
      try {
        await api(`/v1/gonderim/${g.id}/kisi`, { method: 'POST', govde: { kisi: k.kod, yeni: sec.value } });
        bildir(__('Gönderim yeni kişiyle yeniden kuyruğa alındı.'));
        yenile();
      } catch (err) { bildir(err.message, 'hata'); }
    } }, sec, el('button', { type: 'submit', class: 'dugme' }, __('Yeniden gönder')))
      : el('p', { class: 'soluk' }, __('Kişiyi mühendislik yöneticisi değiştirir.')));
}

/** Ekipmanı durduran etiketin türü seçilmemiş ya da Arıza Defteri türü reddetmiş: bakım ekibi seçer, arıza o an gider (NB-02). */
function etiketTurFormu(t, yenile) {
  const bildirim = t.gonderimler.filter((g) => g.hedef === 'ariza_bildir').at(-1);
  if (!t.durus || (bildirim && (bildirim.durum !== 'hata' || bildirim.sonuc?.kisiGerekli))) return null;
  const k = kisi();
  const turler = aktifTurler(ekipmanBul(t.ekipman)?.tip);
  const sec = el('select', { 'aria-label': __('Arıza türü') }, el('option', { value: '' }, __('Arıza türü seç')), ...turler.map((x) => el('option', { value: x.kod }, x.ad)));
  return el('section', { class: 'grup' }, el('h2', {}, __('Arıza türü')),
    el('p', { class: 'uyari-metin' }, bildirim ? __('Arıza Defteri bu kaydı almadı; nedeni aşağıda. Doğru türü seçince yeniden gönderilir.') : __('Bu duruş Arıza Defteri\'ne henüz düşmedi: arıza türü seçilmemiş.')),
    !turler.length ? el('p', { class: 'soluk' }, __('Bu ekipman tipinin hiç arıza türü yok; önce Arıza Defteri\'nin Tanımlar ekranından ekle.'))
      : ['teknisyen', 'sef'].includes(k?.rol) ? el('form', { class: 'form satir-form', onsubmit: async (ev) => {
        ev.preventDefault();
        if (!sec.value) return bildir(__('Arıza türü seç'), 'hata');
        try { await api(`/v1/etiket/${t.id}/tur`, { method: 'POST', govde: { kisi: k.kod, tur: sec.value } }); bildir(__('Tür kaydedildi, arıza gönderiliyor.')); yenile(); } catch (err) { bildir(err.message, 'hata'); }
      } }, sec, el('button', { type: 'submit', class: 'dugme' }, __('Kaydet ve gönder')))
        : el('p', { class: 'soluk' }, __('Türü teknisyen ya da mühendislik yöneticisi seçer.')));
}

async function etiketSayfasi(id) {
  const t = await api(`/v1/etiket/${encodeURIComponent(id)}`);
  const k = kisi();
  // Ortak girişte (GIRIS=site) kimlik doğrulanmaz: onayı ve reddi yalnız PIN'li mühendislik yöneticisi verir; şef dışında herkesin
  // kapatması onaya düşer (ek karar 19 Aralık 2026). PIN istenince kutu işlemin yanında açılır.
  const ortak = ortakGiris();
  const pinYeri = el('div');
  const pinIste = (err) => { if (ortak && err.kod === 'sef_pin') { pinYeri.replaceChildren(sefPinFormu()); pinYeri.querySelector('input')?.focus(); } };
  const onayaDuser = (kk) => kk.rol !== 'sef' && (ortak || kk.kod !== t.kisi);
  // Sunucudaki kuralla aynı (kurallar.js yetkiliMi): atanmışsa yalnız sorumlu ya da mühendislik yöneticisi kapatır
  const kapatabilir = t.durum === 'acik' && k && (k.rol === 'sef' || (t.sorumlu ? k.kod === t.sorumlu
    : t.renk === 'beyaz' ? k.rol === 'teknisyen' || (k.rol === 'operator' && k.kod === t.kisi) : k.rol === 'teknisyen'));
  const not = taslak.bagla(`kapat:${id}`, el('textarea', { rows: 2, maxlength: 300, required: true, 'aria-label': __('Yapılan işlem'), placeholder: __('Ne yaptın? Ör. hortum değiştirildi, test edildi') }));
  // Enter etiketi kapatır, Shift+Enter yeni satır (17 Aralık 2026 kör testi)
  not.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); not.form?.requestSubmit(); } });
  const kapatForm = t.durum === 'acik' ? el('form', { class: 'form kapat', onsubmit: async (ev) => {
    ev.preventDefault();
    const kk = kisiZorunlu();
    if (!kk) return;
    try {
      await api(`/v1/etiket/${t.id}/kapat`, { method: 'POST', govde: { kisi: kk.kod, not: not.value } });
      taslak.sil(`kapat:${id}`);
      bildir(__('Etiket kapatıldı.'));
      etiketSayfasi(id);
    } catch (err) { bildir(err.message, 'hata'); pinIste(err); }
  } },
  el('h2', {}, __('Etiketi kapat')),
  kapatabilir ? [not, onayaDuser(k) ? el('small', { class: 'soluk' }, ortak ? __('Ortak girişte mühendislik yöneticisi PIN\'iyle onaylayınca kapanır.') : __('Etiketi açan kişi ({0}) onaylayınca kapanır.', [t.kisiAd])) : null,
    el('button', { type: 'submit', class: 'dugme birincil' }, onayaDuser(k) ? __('Çözüldü, onaya gönder') : __('Kapat'))]
    : el('p', { class: 'soluk' }, !k ? __('Kapatmak için kişi seç.') : t.sorumlu ? __('Bu etiketi sorumlusu ({0}) ya da mühendislik yöneticisi kapatır.', [t.sorumluAd || t.sorumlu])
      : t.renk === 'kirmizi' ? __('Kırmızı etiketi teknisyen ya da mühendislik yöneticisi kapatır. Kişi seçimini değiştirerek deneyebilirsin.') : __('Beyaz etiketi açan kişi, bir teknisyen ya da mühendislik yöneticisi kapatır.'))) : null;

  // İş durumu: müdahaleyi sorumlu ya da mühendislik yöneticisi yönetir; sorumlusuz etiketi uygun kişi üstlenir; onayı açan ya da mühendislik yöneticisi verir
  const asamaYap = async (govde) => {
    const kk = kisiZorunlu();
    if (!kk) return;
    try {
      await api(`/v1/etiket/${t.id}/asama`, { method: 'POST', govde: { kisi: kk.kod, ...govde } });
      bildir(__('Kaydedildi.'));
      etiketSayfasi(id);
    } catch (err) { bildir(err.message, 'hata'); pinIste(err); }
  };
  const yonetir = k && (k.rol === 'sef' || (t.sorumlu && k.kod === t.sorumlu));
  const ustlenebilir = k && !t.sorumlu && k.rol !== 'sef' && (t.renk === 'kirmizi' ? k.rol === 'teknisyen' : ['operator', 'teknisyen'].includes(k.rol));
  const onaylar = k && (k.rol === 'sef' || (!ortak && k.kod === t.kisi));
  const bekletNeden = el('select', { 'aria-label': __('Bekleme nedeni') }, el('option', { value: '' }, __('Neden bekliyor?')), ...Object.entries(NEDEN_AD).map(([v, ad]) => el('option', { value: v }, ad)));
  const bekletNot = el('input', { type: 'text', maxlength: 300, placeholder: __('Not (ör. conta siparişte, Cuma gelir)'), 'aria-label': __('Not') });
  const retNeden = el('textarea', { rows: 2, maxlength: 300, required: true, 'aria-label': __('Neden'), placeholder: __('Ne gitmedi? Ör. hâlâ yağ damlıyor') });
  const isDurumu = t.durum === 'acik' ? el('section', { class: 'grup is-durumu' }, el('h2', {}, __('İş durumu')),
    ['acik', 'atandi'].includes(t.asama) ? ((yonetir || ustlenebilir)
      ? el('button', { type: 'button', class: 'dugme birincil', onclick: () => asamaYap({ eylem: 'basla' }) }, ustlenebilir ? __('Üstlen ve müdahaleye başla') : __('Müdahaleye başla'))
      : el('p', { class: 'soluk' }, __('Müdahaleye sorumlu ya da mühendislik yöneticisi başlar.'))) : null,
    t.asama === 'mudahale' ? (yonetir
      ? el('form', { class: 'form satir-form', onsubmit: (ev) => { ev.preventDefault(); if (!bekletNeden.value) return bildir(__('Bekleme nedeni seçilmeli.'), 'hata'); asamaYap({ eylem: 'beklet', neden: bekletNeden.value, not: bekletNot.value || null }); } },
        el('p', { class: 'soluk' }, __('İş sürüyor. Bir şey beklenecekse nedenini seçip beklet; beklenen süre iş süresine sayılmaz.')), bekletNeden, bekletNot, el('button', { type: 'submit', class: 'dugme' }, __('Beklet')))
      : el('p', { class: 'soluk' }, __('Müdahale sürüyor.'))) : null,
    t.asama === 'beklemede' ? [el('p', {}, __('Bekliyor: {0}', [NEDEN_AD[(t.asamaIzi.at(-1) || {}).neden] || '–']), (t.asamaIzi.at(-1) || {}).not ? ` · ${t.asamaIzi.at(-1).not}` : ''),
      yonetir ? el('button', { type: 'button', class: 'dugme', onclick: () => asamaYap({ eylem: 'devam' }) }, __('Devam et')) : null] : null)
    : t.asama === 'onay' ? el('section', { class: 'grup is-durumu' }, el('h2', {}, __('Sorun giderildi mi?')),
      el('p', { class: 'soluk' }, ortak ? __('{0} çözdü: "{1}". Ortak girişte sorunun gittiğini mühendislik yöneticisi PIN\'iyle onaylar; gitmediyse reddeder, etiket yeniden açılır.', [t.kapatanAd, t.kapatmaNotu || ''])
        : __('{0} çözdü: "{1}". Etiketi açan kişi sorunun gittiğini onaylar; gitmediyse reddeder, etiket yeniden açılır.', [t.kapatanAd, t.kapatmaNotu || ''])),
      onaylar ? [el('button', { type: 'button', class: 'dugme birincil', onclick: () => asamaYap({ eylem: 'onayla' }) }, __('Onayla, sorun gitti')),
        el('form', { class: 'form', onsubmit: (ev) => { ev.preventDefault(); asamaYap({ eylem: 'reddet', neden: retNeden.value }); } }, retNeden, el('button', { type: 'submit', class: 'dugme' }, __('Çözümü reddet')))]
        : el('p', { class: 'soluk' }, ortak ? __('Ortak girişte onayı mühendislik yöneticisi verir: telefonda mühendislik yöneticisini seç ve PIN\'ini gir.') : __('Onayı etiketi açan kişi ({0}) ya da mühendislik yöneticisi verir.', [t.kisiAd])), t.asama === 'onay' ? pinYeri : null) : null;
  const sr = t.sureler || {};
  const sureler = el('dl', { class: 'bilgiler' },
    el('dt', {}, __('Bekleme')), el('dd', {}, saatDk(sr.beklemeDk), el('small', { class: 'soluk' }, ' ' + __('(açılıştan müdahaleye)'))),
    el('dt', {}, __('İş süresi')), el('dd', {}, saatDk(sr.isDk)),
    sr.beklemedeDk ? [el('dt', {}, __('Beklemede')), el('dd', {}, saatDk(sr.beklemedeDk), ' · ', Object.entries(sr.beklemedeNeden || {}).map(([n, dk]) => `${NEDEN_AD[n] || n} ${saatDk(dk)}`).join(', '))] : null,
    sr.onayDk != null ? [el('dt', {}, __('Onay')), el('dd', {}, saatDk(sr.onayDk))] : null);

  // Sunucudaki kuralla aynı (kurallar.js atamaYetkisi, ön test kararı 18 Aralık 2026): atanmış etiketi şef ya da mevcut
  // sorumlu devreder; sorumlusuz etiketi teknisyen yalnız kendine alır
  const atayabilir = t.durum === 'acik' && k && (k.rol === 'sef' || (t.sorumlu ? k.kod === t.sorumlu && k.rol === 'teknisyen' : k.rol === 'teknisyen'));
  const ataSecenek = k && k.rol !== 'sef' && !t.sorumlu ? sorumlular(t.renk).filter((x) => x.kod === k.kod) : sorumlular(t.renk);
  const ataSorumlu = el('select', { 'aria-label': __('Sorumlu') }, el('option', { value: '' }, __('Atanmadı')),
    ...ataSecenek.map((x) => el('option', { value: x.kod, selected: x.kod === t.sorumlu }, `${x.ad} (${ROL[x.rol]})`)));
  const ilkSorumlu = ataSorumlu.value;
  const ataHedef = el('input', { type: 'date', value: t.hedef || '', min: bugunGun(), 'aria-label': __('Hedef tarih') });
  const ataForm = t.durum === 'acik' ? el('form', { class: 'form ata', onsubmit: async (ev) => {
    ev.preventDefault();
    const kk = kisiZorunlu();
    if (!kk) return;
    // Yalnız değişen gider: bayat ekrandan hedef tarihi değiştirmek, öteki sekmede yapılan atamayı siliyordu (1 Ocak 2027)
    const degisen = { ...(ataSorumlu.value !== ilkSorumlu ? { sorumlu: ataSorumlu.value || null } : {}), ...(ataHedef.value && ataHedef.value !== t.hedef ? { hedefTarih: ataHedef.value } : {}) };
    if (!Object.keys(degisen).length) { bildir(__('Değişen bir şey yok.')); return; }
    try {
      await api(`/v1/etiket/${t.id}/ata`, { method: 'POST', govde: { kisi: kk.kod, ...degisen } });
      bildir(__('Sorumlu ve hedef kaydedildi.'));
      etiketSayfasi(id);
    } catch (err) { bildir(err.message, 'hata'); }
  } },
  el('h2', {}, __('Sorumlu ve hedef')),
  t.cagrilanAd ? el('p', {}, __('Açan kişi sahada {0} adlı kişiyi çağırdı.', [t.cagrilanAd])) : null,
  atayabilir ? [el('div', { class: 'satir-alanlar' }, ataSorumlu, ataHedef),
    el('small', { class: 'soluk' }, __('Hedef tarih isteğe bağlı: değiştirmezsen ya da boşaltırsan kuralın verdiği tarih ({0}) kalır. Değişiklik ertelenme olarak kayda geçer.', [hedefGun(t.hedef) || '–'])),
    el('button', { type: 'submit', class: 'dugme' }, __('Kaydet'))]
    : el('p', { class: 'soluk' }, t.sorumlu ? __('Sorumluyu ve hedef tarihi sorumlusu ({0}) ya da mühendislik yöneticisi değiştirir.', [t.sorumluAd || t.sorumlu]) : __('Sorumluyu ve hedef tarihi teknisyen ya da mühendislik yöneticisi değiştirir.'))) : null;

  sayfa(
    geri(`#/e/${t.ekipman}`, t.ekipman),
    el('div', { class: 'kart-baslik' }, el('p', {}, rozet(t.renk, t.renkAd), ' ', asamaRozeti(t), t.ret ? [' ', rozet('kirmizi', __('{0} kez reddedildi', [t.ret]))] : null, t.durus ? [' ', t.durum === 'acik' ? rozet('kirmizi koyu', __('Ekipman çalışamıyor')) : rozet('gri', __('Ekipman çalışamıyordu'))] : null),
      el('h1', {}, `${t.ekipman} · ${t.aciklama}`)),
    etiketsizKutusu(t.etiketsiz, t.ekipman),
    el('dl', { class: 'bilgiler' },
      el('dt', {}, __('Ekipman')), el('dd', {}, t.ekipmanAd),
      t.maddeMetni ? [el('dt', {}, __('Kontrol maddesi')), el('dd', {}, t.maddeMetni)] : null,
      el('dt', {}, __('Açan')), el('dd', {}, `${t.kisiAd} · ${gunSaat(t.olusturma)}`),
      el('dt', {}, __('Sorumlu')), el('dd', {}, t.sorumluAd || (t.renk !== 'kirmizi' ? t.kisiAd : t.durum === 'acik' ? __('Atanmadı') : __('Atanmadan kapatıldı'))),
      t.sorumluIzi?.length ? [el('dt', {}, __('Sorumlu değişikliği')), el('dd', {},
        ...t.sorumluIzi.map((x) => el('div', {}, `${gunSaat(x.zaman)} · ${x.kisiAd}: ${x.eskiAd || __('Atanmadı')} → ${x.yeniAd || __('Atanmadı')}`)))] : null,
      t.hedef ? [el('dt', {}, __('Hedef')), el('dd', {}, hedefGun(t.hedef), ' ', t.gecikti ? rozet('kirmizi koyu', __('{0} gün gecikti', [t.gecikmeGun])) : null)] : null,
      t.hedefIzi.length ? [el('dt', {}, __('Hedef değişikliği')), el('dd', {}, t.erteleme ? el('strong', {}, __('İlk hedef {0}, {1} kez ertelendi', [hedefGun(t.ilkHedef), t.erteleme])) : null,
        ...t.hedefIzi.map((x) => el('div', {}, `${gunSaat(x.zaman)} · ${x.kisiAd}: ${hedefGun(x.eski) || '–'} → ${hedefGun(x.yeni)}`)))] : null,
      t.durum === 'kapali' ? [el('dt', {}, __('Kapatan')), el('dd', {}, `${t.kapatanAd} · ${gunSaat(t.kapanis)}`), el('dt', {}, __('Yapılan')), el('dd', {}, t.kapatmaNotu)] : null),
    t.foto ? el('img', { class: 'foto', src: `/v1/etiket/${t.id}/foto`, alt: __('Etiket fotoğrafı'), loading: 'lazy' }) : null,
    etiketTurFormu(t, () => etiketSayfasi(id)),
    t.gonderimler.length ? el('section', { class: 'grup' }, el('h2', {}, __('Bağlı sistemler')),
      el('ul', { class: 'liste sade' }, ...t.gonderimler.map((g) => el('li', { class: 'gonderim' },
        el('div', {}, el('strong', {}, HEDEF[g.hedef] || g.hedef), ' ', rozet(g.durum === 'gonderildi' ? 'yesil' : g.durum === 'hata' ? 'kirmizi' : g.durum === 'benzetim' ? 'gri' : 'turuncu', GDURUM[g.durum])),
        g.sonuc?.id ? el('p', { class: 'soluk' }, __('Kayıt: {0}', [g.sonuc.id])) : null,
        g.sonuc?.yeniKayit ? el('p', { class: 'soluk' }, __('Eski kayıt yeniden açılamadı; yeni kayıt, onarımın kapandığı saatten başlatıldı.')) : null,
        g.sonuc?.atlandi ? el('p', { class: 'soluk' }, __('Arıza yeniden açıldığı için bu kapatma uygulanmadı.')) : null,
        g.sonuc?.not ? el('p', { class: 'soluk' }, g.sonuc.not) : null,
        // Arıza Defteri 0.5.0: aynı ekipmanda aynı türden açık arıza varsa kayıt alınır, uyarı gelir (18 Aralık 2026)
        g.sonuc?.uyari?.kayitlar?.length ? el('p', { class: 'uyari-metin' }, __('Bu ekipmanda aynı türden açık arıza var: #{0}. Arıza Defteri kaydı aldı; göstergeler ikisini tek arıza sayar.', [g.sonuc.uyari.kayitlar.join(', #')])) : null,
        g.sonuc?.kisiGerekli ? gonderimKisiFormu(g, () => etiketSayfasi(id)) : null,
        g.hata ? el('p', { class: 'hata-metin' }, __('{0} (deneme {1})', [g.hata, g.deneme])) : null,
        g.durum === 'benzetim' && g.govde?.aciklama ? el('details', {}, el('summary', {}, __('Gidecek içerik')), el('pre', {}, g.govde.aciklama)) : null)))) : null,
    isDurumu,
    el('section', { class: 'grup' }, el('h2', {}, __('Süreler')), sureler,
      t.asamaIzi.length ? el('details', {}, el('summary', {}, __('Aşama geçmişi ({0})', [t.asamaIzi.length])),
        el('ul', { class: 'liste sade' }, ...t.asamaIzi.map((x) => el('li', {}, `${gunSaat(x.zaman)} · ${x.kisiAd}: ${ASAMA_AD[x.eski] || x.eski || '–'} → ${ASAMA_AD[x.yeni] || x.yeni}${x.neden ? ` (${NEDEN_AD[x.neden] || x.neden})` : ''}${x.not ? ` · ${x.not}` : ''}`)))) : null),
    ataForm,
    kapatForm,
    t.asama !== 'onay' ? pinYeri : null,
  );
}

async function etiketlerSayfasi(q) {
  const durum = q.get('durum') ?? 'acik';
  const renk = q.get('renk') || '';
  const ek = q.get('ek') || ''; // '' | 'geciken' | 'benim'
  const ben = kisi();
  const p = new URLSearchParams({ durum, renk });
  if (ek === 'geciken') p.set('geciken', '1');
  if (ek === 'benim' && ben) p.set('sorumlu', ben.kod);
  const sorumluQ = /^K-[A-Z0-9]{2,10}$/.test(q.get('sorumlu') || '') ? q.get('sorumlu') : null; // özetteki "sorumlu başına" bağlantısı
  if (sorumluQ && ek !== 'benim') p.set('sorumlu', sorumluQ);
  const v = await api(`/v1/etiket?${p}`);
  const secim = { durum, renk, ek };
  const filtre = (ad, deger, metin) => el('a', { class: 'filtre' + (secim[ad] === deger ? ' secili' : ''), 'aria-current': secim[ad] === deger ? 'true' : null, href: `#/etiketler?${new URLSearchParams({ ...secim, [ad]: deger })}` }, metin);
  // "Göster": durum ve ek tek seçimde birleşir (kapalı + geciken anlamsız)
  const secili = durum === 'kapali' ? 'kapali' : ek || 'acik';
  const gorunum = (g, metin) => el('a', { class: 'filtre' + (secili === g ? ' secili' : ''), 'aria-current': secili === g ? 'true' : null,
    href: `#/etiketler?${new URLSearchParams({ renk, durum: g === 'kapali' ? 'kapali' : 'acik', ek: ['geciken', 'benim'].includes(g) ? g : '' })}` }, metin);
  // Liste 200'de kesilir (büyük kurum); kesildiği yazar ve devamı istenir (NB-09, 24 Aralık 2026)
  const goster = [...v.etiketler];
  const listeYeri = el('div', {});
  function listeCiz(son) {
    const devam = son.devamiVar ? el('button', { type: 'button', class: 'dugme', onclick: async () => {
      devam.disabled = true;
      try {
        const y = await api(`/v1/etiket?${p}&atla=${goster.length}`);
        const var1 = new Set(goster.map((t) => t.id)); // arada yeni etiket açıldıysa kayan satır iki kez yazılmasın
        const yeni = y.etiketler.filter((t) => !var1.has(t.id));
        const ilk = goster.length;
        goster.push(...yeni);
        listeCiz({ ...y, devamiVar: y.devamiVar && yeni.length > 0 });
        listeYeri.querySelectorAll('.liste > li > a')[ilk]?.focus(); // klavye ve ekran okuyucu kaldığı yerden sürer
      } catch (err) { devam.disabled = false; bildir(err.message, 'hata'); }
    } }, __('Devamını göster')) : null;
    listeYeri.replaceChildren(...[
      goster.length ? etiketListesi(goster) : el('p', { class: 'soluk' }, __('Bu filtrede etiket yok.')),
      son.toplam > v.etiketler.length ? el('p', { class: 'ipucu', role: 'status' }, __('{0} / {1} etiket gösteriliyor.', [sayi(goster.length), sayi(son.toplam)])) : null,
      devam].filter(Boolean));
  }
  listeCiz(v);
  sayfa(
    el('div', { class: 'baslik-satir' }, el('h1', {}, __('Etiketler')),
      el('a', { class: 'dugme kucuk', href: csvAdresi(`/v1/disa/etiketler.csv?${p}`), download: '' }, __('Excel\'e aktar (CSV)'))),
    // İki satır, adlı: "hangi etiketler" (asıl soru) ve "hangi renk". Eskiden 9 düğme etiketsiz 3 gruptaydı (Hepsi ile Herkes yan yana).
    el('div', { class: 'filtre-satir' }, el('span', { class: 'filtre-ad' }, __('Göster')),
      el('span', { class: 'filtreler' }, gorunum('acik', __('Açık')), gorunum('geciken', __('Geciken')), ben ? gorunum('benim', __('Bana atanan')) : null, gorunum('kapali', __('Kapalı')))),
    el('div', { class: 'filtre-satir' }, el('span', { class: 'filtre-ad' }, __('Renk')),
      el('span', { class: 'filtreler' }, filtre('renk', '', __('Hepsi')), filtre('renk', 'kirmizi', __('Kırmızı')), filtre('renk', 'beyaz', __('Beyaz')))),
    el('p', { class: 'ipucu' }, sorumluQ && ek !== 'benim' ? __('Sorumlu: {0} · {1} etiket', [S.kisiler.find((x) => x.kod === sorumluQ)?.ad ?? sorumluQ, sayi(v.toplam)])
      : durum === 'acik' && renk === 'kirmizi' ? __('Bakım ekibinin iş listesi: gecikenler üstte, sonra en yeniler.') : __('{0} etiket', [sayi(v.toplam)])),
    listeYeri,
  );
}

/**
 * Sayıya iyelik eki (2'si, 3'ü, 40'ı, 100'ü): Türkçede ek, sayının okunuşunun son sözcüğüne göre seçilir.
 * Yalnız Türkçe metinde kullanılır; İngilizcede sayı eksiz yazılır.
 */
function iyelikEki(n) {
  const birler = ['', "'i", "'si", "'ü", "'ü", "'i", "'sı", "'si", "'i", "'u"];      // bir, iki, üç, dört, beş, altı, yedi, sekiz, dokuz
  const onlar = ['', "'u", "'si", "'u", "'ı", "'si", "'ı", "'i", "'i", "'ı"];         // on, yirmi, otuz, kırk, elli, altmış, yetmiş, seksen, doksan
  const ek = n % 10 ? birler[n % 10] : n % 100 ? onlar[(n % 100) / 10] : n % 1000 ? "'ü" : n % 1e6 ? "'i" : "'u"; // yüz, bin, milyon
  return window.DIL === 'en' ? String(n) : `${n}${n === 0 ? "'ı" : ek}`;
}
/**
 * Nabız Analiz tür satırındaki arıza sayısı. Analiz ilk bakımdan önceki arızaları yöntem gereği saymaz (donguDisi);
 * Arıza Defteri sayar. Fark yazılır (19 Aralık 2026 kararı): "47 arıza (2'si ilk bakımdan önce, hesaba girmedi)".
 */
function arizaSayisiMetni(t) {
  return t.donguDisi > 0 ? __('{0} arıza ({1} ilk bakımdan önce, hesaba girmedi)', [t.n, iyelikEki(t.donguDisi)]) : __('{0} arıza', [t.n]);
}

/** Ortak girişli kurum (GIRIS=site): tek site şifresi, kişi telefonda seçilir. Şef kişi bazlı bölümleri kendi PIN'iyle açar. */
const ortakGiris = () => S?.mod === 'kurum' && S?.girisModu !== 'kisi';
/** Telefonda kişi değişince şefin PIN doğrulaması kapanır (ortak telefonda sonraki kişi göremesin). */
function sefDogrulamasiniKapat() {
  if (ortakGiris()) api('/v1/sef-pin', { method: 'POST', govde: { cikis: true } }).catch(() => {});
}
/** Şef seçili ama PIN'ini girmemiş: kişi bazlı bölümler yerine PIN kutusu. */
function sefPinFormu() {
  const pin = el('input', { type: 'password', id: 'sef-pin', inputmode: 'numeric', pattern: '\\d{6,8}', maxlength: 8, autocomplete: 'current-password', required: true });
  return el('form', { class: 'grup form', onsubmit: async (ev) => {
    ev.preventDefault();
    try {
      await api('/v1/sef-pin', { method: 'POST', govde: { kisi: kisi()?.kod, pin: pin.value } });
      bildir(__('Kişi bazlı bölümler 15 dakika açık.'));
      yonlendir();
    } catch (err) { bildir(err.message, 'hata'); }
  } }, el('h2', {}, __('Kişi bazlı bölümler')),
  el('p', { class: 'ipucu' }, __('Ortak girişte telefondaki kişi seçimi yetmez: kişi bazlı bölümler (hızlı kontrol yapan kişiler, sorumlu başına iş, "Gecikme kimde") ve mühendislik yöneticisine özel işler (sorumlu atama, onay/ret, tanımlar) için kendi PIN\'ini gir. 15 dakika açık kalır; kişi değişince kapanır.')),
  el('div', { class: 'alan' }, el('label', { for: 'sef-pin' }, __('Mühendislik yöneticisi PIN\'i')), pin),
  el('button', { type: 'submit', class: 'dugme' }, __('Aç')));
}

async function ozetSayfasi(q) {
  const gun = q.get('gun') || '7';
  // Ortak girişli kurumda PIN'siz şef özeti kırılımsız ve sefPin:true ile alır (403 değil): PIN kutusu gösterilir
  const [o, so] = await Promise.all([api(`/v1/ozet?gun=${encodeURIComponent(gun)}`), api('/v1/sabah-ozeti')]);
  const pinGerekli = Boolean(o.sefPin);
  const kpi = (ad, deger, not, ek = null) => el('div', { class: 'kpi' }, el('span', {}, ad), el('strong', {}, deger), not ? el('small', {}, not) : null, ek);
  sayfa(
    el('div', { class: 'baslik-satir' }, el('h1', {}, __('TPM özeti')), el('span', { class: 'dugmeler-satir' }, el('a', { class: 'dugme kucuk', href: '#/olgunluk' }, __('7 adım')), el('a', { class: 'dugme kucuk', href: '#/qr' }, __('QR etiketleri')), el('a', { class: 'dugme kucuk', href: '#/tanimlar' }, __('Tanımlar')), S.girisModu === 'kisi' && oturumKisisi()?.rol === 'sef' ? el('a', { class: 'dugme kucuk', href: '#/pin' }, __('PIN ve iz')) : null),
      el('span', { class: 'filtreler' }, ...['1', '7', '30'].map((g) => el('a', { class: 'filtre' + (g === gun ? ' secili' : ''), 'aria-current': g === gun ? 'true' : null, href: `#/ozet?gun=${g}` }, __('{0} gün', [g]))))),
    el('div', { class: 'kpiler' },
      kpi(__('Bugün kontrol uyumu'), yuzde(o.bugunUyum.oran), __('başlamış vardiyalar')),
      kpi(__('{0} gün uyum', [o.uyumGun]), yuzde(o.uyum.oran), __('{0}/{1} kontrol', [o.uyum.yapilan, o.uyum.beklenen]) + (o.uyumGun < o.donemGun ? ` · ${__('kayıt {0} günlük', [o.uyumGun])}` : '')),
      kpi(__('Açık kırmızı'), String(o.acik.kirmizi), o.acik.durus ? __('{0} ekipman duruyor', [o.acik.durus]) : __('duran ekipman yok')),
      kpi(__('Açık beyaz'), String(o.acik.beyaz), __('operatörde')),
      kpi(__('Geciken'), String(o.acik.geciken), __('hedef tarihi geçmiş açık etiket') + (o.acik.ertelenen ? ` · ${__('{0} etiketin hedefi ertelendi', [o.acik.ertelenen])}` : '')),
      o.gonderim && (o.gonderim.bekliyor || o.gonderim.hata) ? kpi(__('Arıza Defteri kuyruğu'), __('{0} bekliyor · {1} hata', [o.gonderim.bekliyor, o.gonderim.hata]), o.gonderim.hata ? __('hatanın nedeni etiket sayfasında') : __('en eskisi {0} dk', [o.gonderim.enEskiDk]),
        kisi()?.rol === 'sef' ? el('button', { type: 'button', class: 'dugme kucuk', onclick: async (ev) => {
          ev.target.disabled = true;
          try { const r = await api('/v1/gonderim/yeniden', { method: 'POST', govde: { kisi: kisi().kod } }); bildir(__('{0} gönderim yeniden denenecek; sonuç bir dakika içinde görünür.', [r.yeniden])); } catch (err) { bildir(err.message, 'hata'); ev.target.disabled = false; }
        } }, __('Hepsini yeniden gönder')) : null) : null,
      kpi(__('Sorumlusuz kırmızı'), String(o.acik.sorumsuzKirmizi), __('atama bekliyor')),
      kpi(__('Hızlı kontrol'), String(o.hizliKontrol.adet), !o.hizliKontrol.adet ? __('madde başına 6 sn altı yok') : o.hizliKontrol.kisiler
        ? __('bakılmadan işaretlenmiş olabilir · {0}', [o.hizliKontrol.kisiler.map((x) => `${x.ad} ${x.adet}`).join(', ')]) : __('bakılmadan işaretlenmiş olabilir')),
      kpi(__('Kapanma (kırmızı)'), o.ortKapanmaSaat.kirmizi == null ? '–' : __('{0} sa', [o.ortKapanmaSaat.kirmizi.toLocaleString('tr-TR')]), __('ortalama')),
      kpi(__('Kapanma (beyaz)'), o.ortKapanmaSaat.beyaz == null ? '–' : __('{0} sa', [o.ortKapanmaSaat.beyaz.toLocaleString('tr-TR')]), __('ortalama'))),
    etiketsizKutusu(o.etiketsiz),
    el('section', { class: 'grup' }, el('h2', {}, __('Geciken etiketler')), o.gecikenler.length ? etiketListesi(o.gecikenler) : el('p', { class: 'soluk' }, __('Geciken etiket yok.'))),
    o.ertelenenler.length ? el('section', { class: 'grup' }, el('h2', {}, __('Hedefi ertelenen etiketler')), etiketListesi(o.ertelenenler)) : null,
    el('details', { class: 'grup bildirim-ac' }, el('summary', {}, __('Mühendislik yöneticisinin sabah bildirimi: {0}', [so.gonderilecek ? so.baslik : __('bugün gönderilmez')])),
      el('p', { class: 'ipucu' }, S.demo ? __('Kurulumda her sabah mühendislik yöneticisinin telefonuna bildirim olarak gider. Demoda yalnız burada görünür.') : __('Her sabah mühendislik yöneticisinin telefonuna bildirim olarak gider (BILDIRIM_URL tanımlıysa).')),
      el('div', { class: 'bildirim-onizleme' }, el('strong', {}, so.baslik), el('pre', {}, so.gonderilecek ? so.metin : __('{0} Bugün bildirim gönderilmez.', [so.metin])))),
    el('section', { class: 'grup' }, el('h2', {}, __('Bugün eksik kontroller')),
      o.bugunUyum.eksik.length ? el('ul', { class: 'liste sade' }, ...o.bugunUyum.eksik.map((x) => el('li', {}, el('a', { href: `#/e/${x.kod}` }, x.kod), ` · ${x.vardiyalar.map((v) => __('{0}. vardiya', [v])).join(', ')}`))) : el('p', { class: 'soluk' }, __('Eksik kontrol yok.'))),
    el('section', { class: 'grup' }, el('h2', {}, __('En sık sorunlu maddeler')),
      o.sikMaddeler.length ? el('ul', { class: 'liste sade' }, ...o.sikMaddeler.map((m) => el('li', {}, el('strong', {}, `${m.adet}×`), ` ${m.ekipman} · ${sorunMetni(m.metin)}`))) : el('p', { class: 'soluk' }, __('Sorunlu madde yok.'))),
    pinGerekli ? sefPinFormu() : !o.sorumluYuku ? el('p', { class: 'ipucu' }, __('Kişi bazlı bölümler (hızlı kontrol yapan kişiler, sorumlu başına iş) yalnız mühendislik yöneticisinin özetinde görünür.')) : el('section', { class: 'grup' }, el('h2', {}, __('Sorumlu başına açık iş')),
      o.sorumluYuku.length ? el('div', { class: 'tablo-kap' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, __('Sorumlu')), el('th', { class: 'sag' }, __('Açık')), el('th', { class: 'sag' }, __('Geciken')))),
        el('tbody', {}, ...o.sorumluYuku.map((x) => el('tr', {}, el('td', {}, el('a', { href: `#/etiketler?durum=acik&ek=&sorumlu=${x.kod}` }, x.ad)), el('td', { class: 'sag' }, String(x.acik)),
          el('td', { class: 'sag' }, x.geciken ? rozet('kirmizi', String(x.geciken)) : '0'))))))
        : el('p', { class: 'soluk' }, __('Atanmış açık etiket yok.'))),
    el('section', { class: 'grup' }, el('h2', {}, __('En eski açık etiketler')), o.enEskiAcik.length ? etiketListesi(o.enEskiAcik) : el('p', { class: 'soluk' }, __('Açık etiket yok.'))),
    el('section', { class: 'grup' }, el('h2', {}, __('Ekipman başına uyum')),
      el('div', { class: 'tablo-kap' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, __('Ekipman')), el('th', { class: 'sag' }, __('Yapılan')), el('th', { class: 'sag' }, __('Uyum')))),
        el('tbody', {}, ...o.ekipmanUyum.map((x) => el('tr', {}, el('td', {}, el('a', { href: `#/e/${x.kod}` }, x.kod), ` ${x.ad || ''}`), el('td', { class: 'sag' }, `${x.yapilan}/${x.beklenen}`),
          el('td', { class: 'sag' }, x.oran != null && x.oran < 0.8 ? rozet('turuncu', yuzde(x.oran)) : yuzde(x.oran)))))))),
  );
}

function qrSayfasi() {
  sayfa(
    el('div', { class: 'baslik-satir yazdirma-gizli' }, el('h1', {}, __('QR etiketleri')), el('button', { type: 'button', class: 'dugme', onclick: () => window.print() }, __('Yazdır'))),
    el('p', { class: 'ipucu yazdirma-gizli' }, __('Her kodu ekipmanın operatörün göreceği bir yerine yapıştır. Telefon kamerasıyla okutunca ekipmanın kartı açılır.')),
    el('div', { class: 'qr-izgara' }, ...S.ekipmanlar.map((e) => el('figure', { class: 'qr' },
      el('img', { src: `/v1/qr/${e.kod}.svg`, alt: __('{0} QR kodu', [e.kod]), width: 140, height: 140, loading: 'lazy' }),
      el('figcaption', {}, el('strong', {}, e.kod), el('span', {}, e.ad))))),
  );
}

function girisSayfasi() {
  if (S?.girisModu === 'kisi' || girisModuIpucu === 'kisi') return kisiGirisSayfasi();
  const sifre = el('input', { type: 'password', id: 'sifre', autocomplete: 'current-password', required: true });
  sayfa(el('h1', {}, __('Kurum girişi')), el('p', { class: 'ipucu' }, S?.demo ? __('Demo yerine kurumun gerçek alanında çalışmak için. Duruş ve arıza bildirimleri gerçek Arıza Defteri\'ne gider.') : __('Devam etmek için kurum şifresini gir.')),
    el('form', { class: 'form', onsubmit: async (ev) => {
      ev.preventDefault();
      try {
        await api('/v1/giris', { method: 'POST', govde: { sifre: sifre.value } });
        location.hash = '#/';
        await basla();
        kuyruguGonder(); // girişten önce bekleyen kayıtlar (bu kişinin) hemen gitsin; dakikalık deneme beklenmesin
      } catch (err) { bildir(err.message, 'hata'); }
    } }, el('div', { class: 'alan' }, el('label', { for: 'sifre' }, __('Şifre')), sifre), el('button', { type: 'submit', class: 'dugme birincil' }, __('Giriş'))));
}

/** Şef: kişilere PIN tanımla/yenile, son işlemleri (kim, kimin adına) gör. */
async function pinSayfasi() {
  // Yalnız kişi girişli kurulumda (GIRIS=kisi) giriş yapmış şefe açık; başkası adresi yazınca istek atılmaz, 403 beklenmez
  // (rol × ekran testi, 25 Aralık 2026: tests/yuk/rol_ekran.py)
  if (S.girisModu !== 'kisi' || oturumKisisi()?.rol !== 'sef') return sayfa(geri('#/ozet', __('Özet')), hataKutusu(__('Bu ekran yalnız mühendislik yöneticisi içindir.')));
  const [p, iz] = await Promise.all([api('/v1/pin'), api('/v1/iz')]);
  const pinli = new Map(p.kisiler.map((x) => [x.kisi, x.guncelleme]));
  const sonuc = el('p', { class: 'ipucu', role: 'status' });
  const satir = (k) => el('tr', {}, el('td', {}, k.ad), el('td', {}, k.kod), el('td', {}, ROL[k.rol]), el('td', {}, pinli.has(k.kod) ? __('var') : '—'),
    el('td', {}, el('button', { type: 'button', class: 'dugme kucuk', onclick: async () => {
      if (!confirm(__('{0} için yeni PIN üretilsin mi? Eski PIN ve açık oturumları geçersiz olur.', [k.ad]))) return;
      const r = await api('/v1/pin', { method: 'POST', govde: { kisi: k.kod } });
      sonuc.textContent = __('{0} ({1}) için yeni PIN: {2}. Yalnız şimdi gösterilir; kişiye elden ilet.', [k.ad, k.kod, r.pin]);
    } }, pinli.has(k.kod) ? __('Yenile') : __('PIN üret'))));
  sayfa(geri('#/ozet', __('Özet')), el('h1', {}, __('PIN ve işlem izi')), sonuc,
    // Telefonda (390 px) tablo sayfayı yana kaydırıyordu (tur 2, 19 Aralık 2026): kaydırma tablo kabında
    el('div', { class: 'tablo-kap' }, el('table', { class: 'tablo' }, el('thead', {}, el('tr', {}, ...[__('Kişi'), __('Kod'), __('Rol'), 'PIN', ''].map((b) => el('th', {}, b)))), el('tbody', {}, ...S.kisiler.map(satir)))),
    el('h2', {}, __('Son işlemler')),
    el('div', { class: 'tablo-kap' }, el('table', { class: 'tablo' }, el('thead', {}, el('tr', {}, ...[__('Zaman'), __('Kaydeden'), __('Kimin adına'), __('İşlem')].map((b) => el('th', {}, b)))),
      el('tbody', {}, ...iz.iz.map((r) => el('tr', {}, el('td', {}, new Date(r.zaman).toLocaleString('tr-TR', { timeZone: OrtakSaat.saatDilimi() })), el('td', {}, r.kaydeden), el('td', {}, r.adina || '—'), el('td', {}, r.islem)))))));
}

let girisModuIpucu = null;
/** GIRIS=kisi: kişi kodu + PIN. Kişi listesi girişten önce bilinmez; kod elle ya da QR/etiketten yazılır. */
function kisiGirisSayfasi() {
  const kod = el('input', { id: 'kisi-kod', autocomplete: 'username', required: true, placeholder: __('ör. K-O01'), autocapitalize: 'characters', value: depo.oku('nabiz_kisi') || '' });
  const pin = el('input', { type: 'password', id: 'pin', inputmode: 'numeric', pattern: '\\d{6,8}', autocomplete: 'current-password', required: true });
  sayfa(el('h1', {}, __('Kurum girişi')), el('p', { class: 'ipucu' }, __('Kişi kodunu ve sana verilen PIN\'i gir. Kayıtların senin adınla tutulur. PIN\'in yoksa ya da unuttuysan mühendislik yöneticisine başvur.')),
    el('form', { class: 'form', onsubmit: async (ev) => {
      ev.preventDefault();
      try {
        const r = await api('/v1/giris', { method: 'POST', govde: { kisi: kod.value.trim().toUpperCase(), pin: pin.value } });
        depo.yaz('nabiz_kisi', r.kisi);
        location.hash = '#/';
        await basla();
        kuyruguGonder(); // girişten önce bekleyen kayıtlar (bu kişinin) hemen gitsin; dakikalık deneme beklenmesin
      } catch (err) { bildir(err.message, 'hata'); }
    } }, el('div', { class: 'alan' }, el('label', { for: 'kisi-kod' }, __('Kişi kodu')), kod),
    el('div', { class: 'alan' }, el('label', { for: 'pin' }, 'PIN'), pin),
    el('button', { type: 'submit', class: 'dugme birincil' }, __('Giriş'))));
}

// --- yönlendirme ---------------------------------------------------------------------------------
/** Dosya okunamadıysa ortak paketin hata kodu → arayüz dilinde ileti. */
const dosyaHatasi = (err) => ({
  bos: __('Dosya boş.'), xlsx: __('Bu bir Excel çalışma kitabı (.xlsx). Excel\'de "CSV UTF-8" olarak kaydedip onu seç.'),
  xls: __('Eski Excel dosyası (.xls) okunmuyor. Excel\'de "CSV UTF-8" olarak kaydedip onu seç.'),
  'metin-degil': __('Dosya CSV değil ya da bozuk.'), kodlama: __('Dosya CSV değil ya da bozuk.'),
}[err.kod] ?? err.message);

/**
 * Tanımlar (17 Aralık 2026 kör testi): kontrol maddeleri şefçe düzenlenir ve Excel'den (CSV) alınır. Ekipman, arıza
 * türü ve kişiler Arıza Defteri'nden gelir (tek kaynak); burada yalnız gösterilir.
 */
let iceKalan = null; // son dosyadan alınmayan satırlar: sayfa yeniden çizilince bir kez gösterilir
async function tanimlarSayfasi(q) {
  const v = await api('/v1/tanimlar');
  const k = kisi();
  const sef = k?.rol === 'sef';
  const tipler = Object.keys(v.tipler);
  const tip = tipler.includes(q.get('tip')) ? q.get('tip') : tipler[0];
  const turler = v.arizaTurleri.filter((t) => t.tip === tip);
  let liste = (v.kontrolListeleri[tip] || []).map((m) => ({ ...m }));
  const ilkHal = new Map(liste.map((m) => [m.kod, { ...m }])); // ekran açılırkenki maddeler
  const satirlarYeri = el('ol', { class: 'liste tanim-liste' });
  const pasifYeri = el('div', {});
  const ciz = () => {
    satirlarYeri.replaceChildren(...liste.map((m, i) => m.pasif ? null : el('li', { class: 'tanim-satir' },
      el('textarea', { rows: 2, maxlength: 160, 'aria-label': __('Madde {0}', [i + 1]), disabled: !sef, oninput: (ev) => { m.metin = ev.target.value; } }, __d(m.metin)),
      el('div', { class: 'satir-alanlar' },
        el('select', { 'aria-label': __('Renk'), disabled: !sef || m.emniyet, onchange: (ev) => { m.renk = ev.target.value; } },
          el('option', { value: 'kirmizi', selected: m.renk === 'kirmizi' }, __('Kırmızı')), el('option', { value: 'beyaz', selected: m.renk === 'beyaz' }, __('Beyaz'))),
        el('select', { 'aria-label': __('Arıza türü'), disabled: !sef, onchange: (ev) => { m.tur = ev.target.value || null; } },
          el('option', { value: '' }, __('Arıza türü yok')), ...turler.map((t) => el('option', { value: t.kod, selected: t.kod === m.tur }, `${t.kod} · ${__d(t.ad)}`))),
        el('label', { class: 'onay notr' }, el('input', { type: 'checkbox', checked: !!m.emniyet, disabled: !sef, onchange: (ev) => { m.emniyet = ev.target.checked; if (m.emniyet) m.renk = 'kirmizi'; ciz(); } }), el('span', {}, __('Emniyet'))),
        sef ? el('button', { type: 'button', class: 'dugme kucuk', onclick: () => { if (m.kod && v.kontrolListeleri[tip].some((x) => x.kod === m.kod)) m.pasif = true; else liste.splice(i, 1); ciz(); } }, __('Kaldır')) : null))));
    const pasifler = liste.filter((m) => m.pasif);
    pasifYeri.replaceChildren(pasifler.length ? el('details', {}, el('summary', {}, __('Kaldırılan maddeler ({0})', [pasifler.length])),
      el('p', { class: 'soluk' }, __('Kaldırılan madde silinmez: eski kontrol ve etiketler metnini göstermeye devam eder, yeni kontrolde sorulmaz.')),
      el('ul', { class: 'liste sade' }, ...pasifler.map((m) => el('li', {}, __d(m.metin), ' ', sef ? el('button', { type: 'button', class: 'metin-dugme', onclick: () => { delete m.pasif; ciz(); } }, __('Geri al')) : null)))) : '');
  };
  ciz();
  const kaydet = async () => {
    const kk = kisiZorunlu();
    if (!kk) return;
    try {
      const d = await api('/v1/tanimlar/kontrol', { method: 'POST', govde: { kisi: kk.kod, tip, // Dokunulmayan alan gönderilmez, sunucudaki kalır: ekran açıkken başkasının değiştirdiği metni, rengi, türü ya da emniyet işaretini bu kayıt geri almasın
        liste: liste.map(({ kod, metin, renk, tur, emniyet, pasif }) => {
          const e = ilkHal.get(kod), g = { metin, renk, tur: tur || null, emniyet: !!emniyet, pasif: !!pasif };
          return !e ? { kod, ...g } : { kod, ...(metin !== e.metin ? { metin } : {}), ...(renk !== e.renk ? { renk } : {}), ...(g.tur !== (e.tur || null) ? { tur: g.tur } : {}), ...(g.emniyet !== !!e.emniyet ? { emniyet: g.emniyet } : {}), ...(g.pasif !== !!e.pasif ? { pasif: g.pasif } : {}) };
        }) } });
      // Bu ekran açıkken başka biri madde eklediyse kaldırılmaz: aktif kalır ve söylenir (kaldırmak için "Kaldır")
      const acik = (d.kapanacak?.maddeler ?? []).map((m) => __d(m.metin));
      bildir(acik.length ? __('Kontrol listesi kaydedildi. Bu ekranda görünmeyen {0} madde aktif bırakıldı: {1}', [acik.length, acik.join('; ')]) : __('Kontrol listesi kaydedildi; yeni kontroller bu listeyle yapılır.'));
      S = await baslangicOku();
      tanimlarSayfasi(q);
    } catch (err) { bildir(err.message, 'hata'); }
  };
  // Excel'den al: önce dene (özet), sonra uygula
  const dosya = el('input', { type: 'file', accept: '.csv,text/csv', hidden: true });
  const iceSonuc = el('div', {}, iceKalan);
  iceKalan = null;
  dosya.addEventListener('change', async () => {
    const f = dosya.files[0];
    if (!f) return;
    const kk = kisiZorunlu();
    if (!kk) return;
    dosya.value = '';
    let satirMetni;
    const sorunListesi = (l) => el('ul', {}, ...l.slice(0, 20).map((x) => el('li', {}, satirMetni(x))), l.length > 20 ? el('li', {}, __('… ve {0} satır daha', [l.length - 20])) : null);
    try {
      // Bayt olarak okunur: Türkçe Excel'in CSV'si Windows-1254'tür, File.text() Türkçe harfleri bozardı (ortak paket çözer).
      const { metinCoz, kapanacakMetni, kodMetni, uyariMetni } = await import('./ice-aktarma.js');
      satirMetni = (x) => __('{0}. satır: {1}', [x.satir, kodMetni(x.neden, window.DIL)]);
      const { metin } = metinCoz(new Uint8Array(await f.arrayBuffer()));
      const d = await api('/v1/tanimlar/kontrol/ice', { method: 'POST', govde: { kisi: kk.kod, csv: metin, dene: true } });
      // Dosyada olmayan aktif maddeler tek tek gösterilir; kutu işaretlenmezse hiçbiri pasife alınmaz
      const kap = d.kapanacak, onay = el('input', { type: 'checkbox', id: 'kapat-onay' }), emniyetOnay = el('input', { type: 'checkbox', id: 'emniyet-onay' });
      const maddeListesi = (l) => el('ul', {}, ...l.map((m) => el('li', {}, `${__d(v.tipler[m.tip].ad)}: ${__d(m.metin)}`)));
      const SUTUN = { renk: __('Renk'), emniyet: __('Emniyet'), tur: __('Arıza türü'), durum: __('Durum') }, eksik = d.eksikSutun.sutunlar.map((x) => SUTUN[x]).join(', ');
      iceSonuc.replaceChildren(el('div', { class: 'uyari-kutu', role: 'status' },
        el('p', {}, __('Dosya okundu. Uygularsan bu tiplerin listesi dosyadakiyle değişir (dosyada olmayan tipler aynı kalır):')),
        el('ul', {}, ...d.ozet.map((x) => el('li', {}, __('{0}: {1} aktif madde{2}', [__d(v.tipler[x.tip].ad), x.aktif, x.pasif ? __(', {0} pasif', [x.pasif]) : ''])))),
        ...d.uyarilar.map((u) => el('p', {}, u.kod === 'alan-dolduruldu' ? __('{0} satırın sonu eksik (ilki {1}. satır), boş sayıldı: satır yarıda kesilmiş olabilir.', [u.sayi, u.ilk]) : uyariMetni(u, window.DIL))),
        d.yakinAdlar.length ? el('div', { id: 'yakin-adlar' }, el('p', {}, __('Harfi farklı yazılmış ad kayıtlı olanla aynı sayıldı; değilse kodu yazılmalı:')), el('ul', {}, ...d.yakinAdlar.map((x) => el('li', {}, `${x.yazilan} → ${x.eslesen}`)))) : null,
        eksik ? el('p', {}, __('Dosyada olmayan sütun: {0}. Var olan maddelerde bunlar değişmez.', [eksik]), d.eksikSutun.yeniVar ? ` ${__('Yeni maddeler beyaz, emniyet işaretsiz ve arıza türsüz eklenir.')}` : '') : null,
        d.pasifKalan.length ? el('div', {}, el('p', {}, __('{0} madde kaldırılmış durumda; Durum sütunu olmadığı için öyle kalır:', [d.pasifKalan.length])), maddeListesi(d.pasifKalan)) : null,
        d.emniyetKalkan.length ? el('div', { id: 'emniyet-kalkan' }, el('p', {}, __('{0} maddenin emniyet işareti kalkacak (dosyada "hayır" yazıyor):', [d.emniyetKalkan.length])), maddeListesi(d.emniyetKalkan)) : null,
        d.emniyetSoru.length ? el('div', { id: 'emniyet-soru' }, el('p', {}, __('{0} emniyet maddesinin Emniyet hücresi boş:', [d.emniyetSoru.length])), maddeListesi(d.emniyetSoru),
          el('label', {}, emniyetOnay, ' ', __('Bu {0} maddenin emniyet işareti kalksın (işaretlenmezse kalır)', [d.emniyetSoru.length]))) : null,
        d.kodFarkli.length ? el('p', {}, __('{0} maddenin dosyadaki kodu farklı ama metni aynı: mevcut madde güncellenir, eski kodu korunur.', [d.kodFarkli.length])) : null,
        d.engel ? el('div', { id: 'alinmayanlar' }, el('p', {}, __('Alınamayan ya da kuşkulu satır var; bu satırlar alınmaz ve dosya düzeltilene kadar hiçbir madde kapatılmaz. Öteki satırlar uygulanabilir:')), sorunListesi(d.engel.satirlar)) : null,
        kap.sayi && !d.engel ? el('div', { id: 'kapanacaklar' }, el('p', {}, kapanacakMetni(kap, window.DIL)),
          maddeListesi(kap.maddeler),
          el('label', {}, onay, ' ', __('Bu {0} maddeyi pasife al (işaretlenmezse aktif kalır)', [kap.sayi]))) : null,
        el('div', { class: 'dugmeler' }, el('button', { type: 'button', class: 'dugme birincil', onclick: async () => {
          try {
            const r = await api('/v1/tanimlar/kontrol/ice', { method: 'POST', govde: { kisi: kk.kod, csv: metin, kapatOnay: onay.checked ? kap.kapanacak : [], emniyetOnay: emniyetOnay.checked ? d.emniyetSoru.map((m) => m.anahtar) : [] } });
            const kalan = r.kapanacak.sayi - r.kapanacak.kapat.length;
            bildir(kalan && !r.engel ? __('Excel\'den alınan liste uygulandı; onaylanmayan {0} madde aktif kaldı.', [kalan]) : __('Excel\'den alınan liste uygulandı.'));
            // Alınmayan satırların listesi uygulandıktan sonra da ekranda kalır
            iceKalan = r.engel ? el('div', { class: 'uyari-kutu', role: 'status', id: 'alinmayan-kaldi' }, el('p', {}, __('Dosyanın alınmayan satırları:')), sorunListesi(r.engel.satirlar)) : null;
            S = await baslangicOku();
            tanimlarSayfasi(q);
          } catch (err) { bildir(err.message, 'hata'); }
        } }, __('Uygula')), el('button', { type: 'button', class: 'dugme', onclick: () => iceSonuc.replaceChildren() }, __('Vazgeç')))));
    } catch (err) { iceSonuc.replaceChildren(el('div', { class: 'uyari-kutu', role: 'alert' }, el('p', {}, __('Dosyada hata var, hiçbir şey değişmedi:')), el('p', {}, err.engel ? __('Dosyadan alınabilen satır yok. Hiçbir şey değişmedi.') : dosyaHatasi(err)),
      err.engel ? sorunListesi(err.engel.satirlar) : null)); }
  });
  const tablo = (basliklar, satirlar) => el('div', { class: 'tablo-kap' }, el('table', { class: 'tablo' }, el('thead', {}, el('tr', {}, ...basliklar.map((b) => el('th', {}, b)))),
    el('tbody', {}, ...satirlar.map((r) => el('tr', {}, ...r.map((x) => el('td', {}, x ?? '')))))));
  sayfa(
    geri('#/ozet', __('Özet')),
    el('h1', {}, __('Tanımlar')),
    el('section', { class: 'grup' }, el('h2', {}, __('Vardiya kontrol listeleri')),
      el('p', { class: 'ipucu' }, sef ? __('Her ekipman tipinin vardiya başı kontrol maddeleri. Az madde: kontrol 1-2 dakikada bitmeli. Emniyet maddesi kırmızıdır; sorun varsa ekipman kullanılmaz.')
        : __('Listeyi mühendislik yöneticisi değiştirir. Kişi seçimini mühendislik yöneticisi yaparak düzenleyebilirsin.')),
      el('span', { class: 'filtreler' }, ...tipler.map((t) => el('a', { class: 'filtre' + (t === tip ? ' secili' : ''), 'aria-current': t === tip ? 'true' : null, href: `#/tanimlar?tip=${t}` }, __d(v.tipler[t].ad)))),
      v.ozel.includes(tip) ? el('p', { class: 'soluk' }, __('Bu liste bu alanda değiştirildi.')) : el('p', { class: 'soluk' }, __('Hazır liste kullanılıyor.')),
      v.tursuz?.[tip] ? el('p', { class: 'uyari-kutu', role: 'status' }, __('{0} maddenin arıza türü bu kurumda tanımlı değil: {1}. Türünü seçip kaydet; seçilmezse ekipmanı durduran etikette tür her seferinde sorulur.', [v.tursuz[tip].length, v.tursuz[tip].map((kod) => __d(liste.find((m) => m.kod === kod)?.metin ?? kod)).join('; ')])) : null,
      satirlarYeri, pasifYeri,
      sef ? el('div', { class: 'dugmeler' },
        el('button', { type: 'button', class: 'dugme', onclick: () => { liste.push({ metin: '', renk: 'beyaz', tur: null }); ciz(); satirlarYeri.querySelector('li:last-child textarea')?.focus(); } }, __('Madde ekle')),
        el('button', { type: 'button', class: 'dugme birincil', onclick: kaydet }, __('Kaydet')),
        v.ozel.includes(tip) ? el('button', { type: 'button', class: 'dugme', onclick: async () => {
          const kk = kisiZorunlu(); if (!kk) return;
          try {
            // Hazır listede olmayan aktif maddeler tek tek gösterilir; onaylanmadan hiçbir şey değişmez
            const { kapanacak: kap, emniyetSoru } = await api('/v1/tanimlar/kontrol/varsayilan', { method: 'POST', govde: { kisi: kk.kod, tip, dene: true } });
            const satir = (l) => l.map((m) => `• ${__d(m.metin)}`);
            const soru = [...(kap.sayi ? [__('Hazır listede olmayan {0} madde kaldırılacak:', [kap.sayi]), ...satir(kap.maddeler)] : []), ...(emniyetSoru.length ? [__('{0} maddenin emniyet işareti kalkacak:', [emniyetSoru.length]), ...satir(emniyetSoru)] : [])];
            if (soru.length && !confirm(soru.join('\n'))) return;
            await api('/v1/tanimlar/kontrol/varsayilan', { method: 'POST', govde: { kisi: kk.kod, tip, kapatOnay: kap.kapanacak, emniyetOnay: emniyetSoru.map((m) => m.anahtar) } }); S = await baslangicOku(); bildir(__('Hazır listeye dönüldü.')); tanimlarSayfasi(q); } catch (err) { bildir(err.message, 'hata'); }
        } }, __('Hazır listeye dön')) : null) : null),
    el('section', { class: 'grup' }, el('h2', {}, __('Excel ile')),
      el('p', { class: 'ipucu' }, __('Bütün listeleri Excel\'e aktar (CSV), Excel\'de düzenle, "CSV UTF-8" olarak kaydedip geri al. Sütunlar: Tip, Kod, Madde, Renk, Emniyet, Arıza türü, Durum. Kod boşsa aynı metinli madde aranır, yoksa yeni madde eklenir. Dosyada olmayan sütun var olan maddeyi değiştirmez.')),
      el('div', { class: 'dugmeler' }, el('a', { class: 'dugme kucuk', href: csvAdresi('/v1/disa/kontrol-listeleri.csv?'), download: '' }, __('Excel\'e aktar (CSV)')),
        sef ? [el('button', { type: 'button', class: 'dugme kucuk', onclick: () => dosya.click() }, __('Excel\'den al (CSV)')), dosya] : null),
      iceSonuc),
    el('section', { class: 'grup' }, el('h2', {}, __('Ekipman, arıza türleri ve kişiler')),
      el('p', { class: 'ipucu' }, __('Bu listeler Arıza Defteri\'nden gelir; Nabız ve Nabız Analiz aynı listeyi kullanır. Ekleme, ad düzeltme ve pasife alma Arıza Defteri\'nin Tanımlar ekranında yapılır; Nabız değişikliği en geç bir saatte alır.')),
      S.demo ? el('p', {}, el('a', { class: 'dugme kucuk', href: 'https://ariza.ysfdurak.com/tanimlar.html', rel: 'noopener' }, __('Arıza Defteri → Tanımlar'))) : null,
      el('details', {}, el('summary', {}, __('Ekipmanlar ({0})', [v.ekipmanlar.filter((x) => !x.pasif).length])), tablo([__('Kod'), __('Ekipman'), __('Tip'), __('Bölge')], v.ekipmanlar.map((e) => [e.kod, pasifAd(__d(e.ad), e), __d(v.tipler[e.tip]?.ad || e.tip), e.bolge ? __d(e.bolge) : '']))),
      el('details', {}, el('summary', {}, __('Arıza ve duruş türleri ({0})', [v.arizaTurleri.filter((x) => !x.pasif).length])), tablo([__('Kod'), __('Tür'), __('Tip'), __('Kayıp')], v.arizaTurleri.map((t) => [t.kod, pasifAd(__d(t.ad), t), __d(v.tipler[t.tip]?.ad || t.tip), KAYIP_AD[t.kayip] || t.kayip]))),
      el('details', {}, el('summary', {}, __('Kişiler ({0})', [v.kisiler.filter((x) => !x.pasif).length])), tablo([__('Kod'), __('Ad'), __('Rol'), __('Vardiya')], v.kisiler.map((x) => [x.kod, pasifAd(x.ad, x), ROL[x.rol] || x.rol, String(x.vardiya ?? '')])))),
  );
}

async function yonlendir() {
  yonlendir.no = (yonlendir.no || 0) + 1;
  const [yol, sorgu = ''] = location.hash.replace(/^#/, '').split('?');
  const q = new URLSearchParams(sorgu);
  const p = (yol || '/').split('/').filter(Boolean);
  olc('ekran', p[0] || 'ekipman');
  const sekme = p[0] === 'etiketler' || p[0] === 'etiket' ? 'etiketler' : ['ozet', 'qr', 'olgunluk', 'tanimlar'].includes(p[0]) ? 'ozet' : p[0] === 'kayip' || p[0] === 'a3' || p[0] === 'oee' ? 'kayip' : p[0] === 'analiz' || p[0] === 'bakim' ? 'bakim' : 'ekipman';
  document.querySelectorAll('.sekmeler a').forEach((a) => (a.dataset.sekme === sekme ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (p[0] === 'giris') return girisSayfasi();
  if (!S) return;
  try {
    if (!p.length) await ekipmanSayfasi();
    else if (p[0] === 'e' && p[1]) await kartSayfasi(p[1]);
    else if (p[0] === 'kontrol' && p[1]) await kontrolSayfasi(p[1]);
    else if (p[0] === 'etiket-ac' && p[1]) etiketAcSayfasi(p[1], q);
    else if (p[0] === 'etiket' && p[1]) await etiketSayfasi(p[1]);
    else if (p[0] === 'etiketler') await etiketlerSayfasi(q);
    else if (p[0] === 'ozet') await ozetSayfasi(q);
    else if (p[0] === 'qr') qrSayfasi();
    else if (p[0] === 'pin') await pinSayfasi();
    else if (p[0] === 'durus' && p[1]) durusSayfasi(p[1], q.get('planli') === '1');
    else if (p[0] === 'kayip') await kayipSayfasi(q);
    else if (p[0] === 'oee' && p[1]) await oeeEkipmanSayfasi(p[1], q);
    else if (p[0] === 'analiz' || p[0] === 'bakim') await analizSayfasi(); // eski adres (#/analiz) bozulmasın
    else if (p[0] === 'olgunluk') await olgunlukSayfasi();
    else if (p[0] === 'a3' && p[1]) await a3Sayfasi(p[1]);
    else if (p[0] === 'tanimlar') await tanimlarSayfasi(q);
    else sayfa(hataKutusu(__('Sayfa bulunamadı.')), el('a', { href: '#/' }, __('Ekipman listesine dön')));
  } catch (err) {
    sayfa(hataKutusu(err.message || __('Bir hata oluştu.')), el('a', { href: '#/' }, __('Ekipman listesine dön')));
  }
}

/** /v1/baslangic: kurumda oturum yoksa sunucu 200 ve giris:true döner (konsola 401 düşmez); arayüz bunu eskisi gibi
 *  "giriş gerekli" hatasına çevirir, giriş ekranını açan dallar değişmez. */
async function baslangicOku(ayar) {
  const v = await api('/v1/baslangic', ayar);
  if (v?.giris) { const h = new Error(__('Giriş gerekli.')); h.kod = 'giris'; h.durum = 401; h.girisModu = v.girisModu; throw h; }
  return v;
}

async function basla() {
  // Açılıştaki ilk istek app.js inerken başladı (i18n-yukle.js); yalnız bir kez kullanılır, girişten sonraki basla() yeniden ister
  const erken = window.NABIZ_BASLANGIC;
  window.NABIZ_BASLANGIC = null;
  try {
    S = await baslangicOku({ ekransiz: true, istek: erken });
  } catch (err) {
    if (err.kod === 'giris') { $('giris-baglanti').classList.add('gizli'); girisModuIpucu = err.girisModu || null; return girisSayfasi(); }
    return sayfa(hataKutusu(err.message));
  }
  const serit = $('demo-serit');
  serit.classList.toggle('gizli', !S.demo);
  if (S.demo) serit.textContent = __('Deneme alanı: kayıtların yalnız sana görünür, 72 saatte silinir. Veriler sentetik.');
  $('giris-baglanti').classList.toggle('gizli', !(S.demo && S.girisVar));
  kisiDugmesi();
  bekleyenSerit(); // oturum kişisi artık belli: başka kişinin bekleyen kaydı şeritte ayrı söylenir
  if (!kisi()) kisiSec();
  await yonlendir();
}

$('kisi-dugme').addEventListener('click', () => S && kisiSec());
window.addEventListener('hashchange', () => { if ($('bildirim').classList.contains('hata')) bildirimKapat(); yonlendir(); });
$('bildirim').addEventListener('click', bildirimKapat);
window.addEventListener('online', kuyruguGonder);
setInterval(() => { if (kuyruk.oku().length) kuyruguGonder(); }, 60_000);
bekleyenSerit();
basla().then(kuyruguGonder);

// Sayı alanı odaktayken sayfa kaydırılırsa tarayıcı değeri değiştirir; kullanıcı fark etmeden başka sayı kaydedilirdi.
OrtakArayuz.sayiAlaniKoru();

// Gizlilik bağlantısı (Aralık 2026): yalnız canlı demoda (*.ysfdurak.com) görünür; ölçüm de yalnız orada yapılır.
// Kurum kurulumunda görünmez: kurumun çalışanı ölçülmez, aydınlatmayı kurum kendisi yapar.
(() => { const g = document.getElementById('gizlilik-baglanti'); if (g && /(^|\.)ysfdurak\.com$/.test(location.hostname)) g.hidden = false; })();
