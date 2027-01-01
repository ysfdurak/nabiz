// İş kuralları: vardiya, yetki, kontrol uyumu. Saf fonksiyonlar; web, MCP ve testler aynı kodu kullanır.
import '../../server/i18n.js';
import { gunEkle } from './zaman.js';
import { VARDIYALAR, calismaGunu, sonrakiVardiya, vardiyaBasi, vardiyaBul as vardiyaBulHam } from './vardiya.js';

export const RENKLER = { kirmizi: __n('Kırmızı etiket (bakım ekibi)'), beyaz: __n('Beyaz etiket (operatör)') };

/*
 * Rol anahtarı "sef" teknik bakımın mühendislik yöneticisidir (karar 19 Aralık 2026; önceden vardiya amirleriydi, vardiya
 * amiri idari hattadır). Gece kırmızı etiketi vardiyadaki teknisyen çağrıyla üstlenir; onay sabah mühendislik yöneticisinde.
 */
/** Vardiya saatleri Arıza Defteri'nin Tanımlar'ından gelir (vardiya.js); varsayılan 08-16-24. */
export { vardiyaBasi };
/** Anın vardiyası. Vardiya dışında (kapalı saat) no 0'dır: kontrol yine kaydedilir, hiçbir vardiyanın uyumuna sayılmaz. */
export const vardiyaBul = (ms) => { const v = vardiyaBulHam(ms); return { gun: v.gun, no: v.no ?? 0 }; };

/** Vardiya başından en çok kaç dakika önce başlayan kontrol sonraki vardiyanın devir kontrolü sayılabilir. */
export const DEVIR_ERKEN_DK = 15;

/**
 * Kontrolün yazılacağı vardiya (ön test kararı, 18 Aralık 2026). Vardiya, kontrolün başladığı saatten bulunur; ama
 * sonraki vardiyanın başlangıcından en çok 15 dk önce başlayan kontrol, kişinin kendi vardiyası o sonraki vardiyaysa
 * sonraki vardiyaya yazılır: 07:50'de gelip devir kontrolüne başlayan 1. vardiya operatörünün kontrolü 3. vardiyaya
 * düşüyor, 08:05'te ekipman 1. vardiya için "kontrol yok" görünüyordu. Kişinin vardiyası başkaysa (gece operatörü
 * çıkmadan son turunu yapıyor) saat neyse o.
 * @param {number} ms kontrolün başlangıcı
 * @param {number|undefined} kisiVardiya kişinin vardiyası (1, 2, 3)
 */
export function kontrolVardiyasi(ms, kisiVardiya) {
  const v = vardiyaBul(ms);
  const s = sonrakiVardiya(ms);
  // Vardiya dışında (kapalı saatte) başlayan kontrol, az sonra başlayacak vardiyanındır
  const yakin = s && s.bas - ms <= DEVIR_ERKEN_DK * 60_000 && (!v.no || kisiVardiya === s.no);
  return yakin ? { gun: s.gun, no: s.no } : v;
}


/**
 * Kim ne yapabilir? Rol, Arıza Defteri'nin kişi listesinden gelir.
 *   kontrol ve etiket açma: herkes
 *   etiket kapatma: mühendislik yöneticisi her zaman; sorumlusu atanmışsa yalnız sorumlu (17 Aralık 2026 kör testi: başkasına atanmış işi
 *     başka bir teknisyen kapatabiliyordu); atanmamışsa kırmızıyı teknisyen, beyazı açan operatör ya da teknisyen
 *   sorumlu atama ve hedef tarih değiştirme: teknisyen ve mühendislik yöneticisi; ayrıntısı atamaYetkisi (18 Aralık 2026 kararı)
 *   arıza duruşunu bitirme: teknisyen ve mühendislik yöneticisi (ayar, küçük duruş gibi diğer duruşları ekipmanı yeniden çalıştıran operatör de bitirir)
 */
export function yetkiliMi(kisi, eylem, etiket = null) {
  if (!kisi) return false;
  if (eylem === 'kontrol' || eylem === 'etiket_ac') return ['operator', 'teknisyen', 'sef'].includes(kisi.rol);
  if (eylem === 'etiket_kapat') {
    if (kisi.rol === 'sef') return true;
    if (etiket?.sorumlu) return kisi.kod === etiket.sorumlu;
    if (etiket?.renk === 'beyaz') return kisi.rol === 'teknisyen' || (kisi.rol === 'operator' && kisi.kod === etiket.kisi);
    return kisi.rol === 'teknisyen';
  }
  if (eylem === 'planli_bakim') return ['teknisyen', 'sef'].includes(kisi.rol);
  if (eylem === 'durus_bitir') return etiket?.kayip === 'ariza' ? ['teknisyen', 'sef'].includes(kisi.rol) : ['operator', 'teknisyen', 'sef'].includes(kisi.rol);
  if (eylem === 'etiket_ata') return ['teknisyen', 'sef'].includes(kisi.rol);
  if (eylem === 'tanim' || eylem === 'gonderim_kisi') return kisi.rol === 'sef';
  return false;
}

/**
 * Sorumlu ve hedef değişikliği kimin işi? (Ön test kararı, 18 Aralık 2026: Pusula kararının etikete uygulanışı.)
 *   şef                 : her zaman (işi dağıtan odur)
 *   atanmış etiket      : yalnız mevcut sorumlu (işi bırakır ya da devreder); başka teknisyen "kendine atayıp kapatma" ile
 *                         sorumlunun işini alamaz (ön testte iki adımda aşılıyordu)
 *   sorumlusuz etiket   : teknisyen yalnız kendini sorumlu yapar (üstlenme); başkasına vermek şefin işidir
 *   hedef tarih         : atanmışsa şef ya da sorumlu, sorumlusuzsa teknisyen ya da şef (başkasının işini erteleyemez)
 * @returns {null|'rol'|'sorumlu'|'kendine'} null: yetkili; değilse nedeni
 */
export function atamaYetkisi(kisi, etiket, { sorumluDegisir = false, yeniSorumlu = null } = {}) {
  if (!yetkiliMi(kisi, 'etiket_ata', etiket)) return 'rol';
  if (kisi.rol === 'sef') return null;
  if (etiket?.sorumlu) return kisi.kod === etiket.sorumlu ? null : 'sorumlu';
  if (sorumluDegisir && yeniSorumlu !== kisi.kod) return 'kendine';
  return null;
}

/**
 * Etiketin sorumlusu olabilir mi? Kırmızı etiketi bakım ekibi (teknisyen) giderir; beyazı herkes (operatör kendisi giderir).
 * Şef sorumlu yapılmaz: mühendislik yöneticisi işi dağıtır, kendisi gidermez.
 */
export const sorumluOlabilirMi = (kisi, renk) => !!kisi && (renk === 'kirmizi' ? kisi.rol === 'teknisyen' : ['operator', 'teknisyen'].includes(kisi.rol));

/**
 * Hedef tarih verilmezse: emniyet maddesi aynı gün, ekipmanı durduran kırmızı ertesi gün, diğer kırmızı 3 gün,
 * beyaz 7 gün içinde kapanmalı.
 */
export const HEDEF_GUN = { emniyet: 0, durus: 1, kirmizi: 3, beyaz: 7 };
export const varsayilanHedef = (renk, durus, acilisGunu, emniyet = false) =>
  gunEkle(acilisGunu, emniyet ? HEDEF_GUN.emniyet : durus ? HEDEF_GUN.durus : HEDEF_GUN[renk]);

/**
 * Hızlı kontrol: madde başına 6 saniyenin altında bitmiş kontrol (5 maddelik liste 30 sn). Freni denemek, ekipmanın
 * etrafında dönmek bundan uzun sürer; bu kadar hızlı biten kontrol büyük olasılıkla bakılmadan işaretlenmiştir
 * ("kâğıt doldurma"). Ceza değil, mühendislik yöneticisinin konuşma konusu.
 */
export const HIZLI_SN_MADDE = 6;
export const enAzKontrolMs = (maddeSayisi) => maddeSayisi * HIZLI_SN_MADDE * 1000;
export const hizliKontrolMu = (k, maddeSayisi) => k.bitis - k.baslangic < enAzKontrolMs(maddeSayisi);

/** Açık etiketin hedef günü geçtiyse gecikmiştir (hedef günü içinde kapanan gecikmiş sayılmaz). */
export const geciktiMi = (etiket, bugun) => etiket.durum === 'acik' && !!etiket.hedef && etiket.hedef < bugun;

/**
 * Kontrol uyumu: beklenen (ekipman × vardiya) çiftlerinden kaçında kontrol yapıldı?
 * Beklenen: ekipmanın çalıştığı vardiyalar, verilen günlerde, şimdiye kadar başlamış olanlar.
 * @param {Array<{ekipman: string, gun: string, vardiya: number}>} kontroller
 * @param {Array<{kod: string, tip: string}>} ekipmanlar
 * @param {Record<string, {vardiyalar: number[]}>} tipler
 */
export function kontrolUyumu(kontroller, ekipmanlar, tipler, { bugun, simdi, gunSayisi = 1 }) {
  const yapilan = new Set(kontroller.map((k) => `${k.ekipman}|${k.gun}|${k.vardiya}`));
  const satirlar = ekipmanlar.map((e) => ({ kod: e.kod, beklenen: 0, yapilan: 0, eksik: [] }));
  for (let i = 0; i < gunSayisi; i++) {
    const gun = gunEkle(bugun, -i);
    if (!calismaGunu(gun)) continue; // pazar ya da tatil: kontrol beklenmez
    for (const s of satirlar) {
      const e = ekipmanlar.find((x) => x.kod === s.kod);
      for (const v of tipler[e.tip]?.vardiyalar || []) {
        if (!(vardiyaBasi(gun, v) <= simdi)) continue; // henüz başlamadı ya da böyle bir vardiya yok
        s.beklenen++;
        if (yapilan.has(`${e.kod}|${gun}|${v}`)) s.yapilan++;
        else if (i === 0) s.eksik.push(v);
      }
    }
  }
  const beklenen = satirlar.reduce((t, s) => t + s.beklenen, 0);
  const yapilanToplam = satirlar.reduce((t, s) => t + s.yapilan, 0);
  // Oran yuvarlanmadan döner: 19/21 önce 0,905'e, sonra %91'e yuvarlanıyordu (doğrusu %90). Yuvarlama yalnız gösterimde.
  return { oran: beklenen ? yapilanToplam / beklenen : null, beklenen, yapilan: yapilanToplam, ekipmanlar: satirlar };
}

/** Bu vardiyada bu ekipmanın kontrolü yapıldı mı? */
export const buVardiyaKontrolu = (kontroller, ekipman, simdi) => {
  const v = vardiyaBul(simdi);
  return kontroller.find((k) => k.ekipman === ekipman && k.gun === v.gun && k.vardiya === v.no) || null;
};

/**
 * Kontrolde "Sorun var" denmiş ama etiketi açılmamış maddeler (tek ekipman). Etiket açılmadan çıkılan sorun kaybolmasın.
 *   emniyet maddesi : 7 gün boyunca izlenir; yalnız etiketle ya da teknisyen/mühendislik yöneticisinin "Tamam" dediği kontrolle kalkar. Operatörün
 *                     sonraki kontrolü silmez (kırmızı etiketi de yalnız teknisyen ve mühendislik yöneticisi kapatır).
 *   diğer maddeler  : yalnız bu vardiyanın kontrolü; sonraki "Tamam" kaldırır.
 * @param {object[]} kontroller  ekipmanın kontrolleri (sonuc maddeleriyle)
 * @param {object[]} etiketler   ekipmanın etiketleri (açık ve kapalı)
 * @param {object[]} liste       ekipman tipinin kontrol listesi
 * @param {(kod: string) => ({rol: string}|undefined)} kisiBul
 */
export const EMNIYET_IZLEME_GUN = 7;
export function etiketsizSorunlar({ kontroller, etiketler, liste, kisiBul, simdi }) {
  const v = vardiyaBul(simdi);
  const acik = new Map();
  for (const k of [...kontroller].sort((a, b) => a.bitis - b.bitis)) {
    for (const s of k.sonuc) {
      const m = liste.find((x) => x.kod === s.madde);
      if (!m) continue;
      if (s.durum === 'nok') {
        if (m.emniyet || (k.gun === v.gun && k.vardiya === v.no)) acik.set(m.kod, { madde: m.kod, metin: m.metin, renk: m.renk, emniyet: m.emniyet === true, kontrol: k.id, kisi: k.kisi, bitis: k.bitis });
      } else if (!m.emniyet || ['teknisyen', 'sef'].includes(kisiBul(k.kisi)?.rol)) acik.delete(m.kod);
    }
  }
  return [...acik.values()].filter((x) => !etiketler.some((e) => e.madde === x.madde
    && (e.durum === 'acik' || e.kontrol === x.kontrol || e.olusturma >= x.bitis || e.kapanis >= x.bitis)))
    .sort((a, b) => Number(b.emniyet) - Number(a.emniyet));
}


/**
 * Etiketin aşamaları (17 Aralık 2026 kör testi: yalnız açık/kapalı vardı; ne kadar beklendiği, işin ne kadar sürdüğü
 * görünmüyordu). Kapanış "onay" aşamasıdır: açan kişi sorunun gerçekten gittiğini onaylar ya da çözümü reddeder.
 * Açanın kendisi ya da mühendislik yöneticisi kapatırsa onay gerekmez.
 */
export const ASAMALAR = ['acik', 'atandi', 'mudahale', 'beklemede', 'onay', 'kapali'];
/** Beklemenin nedeni zorunlu: "en çok neyi bekledik" raporu buradan çıkar. "Diğer"de not zorunlu. */
export const BEKLEME_NEDENLERI = ['parca', 'dis_servis', 'ekipman_bos', 'onay', 'diger'];

/**
 * Aşama izinden süreler (dakika). bekleme: açılıştan ilk müdahaleye (hiç başlanmadıysa kapanışa ya da şimdiye);
 * is: müdahalede geçen süre (beklemede geçen hariç); beklemede: neden başına toplam; onay: çözülmeden onaya.
 */
export function asamaSureleri(etiket, iz, simdi) {
  const ms = (x) => (typeof x === 'string' ? Date.parse(x) : x);
  const sure = { beklemeDk: null, isDk: 0, beklemedeDk: 0, beklemedeNeden: {}, onayDk: null, ret: etiket.ret ?? 0 };
  let ilkMudahale = null, onceki = null, oncekiZaman = ms(etiket.olusturma), oncekiNeden = null, cozulme = null;
  const kapat = (bitis) => {
    const dk = Math.max(0, (bitis - oncekiZaman) / 60_000);
    if (onceki === 'mudahale') sure.isDk += dk;
    if (onceki === 'beklemede') { sure.beklemedeDk += dk; const n = oncekiNeden || 'diger'; sure.beklemedeNeden[n] = (sure.beklemedeNeden[n] ?? 0) + dk; }
  };
  for (const x of iz) {
    const z = ms(x.zaman);
    kapat(z);
    if (x.yeni === 'mudahale' && ilkMudahale == null) ilkMudahale = z;
    if (x.yeni === 'onay' || (x.yeni === 'kapali' && x.eski !== 'onay')) cozulme = z;
    if (x.eski === 'onay' && x.yeni === 'kapali' && cozulme != null) sure.onayDk = Math.round((z - cozulme) / 60_000);
    onceki = x.yeni; oncekiZaman = z; oncekiNeden = x.neden ?? null;
  }
  if (!['onay', 'kapali'].includes(onceki)) kapat(simdi);
  const bas = ms(etiket.olusturma);
  const ilk = ilkMudahale ?? (cozulme ?? (etiket.durum === 'kapali' ? ms(etiket.kapanis) : simdi));
  sure.beklemeDk = Math.round(Math.max(0, ilk - bas) / 60_000);
  sure.isDk = Math.round(sure.isDk);
  sure.beklemedeDk = Math.round(sure.beklemedeDk);
  for (const k of Object.keys(sure.beklemedeNeden)) sure.beklemedeNeden[k] = Math.round(sure.beklemedeNeden[k]);
  return sure;
}

/**
 * Kontrol listesi tanımı doğrulama (Tanımlar ekranı ve Excel'den içe aktarma; 17 Aralık 2026 kör testi).
 * Önceki listede olup yenisinde olmayan madde silinmez, "pasif" olur: eski kontrol ve etiketler metnini bulmaya devam
 * eder. Emniyet maddesi kırmızıdır. Döner: { liste, hatalar } (hatalar boşsa liste yazılabilir).
 */
export function kontrolListesiDogrula(yeni, { tip, turler = [], onceki = [] }) {
  const hatalar = [];
  if (!Array.isArray(yeni)) return { liste: [], hatalar: ['liste'] };
  const turKodlari = new Set(turler.filter((t) => t.tip === tip).map((t) => t.kod));
  const kodYap = (metin) => String(metin).toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'madde';
  const liste = [];
  const kodlar = new Set();
  // Metinden üretilen kod, başka maddenin kodunu almaz: "Fren" diye eklenen yeni madde `fren` kodlu emniyet maddesinin yerine geçiyordu
  const eskiler = new Map(onceki.map((m) => [m.kod, m]));
  const dolu = new Set([...onceki.map((m) => m.kod), ...yeni.map((m) => (typeof m?.kod === 'string' ? m.kod.trim() : ''))]);
  yeni.forEach((m, i) => {
    const sira = i + 1;
    // Kodu verilen maddede gönderilmeyen metin de eskisini korur: bayat ekran, başkasının düzelttiği maddeyi geri almasın (1 Ocak 2027)
    const ham = m?.metin === undefined && typeof m?.kod === 'string' ? eskiler.get(m.kod.trim())?.metin : m?.metin;
    const metin = typeof ham === 'string' ? ham.trim().replace(/\s+/g, ' ') : '';
    if (metin.replace(/\p{DI}/gu, '').length < 3 || metin.length > 160) { hatalar.push({ sira, alan: 'metin' }); return; }
    let kod = typeof m.kod === 'string' && m.kod.trim() ? m.kod.trim() : kodYap(metin);
    if (!/^[a-z0-9_]{2,20}$/.test(kod)) { hatalar.push({ sira, alan: 'kod' }); return; }
    const kodVerildi = typeof m.kod === 'string' && m.kod.trim() !== '';
    if (kodVerildi && kodlar.has(kod)) { hatalar.push({ sira, alan: 'kod_tekrar' }); return; }
    if (!kodVerildi && (kodlar.has(kod) || dolu.has(kod))) {
      let n = 2; while (kodlar.has(`${kod.slice(0, 17)}_${n}`) || dolu.has(`${kod.slice(0, 17)}_${n}`)) n++; kod = `${kod.slice(0, 17)}_${n}`;
    }
    // Söylenmeyen alan (undefined; emniyet ve renkte null da) var olan maddenin değerini değiştirmez: `Tip;Kod;Madde` sütunlu dosya
    // emniyet işaretini, rengi ve arıza türünü sessizce siliyordu (27 Aralık 2026). Türü silmek için null ya da boş metin gönderilir.
    const e = kodVerildi ? eskiler.get(kod) : undefined;
    if (m.emniyet != null && typeof m.emniyet !== 'boolean') { hatalar.push({ sira, alan: 'emniyet' }); return; }
    const emniyet = m.emniyet ?? e?.emniyet === true;
    const renk = emniyet ? 'kirmizi' : m.renk ?? e?.renk;
    if (!['kirmizi', 'beyaz'].includes(renk)) { hatalar.push({ sira, alan: 'renk' }); return; }
    const tur = m.tur === undefined ? e?.tur ?? null : m.tur == null || m.tur === '' ? null : String(m.tur);
    const pasif = m.pasif === undefined ? e?.pasif === true : m.pasif === true;
    if (tur && tur !== e?.tur && !turKodlari.has(tur)) { hatalar.push({ sira, alan: 'tur' }); return; }
    kodlar.add(kod);
    liste.push({ kod, metin, renk, ...(tur ? { tur } : {}), ...(emniyet ? { emniyet: true } : {}), ...(pasif ? { pasif: true } : {}) });
  });
  for (const m of onceki) if (!kodlar.has(m.kod)) { kodlar.add(m.kod); liste.push({ ...m, pasif: true }); }
  const aktif = liste.filter((m) => !m.pasif).length;
  if (!hatalar.length && (aktif < 1 || aktif > 15)) hatalar.push({ sira: 0, alan: 'sayi' });
  return { liste, hatalar };
}

/**
 * Ayrılan kişi (Arıza Defteri 18 Aralık 2026: kişide `ayrilis` = ayrılış günü). Ayrılış gününden sonra kişi yeni
 * işlemde seçilmez, giriş yapamaz: pasif sayılır (ayrılış günü ve öncesi çalışabilir). Alan yoksa eski davranış.
 * Ana veriyi aynı gün içinde bir kez dönüştürür (kaynak nesne değişmedikçe aynı sonuç döner).
 * @param {() => object} anaAl ana veri kaynağı
 * @param {() => string} bugun YYYY-AA-GG
 */
export function ayrilisSuzgeci(anaAl, bugun) {
  let onceki = null, gun = null, sonuc = null;
  return () => {
    const a = anaAl();
    const g = bugun();
    if (a === onceki && g === gun) return sonuc;
    onceki = a; gun = g;
    const ayrilan = (k) => !k.pasif && typeof k.ayrilis === 'string' && g > k.ayrilis;
    sonuc = Array.isArray(a?.kisiler) && a.kisiler.some(ayrilan) ? { ...a, kisiler: a.kisiler.map((k) => (ayrilan(k) ? { ...k, pasif: true, ayrildi: true } : k)) } : a;
    return sonuc;
  };
}
