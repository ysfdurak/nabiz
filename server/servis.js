// Servis katmanı: web kapısı (/v1) ve MCP kapısı (/mcp) aynı fonksiyonları çağırır. Kurallar burada.
// Her işlem bir "kum" (alan) içinde çalışır: 'ana' ya da ziyaretçinin kendi alanı (store.js).
import './i18n.js';
import { KONTROL_LISTELERI, listeBul } from '../src/cekirdek/kontrol-listeleri.js';
import { IceAktarmaHatasi, baslikAnahtari, kapanacaklar, kodMetni, tabloOku, yazmaEngeli } from '../web/ice-aktarma.js';
import { ADIM, bitir, sirali } from './sira.js';
import { ASAMALAR, BEKLEME_NEDENLERI, kontrolListesiDogrula, EMNIYET_IZLEME_GUN, RENKLER, asamaSureleri, atamaYetkisi, buVardiyaKontrolu, kontrolVardiyasi, etiketsizSorunlar, enAzKontrolMs, geciktiMi, kontrolUyumu, sorumluOlabilirMi, varsayilanHedef, vardiyaBul, yetkiliMi } from '../src/cekirdek/kurallar.js';
import { anMs, gecerliGun, gunEkle, gunFarki, isoTr, istanbulGunu } from '../src/cekirdek/zaman.js';
import { DUNYA_SINIFI, DURUS_KAYIPLARI, durusEkle, oeeRaporu, oeeTopla } from '../src/cekirdek/oee.js';
import { VARDIYALAR, araliktakiVardiyalar, calismaGunu } from '../src/cekirdek/vardiya.js';
import { a3Taslagi } from '../src/cekirdek/a3.js';
import { sabahOzeti } from '../src/cekirdek/sabah-ozeti.js';
import { bakimTablosu, bakimTakvimi, ekipmanSapmalari } from '../src/cekirdek/bakim.js';
import { olgunluk } from '../src/cekirdek/olgunluk.js';
import { adEsle } from '../src/cekirdek/ad-esle.js';
import { adAnahtari } from '../src/cekirdek/ortak-metin.js';

export class KuralHatasi extends Error {
  constructor(mesaj, { durum = 400, kod = 'kural', girisModu = null, ek = null } = {}) {
    super(mesaj);
    this.ek = ek; // yanıta eklenecek alanlar (ör. benzer açık etiketin kimliği)
    this.durum = durum;
    this.kod = kod;
    this.girisModu = girisModu;
  }
}

// Seçilen dönemden önce başlayıp dönemde süren arıza da listelenir: Arıza Defteri kaydı başladığı güne göre verdiğinden bu kadar gün öncesi de istenir.
const ONCEKI_GUN = 60;
const PARETO_SINIRI = 10;
const METIN_SINIRI = 300;
const evetHayir = (x) => (x ? __('evet') : __('hayır'));
/** Etiket listesinde bir seferde gelen satır; devamı "atla" ile istenir. */
const ETIKET_SAYFA = 200;
export const FOTO_SINIRI = 1_500_000;

function metin(v, ad, { zorunlu = false, sinir = METIN_SINIRI } = {}) {
  if (v == null || v === '') {
    if (zorunlu) throw new KuralHatasi(__('{0} gerekli.', [ad]));
    return null;
  }
  if (typeof v !== 'string') throw new KuralHatasi(__('{0} metin olmalı.', [ad]));
  const t = v.trim();
  // Yapıştırılan sıfır genişlikli boşluk da boştur: açıklaması görünmeyen etiket açılıyordu (1 Ocak 2027)
  if (zorunlu && !t.replace(/[\p{DI}\s]/gu, '')) throw new KuralHatasi(__('{0} gerekli.', [ad]));
  if (t.length > sinir) throw new KuralHatasi(__('{0} en fazla {1} karakter olabilir.', [ad, sinir]));
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(t)) throw new KuralHatasi(__('{0} geçersiz karakter içeriyor.', [ad]));
  return t || null;
}

/** Depo kullanılabilirliği: planlı süreyle ağırlıklı (oranların ortalaması değil). */
function depoKullanilabilirligi(l) {
  const p = l.reduce((t, e) => t + (e.planliDk || 0), 0), d = l.reduce((t, e) => t + (e.planliSuredeDurusDk || 0), 0);
  return p > 0 ? { oran: 1 - d / p, planliDk: Math.round(p), durusDk: Math.round(d) } : null;
}

/** Planlı bakım kayıtları (Arıza Defteri biçimi) → birleştirilmiş, sıralı [bas, bit) aralıkları; süren bakım şu ana kadardır. */
function bakimAraliklari(kayitlar, an) {
  const l = kayitlar.filter((x) => x.kayip.kod === 'planli').map((x) => [Date.parse(x.baslangic), x.bitis ? Date.parse(x.bitis) : an]).sort((a, b) => a[0] - b[0]);
  const sonuc = [];
  for (const [b, s] of l) { const son = sonuc.at(-1); if (son && b <= son[1]) son[1] = Math.max(son[1], s); else sonuc.push([b, s]); }
  return sonuc;
}
const ortakMs = (araliklar, bas, bit) => araliklar.reduce((t, [b, s]) => t + Math.max(0, Math.min(s, bit) - Math.max(b, bas)), 0);

const kimlikBicimi = (v, onek) => typeof v === 'string' && new RegExp(`^${onek}-[0-9a-f]{12}$`).test(v);

/** Kontrol listesi dosyasının sütunları ve eş adları. */
const ALANLAR = { tip: ['type'], kod: ['code'], metin: ['madde', 'item'], renk: ['colour', 'color'], emniyet: ['safety'], tur: ['ariza_turu', 'failure_type'], durum: ['status'] };
/** Aynı alana giden iki sütun, en az bir satırda çelişiyorsa başlıkları; yoksa null.  */
function ciftSutun(t, alanlar) {
  const duz = t.basliklar.map((b) => b.replace(/ \(\d+\)$/, ''));
  for (const [alan, i] of Object.entries(t.eslesme)) {
    const anahtarlar = new Set([alan, ...alanlar[alan]].map(baslikAnahtari));
    for (let j = 0; j < duz.length; j++) {
      if (j === i || Object.values(t.eslesme).includes(j) || !(duz[j] === duz[i] || anahtarlar.has(baslikAnahtari(duz[j])))) continue;
      if (t.satirlar.some((x) => x.hucreler[i] !== x.hucreler[j] && (duz[j] === duz[i] || (x.hucreler[i] && x.hucreler[j])))) return [duz[i], duz[j]];
    }
  }
  return null;
}

/**
 * @param {object} o
 * @param {ReturnType<import('./store.js').openStore>} o.store
 * @param {() => object} o.ana        güncel ana veriler (Arıza Defteri'nden, önbellekli)
 * @param {ReturnType<import('./entegrasyon.js').arizaDefteriIstemcisi>} o.ariza
 */
export function servisOlustur({ store, ana, ariza, analiz = { acik: false }, appUrl = null, sinirlar = {}, simdi = Date.now }) {
  const S = { kontrol: 60, etiket: 30, foto: 10, demoFoto: 200, durus: 40, ...sinirlar };
  // Paylaşılan analiz verisi (her ziyaretçi için aynı): kısa süreli önbellek, dış servisleri yormamak için.
  const onbellek = new Map();
  // Aynı anahtar için süren istek paylaşılır (yük testi, Aralık 2026): önbellek boşken aynı anda gelen yüz istek
  // Arıza Defteri'ne yüz kez gitmesin. Hata önbelleğe alınmaz.
  const suren = new Map();
  async function onbellekli(anahtar, sureMs, fn) {
    const k = onbellek.get(anahtar);
    if (k && simdi() - k.zaman < sureMs) return k.veri;
    if (suren.has(anahtar)) return suren.get(anahtar);
    const p = (async () => {
      try {
        const veri = await fn();
        onbellek.set(anahtar, { zaman: simdi(), veri });
        return veri;
      } finally { suren.delete(anahtar); }
    })();
    suren.set(anahtar, p);
    return p;
  }
  const disZorunlu = (istemci, ad) => {
    if (!istemci.acik) throw new KuralHatasi(__('{0} bağlantısı bu kurulumda tanımlı değil.', [ad]), { durum: 503, kod: 'baglanti' });
  };
  async function dis(fn) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof KuralHatasi) throw err;
      throw new KuralHatasi(err.message || __('Dış servise ulaşılamadı.'), { durum: 503, kod: 'baglanti' });
    }
  }
  const ekipmanBul = (kod) => ana().ekipmanlar.find((e) => e.kod === kod);
  // Kontrol listeleri alan başına tanımlanır (Tanımlar ekranı); tanım yoksa koddaki varsayılan liste. Kaldırılan madde
  // "pasif" kalır: eski kontrol ve etiketler metnini bulmaya devam eder, yeni kontrolde sorulmaz. Önbellek yazınca silinir.
  const tanimOnbellek = new Map();
  const tumListeler = (kum) => {
    let l = tanimOnbellek.get(kum);
    if (!l) {
      const o = store.kontrolTanimlari(kum);
      l = Object.fromEntries(Object.keys({ ...KONTROL_LISTELERI, ...ana().tipler }).map((t) => [t, o[t] ?? KONTROL_LISTELERI[t] ?? []]));
      if (tanimOnbellek.size > 500) tanimOnbellek.clear();
      tanimOnbellek.set(kum, l);
    }
    return l;
  };
  const listeTum = (kum, tip) => tumListeler(kum)[tip] ?? [];
  const listeAktif = (kum, tip) => listeTum(kum, tip).filter((m) => !m.pasif);
  /**
   * Kodu yazılmamış satır, metni aynı olan mevcut maddedir (5-03, 27 Aralık 2026): eskiden yeni madde sayılıyor, onaylanmayan
   * eskilerle liste iki katına çıkıyordu (6 madde → 12). Önce birebir metin, sonra harf ve boşluk farkı yok sayılarak TEK aday;
   * kullanımda olan madde pasif olandan önce gelir, dosyada kodu yazılı madde aday değildir. Satırın
   * söylemediği alan (undefined) maddenin değerini değiştirmez (kontrolListesiDogrula): yoksa fren maddesi sessizce beyaza dönerdi.
   * Kodu listede olmayan ama metni KULLANIMDAKİ bir maddeyle aynı olan satır da o maddedir (6-05): eski kod korunur, `kodFarkli`ya
   * yazılır ve ekranda söylenir. Yoksa onaysız uygulayınca madde iki kez aktif olurdu. alinmayan: dosyada olup okunamayan kodlar.
   */
  function kodsuzEsle(liste, onceki, { kodFarkli = [], alinmayan = [], yakinAdlar = [] } = {}) {
    if (!Array.isArray(liste)) return liste;
    const kodlu = (m) => typeof m?.kod === 'string' && m.kod.trim() !== '';
    const kullanilan = new Set([...liste.filter(kodlu).map((m) => m.kod.trim()), ...alinmayan]);
    const mevcutKod = new Set(onceki.map((m) => m.kod));
    const sirali = [...onceki.filter((m) => !m.pasif), ...onceki.filter((m) => m.pasif)];
    const duz = (x) => String(x).trim().replace(/\s+/g, ' ');
    const adaylar = (yalnizAktif) => sirali.filter((m) => !kullanilan.has(m.kod) && !(yalnizAktif && m.pasif));
    const eslenir = (m) => typeof m?.metin === 'string' && !(kodlu(m) && mevcutKod.has(m.kod.trim()));
    // Önce bütün satırların birebir eşi: "KIL …" satırı, dosyada ayrıca bulunan "KİL …" maddesinin yerini almasın (K3)
    const es = new Map();
    for (const m of liste) if (eslenir(m)) {
      const e = adaylar(kodlu(m)).find((x) => x.metin === duz(m.metin) || __d(x.metin) === duz(m.metin));
      if (e) { es.set(m, e); kullanilan.add(e.kod); }
    }
    const bul = (m) => {
      if (es.has(m)) return es.get(m);
      const { kayit, yakin } = adEsle(adaylar(kodlu(m)), m.metin, (x) => [x.metin, __d(x.metin)]);
      if (kayit && yakin) yakinAdlar.push({ yazilan: duz(m.metin), eslesen: __d(kayit.metin) });
      return kayit;
    };
    return liste.map((m) => {
      if (!eslenir(m)) return m;
      const e = bul(m);
      if (!e) return m;
      kullanilan.add(e.kod);
      if (kodlu(m)) kodFarkli.push({ kod: e.kod, dosyada: m.kod.trim(), metin: e.metin });
      return { ...m, kod: e.kod, ...(m.metin.trim() === __d(e.metin) ? { metin: e.metin } : {}), ...(m.tur == null || m.tur === '' ? { tur: undefined } : {}) };
    });
  }
  /**
   * K2 kapatma kapısı (ortak şablon 2.1.0 `kapanacaklar`): gelen listede olmayan aktif madde yalnız `onay`da ("tip/kod") adı
   * geçiyorsa pasif olur. Bütün yollar buradan geçer: Excel'den alma, düzenleyici, hazır listeye dönüş.
   * gelen: { [tip]: { liste (kontrolListesiDogrula sonucu), gelen: [kod], satirlar?: [Excel satırı] } }
   */
  function kapatmaKapisi(kum, gelen, onay, { dene = false } = {}) {
    const tipListesi = Object.keys(gelen);
    const k = kapanacaklar(tipListesi.flatMap((tip) => listeAktif(kum, tip).map((m) => `${tip}/${m.kod}`)), tipListesi.flatMap((tip) => gelen[tip].gelen.map((kod) => `${tip}/${kod}`)),
      { satirlar: tipListesi.flatMap((tip) => gelen[tip].satirlar ?? []), onaylanan: Array.isArray(onay) ? onay.slice(0, 5000).map(String) : [] });
    const acikKalan = new Set(dene ? [] : k.kapanacak.filter((a) => !k.kapat.includes(a)));
    const eski = (tip, kod) => listeTum(kum, tip).find((m) => m.kod === kod);
    const listeler = Object.fromEntries(tipListesi.map((tip) => [tip, gelen[tip].liste.map((m) => (acikKalan.has(`${tip}/${m.kod}`) ? eski(tip, m.kod) : m))]));
    const kapanacak = { ...k, maddeler: k.kapanacak.map((a) => { const [tip, kod] = a.split('/'); return { anahtar: a, tip, kod, metin: eski(tip, kod).metin }; }) };
    const cok = dene ? undefined : tipListesi.find((tip) => listeler[tip].filter((m) => !m.pasif).length > 15);
    if (cok) throw new KuralHatasi(__('{0}: listede olmayan maddeler pasife alınmazsa 15 maddeyi geçiyor. Hiçbir şey değişmedi; kaldırılacak maddeler onaylanmalı.', [__d(ana().tipler[cok].ad)]), { ek: { kapanacak } });
    return { listeler, kapanacak };
  }
  /**
   * Emniyet kapısı (27 Aralık 2026): kullanıcının açıkça söylemediği hâlde kalkacak emniyet işareti (dosyada boş bırakılan Emniyet
   * hücresi, hazır listeye dönüş) yalnız `onay`da ("tip/kod") adı geçiyorsa kalkar; geçmiyorsa madde emniyet maddesi olarak kalır.
   * liste: işareti duran sonuç listesi; yeni: { [kod]: onaylanırsa yazılacak renk }. Döner: gösterilecek maddeler ve yazılacak liste.
   */
  function emniyetKapisi(tip, liste, yeni, onay) {
    const izin = new Set(Array.isArray(onay) ? onay.slice(0, 5000).map(String) : []), soru = [];
    return { soru, liste: liste.map((m) => {
      if (!m.emniyet || !Object.hasOwn(yeni, m.kod)) return m;
      soru.push({ anahtar: `${tip}/${m.kod}`, tip, kod: m.kod, metin: m.metin });
      if (!izin.has(`${tip}/${m.kod}`)) return m;
      const { emniyet: _, ...x } = m;
      return { ...x, renk: yeni[m.kod] ?? m.renk };
    }) };
  }
  const kisiBul = (kod) => ana().kisiler.find((k) => k.kod === kod);

  function ekipmanZorunlu(kod) {
    const e = typeof kod === 'string' ? ekipmanBul(kod) : null;
    if (!e) throw new KuralHatasi(__('Ekipman bulunamadı.'), { durum: 404, kod: 'yok' });
    return e;
  }
  /** Yeni kontrol, etiket ya da duruş: pasif ekipmanda açılmaz (okuma ve kapatma açık kalır). */
  function aktifEkipman(kod) {
    const e = ekipmanZorunlu(kod);
    if (e.pasif) throw new KuralHatasi(__('Bu ekipman pasife alınmış: yeni kontrol, etiket ya da duruş açılmaz.'), { kod: 'pasif' });
    return e;
  }
  function tanimHataMetni(hatalar) {
    const A = { metin: __('madde metni 3–160 karakter olmalı'), kod: __('kod yalnız küçük harf, rakam ve _ (2–20 karakter)'), kod_tekrar: __('aynı kod iki kez kullanılmış'),
      renk: __('renk "kırmızı" ya da "beyaz" olmalı'), tur: __('arıza türü bu ekipman tipine ait değil'), emniyet: __('emniyet "evet" ya da "hayır" olmalı'), durum: __('durum "aktif" ya da "pasif" olmalı'), sayi: __('listede 1 ile 15 arasında aktif madde olmalı'), liste: __('liste gerekli') };
    return hatalar.map((h) => (h.sira ? __('{0}. madde: {1}', [h.sira, A[h.alan] ?? h.alan]) : A[h.alan] ?? h.alan)).join('; ') + '.';
  }
  function kisiZorunlu(kod, eylem, etiket) {
    const k = typeof kod === 'string' ? kisiBul(kod) : null;
    if (!k) throw new KuralHatasi(__('Kişi seçilmeli (kişi kodu tanınmıyor).'));
    if (k.pasif) throw new KuralHatasi(__('Bu kişi pasife alınmış; başka bir kişi seç.'), { durum: 403, kod: 'pasif' });
    if (!yetkiliMi(k, eylem, etiket)) {
      const mesaj = {
        etiket_kapat: etiket?.sorumlu ? __('Bu etiketi yalnız sorumlusu ({0}) ya da mühendislik yöneticisi kapatabilir.', [kisiBul(etiket.sorumlu)?.ad ?? etiket.sorumlu])
          : etiket?.renk === 'beyaz' ? __('Beyaz etiketi açan kişi, bir teknisyen ya da mühendislik yöneticisi kapatabilir.') : __('Kırmızı etiketi yalnız teknisyen ya da mühendislik yöneticisi kapatabilir.'),
        etiket_ata: __('Sorumlu atamayı ve hedef tarihi yalnız teknisyen ya da mühendislik yöneticisi değiştirebilir.'),
        durus_bitir: __('Arıza duruşunu yalnız teknisyen ya da mühendislik yöneticisi bitirebilir.'),
        planli_bakim: __('Planlı bakımı teknisyen ya da mühendislik yöneticisi kaydeder.'),
        tanim: __('Tanımları yalnız mühendislik yöneticisi değiştirir.'),
        gonderim_kisi: __('Gönderimin kişisini yalnız mühendislik yöneticisi değiştirir.'),
      };
      throw new KuralHatasi(mesaj[eylem] ?? __('Bu işlem için yetkin yok.'), { durum: 403, kod: 'yetki' });
    }
    return k;
  }
  function sorumluDogrula(kod, renk) {
    const k = typeof kod === 'string' ? kisiBul(kod) : null;
    if (!k) throw new KuralHatasi(__('Sorumlu kişi tanınmıyor.'));
    if (k.pasif) throw new KuralHatasi(__('Bu kişi pasife alınmış; başka bir sorumlu seç.'), { kod: 'pasif' });
    if (!sorumluOlabilirMi(k, renk)) throw new KuralHatasi(renk === 'kirmizi' ? __('Kırmızı etiketin sorumlusu bir teknisyen olmalı.') : __('Beyaz etiketin sorumlusu bir operatör ya da teknisyen olmalı.'));
    return k;
  }
  /** Hedef tarih: bugün ya da sonrası, en çok 90 gün ileri (yanlış yıl girişini yakalar). */
  function hedefDogrula(gun, bugun) {
    if (!gecerliGun(gun)) throw new KuralHatasi(__('Hedef tarih YYYY-AA-GG biçiminde olmalı.'));
    if (gun < bugun) throw new KuralHatasi(__('Hedef tarih geçmişte olamaz.'));
    if (gunFarki(bugun, gun) > 90) throw new KuralHatasi(__('Hedef tarih en çok 90 gün ileri olabilir.'));
    return gun;
  }
  /** Ziyaretçi alanında günlük sınır; 'ana' alanında yok (kurum içi kullanım). */
  function hak(kum, tur) {
    if (kum === 'ana') return;
    const gun = istanbulGunu(simdi());
    if (!store.hakDus(gun, `${kum}:${tur}`, S[tur])) {
      throw new KuralHatasi(__('Deneme alanında bugünkü {0} sınırı ({1}) doldu. Yarın yeniden deneyebilirsin.', [tur, S[tur]]), { durum: 429, kod: 'sinir' });
    }
    // Fotoğraflar disk kullanır: tüm deneme alanları için ayrıca günlük toplam sınır (en kötü durumda ~900 MB / 72 saat).
    if (tur === 'foto' && !store.hakDus(gun, 'demo:foto', S.demoFoto)) {
      throw new KuralHatasi(__('Bugün deneme alanlarına yüklenebilecek fotoğraf sayısı doldu. Etiketi fotoğrafsız açabilirsin.'), { durum: 429, kod: 'sinir' });
    }
  }
  /** Gönderimi kuyruğa yazar. Ziyaretçi alanında ya da bağlantı tanımlı değilse gönderilmez, "benzetim" olarak saklanır. */
  function kuyruk(kum, etiket, hedef, govde, durus = null) {
    const gercek = kum === 'ana' && ariza.yazabilir;
    store.gidenEkle(kum, {
      etiket, durus, hedef, govde, durum: gercek ? 'bekliyor' : 'benzetim',
      sonuc: gercek ? null : { not: kum !== 'ana' ? __('Deneme alanı: gerçek sisteme gönderilmedi, gönderilecek içerik gösteriliyor.') : __('Arıza Defteri bağlantısı tanımlı değil.') },
    }, simdi());
  }

  const emniyetMaddesi = (kum, e) => !!e.madde && listeTum(kum, ekipmanBul(e.ekipman)?.tip).find((m) => m.kod === e.madde)?.emniyet === true;
  const etiketGorunumu = (e) => e && ({
    ...e,
    olusturma: isoTr(e.olusturma),
    kapanis: isoTr(e.kapanis),
    renkAd: RENKLER[e.renk],
    ekipmanAd: ekipmanBul(e.ekipman)?.ad ?? e.ekipman,
    kisiAd: kisiBul(e.kisi)?.ad ?? e.kisi,
    kapatanAd: e.kapatan ? kisiBul(e.kapatan)?.ad ?? e.kapatan : null,
    sorumluAd: e.sorumlu ? kisiBul(e.sorumlu)?.ad ?? e.sorumlu : null,
    cagrilanAd: e.cagrilan ? kisiBul(e.cagrilan)?.ad ?? e.cagrilan : null,
    emniyet: emniyetMaddesi(e.kum, e),
    gecikti: geciktiMi(e, istanbulGunu(simdi())),
    gecikmeGun: geciktiMi(e, istanbulGunu(simdi())) ? gunFarki(e.hedef, istanbulGunu(simdi())) : 0,
    maddeMetni: e.madde ? listeTum(e.kum, ekipmanBul(e.ekipman)?.tip).find((m) => m.kod === e.madde)?.metin ?? null : null,
  });
  const durusGorunumu = (d) => d && ({
    id: d.id, ekipman: d.ekipman, tur: d.tur, turAd: d.kayip === 'planli' ? __('Planlı bakım') : ana().arizaTurleri.find((t) => t.kod === d.tur)?.ad ?? d.tur, kayip: d.kayip,
    kisi: d.kisi, kisiAd: kisiBul(d.kisi)?.ad ?? d.kisi, baslangic: isoTr(d.baslangic), bitis: isoTr(d.bitis),
    bitiren: d.bitiren ?? null, bitirenAd: d.bitiren ? kisiBul(d.bitiren)?.ad ?? d.bitiren : null,
    sureDk: d.bitis ? Math.round((d.bitis - d.baslangic) / 60_000) : null, aciklama: d.aciklama, arizaId: d.ariza_id,
  });
  /**
   * Sonucu değiştirebilecek kontroller, eskiden yeniye; yalnız bunların maddeleri ayrıştırılır. Sorunsuz kontrol her maddeyi
   * "tamam" sayar: art arda gelenlerden, emniyet sorununu kapatabilen (teknisyen, mühendislik yöneticisi) ve kapatamayan için sonuncular yeter.
   */
  function belirleyiciKontroller(ham) {
    const l = [];
    let yetkili = null, diger = null;
    const bosalt = () => { l.push(...[yetkili, diger].filter(Boolean).sort((a, b) => a.bitis - b.bitis)); yetkili = diger = null; };
    for (const k of ham.sort((a, b) => a.bitis - b.bitis)) {
      if (k.nokSayisi) { bosalt(); l.push(k); } else if (['teknisyen', 'sef'].includes(kisiBul(k.kisi)?.rol)) yetkili = k;
      else diger = k;
    }
    bosalt();
    return l.map(({ sonucMetni, ...k }) => ({ ...k, sonuc: JSON.parse(sonucMetni) }));
  }
  /** Kontrolde işaretlenip etiketi açılmamış sorunlar: Map(ekipman → liste). Yalnız sorunlu kontrolü olan ekipman okunur. */
  const etiketsizler = (kum, yalniz = null) => bitir(etiketsizlerUret(kum, yalniz));
  function* etiketsizlerUret(kum, yalniz = null) {
    const an = simdi();
    const bas = an - EMNIYET_IZLEME_GUN * 86400e3;
    const sonuc = new Map();
    // Kontroller ve etiketler bütün sorunlu ekipman için tek seferde (store.sorunluToplu); eskiden ekipman başına iki sorgu
    for (const { ekipman: kod, kontroller, etiketler } of yield* store.sorunluToplu(kum, bas, yalniz)) {
      yield;
      const l = etiketsizSorunlar({ kontroller: belirleyiciKontroller(kontroller), etiketler, liste: listeTum(kum, ekipmanBul(kod)?.tip), kisiBul, simdi: an });
      if (l.length) sonuc.set(kod, l.map(({ bitis, kisi, ...x }) => ({ ...x, kisiAd: kisiBul(kisi)?.ad ?? kisi, zaman: isoTr(bitis) })));
    }
    return sonuc;
  }
  /**
   * Hangi ekipman duruyor ve neden? Tek tanım: liste, kart, kontrol sonucu ve Özet aynı sayıyı gösterir. Map(ekipman → nedenler):
   * 'etiket' ("çalışamıyor" işaretli açık etiket), 'durus' (süren duruş kaydı), 'emniyet' (etiketi açılmamış emniyet sorunu).
   */
  function duranlar(kum, etiketsiz = etiketsizler(kum)) {
    const m = new Map();
    const ekle = (kod, neden) => m.set(kod, [...new Set([...(m.get(kod) || []), neden])]);
    for (const kod of store.etiketleDuranlar(kum)) ekle(kod, 'etiket');
    for (const kod of store.kayitlaDuranlar(kum)) ekle(kod, 'durus');
    for (const [kod, l] of etiketsiz) if (l.some((x) => x.emniyet)) ekle(kod, 'emniyet');
    return m;
  }
  /**
   * Dönem kontrollerini sayar: grup (ekipman × gün × vardiya başına adet ve hizli), hızlı kontrol yapan kişiler (son hızlı kontrolü
   * yeni olan önce) ve sorunlu maddeler (en yeni kontrolden eskiye). enAzMs(ekipman): bundan kısa süren kontrol hızlıdır.
   */
  function* kontrolSay(kum, bas, enAzMs) {
    const gruplar = new Map(), kisiler = new Map(), maddeler = new Map();
    let n = 0;
    for (const k of store.kontrolAkisi(kum, bas)) {
      if (!(++n % ADIM)) yield;
      const a = `${k.ekipman}|${k.gun}|${k.vardiya}`, hizli = k.sure < enAzMs(k.ekipman) ? 1 : 0;
      const g = gruplar.get(a);
      if (g) { g.adet++; g.hizli += hizli; } else gruplar.set(a, { ekipman: k.ekipman, gun: k.gun, vardiya: k.vardiya, adet: 1, hizli });
      if (hizli) kisiler.set(k.kisi, (kisiler.get(k.kisi) || 0) + 1);
      if (k.sonucMetni) for (const s of JSON.parse(k.sonucMetni)) if (s.durum === 'nok') { const m = `${k.ekipman}|${s.madde}`; maddeler.set(m, (maddeler.get(m) || 0) + 1); }
    }
    return { gruplar: [...gruplar.values()], kisiler: [...kisiler].map(([kisi, adet]) => ({ kisi, adet })).sort((a, b) => b.adet - a.adet), maddeler };
  }
  const enAzSure = (listeUzunlugu) => { const m = new Map(ana().ekipmanlar.map((e) => [e.kod, enAzKontrolMs(listeUzunlugu(e.tip) || 5)])), yok = enAzKontrolMs(5); return (kod) => m.get(kod) ?? yok; };
  /** Uyum dönemi: kayıt dönemden kısaysa (yeni kurulum, demo: 7 gün) ilk kontrolün gününe kısalır; yoksa uyum yanlış düşük çıkar. */
  function kayitliDonem(kum, gun, bugun) {
    const ilk = store.ilkKontrolGunu(kum) ?? bugun;
    return Math.max(1, Math.min(gun, gunFarki(ilk, bugun) + 1));
  }

  const kontrolGorunumu = (k) => k && ({ ...k, baslangic: isoTr(k.baslangic), bitis: isoTr(k.bitis), sureSn: Math.round((k.bitis - k.baslangic) / 1000), kisiAd: kisiBul(k.kisi)?.ad ?? k.kisi });

  return {
    // Uzun hesaplar üreteçtir (…Uret). Eşzamanlı adları sonuna kadar koşar; HTTP ve MCP `sirali` ile koşar ve sıra verir.
    ekipmanlar(...a) { return bitir(this.ekipmanlarUret(...a)); },
    olgunluk(...a) { return bitir(this.olgunlukUret(...a)); },
    ozet(...a) { return bitir(this.ozetUret(...a)); },
    sirali(ad, ...a) { return sirali({ ekipmanlar: this.ekipmanlarUret, olgunluk: this.olgunlukUret, ozet: this.ozetUret }[ad].apply(this, a)); },
    /** Arayüzün açılışta aldığı sabitler. */
    baslangic(kum) {
      const a = ana();
      return {
        demo: kum !== 'ana',
        simdi: isoTr(simdi()),
        vardiya: vardiyaBul(simdi()),
        ekipmanlar: a.ekipmanlar,
        // pasif (Arıza Defteri Tanımlar): eski kayıtta adı görünür, yeni işlemde seçilmez
        kisiler: a.kisiler.map(({ kod, ad, rol, vardiya, pasif }) => ({ kod, ad, rol, vardiya, ...(pasif ? { pasif: true } : {}) })),
        tipler: a.tipler,
        vardiyalar: VARDIYALAR,
        arizaTurleri: a.arizaTurleri.map(({ kod, tip, ad, kayip, pasif }) => ({ kod, tip, ad, kayip, ...(pasif ? { pasif: true } : {}) })),
        kontrolListeleri: Object.fromEntries(Object.entries(tumListeler(kum)).map(([t, l]) => [t, l.filter((m) => !m.pasif)])),
        renkler: RENKLER,
        baglantilar: { arizaDefteri: ariza.acik, arizaYazma: ariza.yazabilir, analiz: analiz.acik },
        sinirlar: kum === 'ana' ? null : S,
      };
    },

    /** Ekipman listesi: bu vardiyanın kontrolü yapıldı mı, açık etiketler. */
    *ekipmanlarUret(kum) {
      const an = simdi();
      const v = vardiyaBul(an);
      // Yalnız bu vardiyanın kontrolü yapıldı mı bakılır: sonuç maddeleri gerekmez (her istekte yüzlerce JSON ayrıştırması)
      const kontroller = store.kontrolOzetleri(kum, anMs(v.gun));
      const acik = store.acikOzet(kum);
      const etiketsiz = yield* etiketsizlerUret(kum);
      const duran = duranlar(kum, etiketsiz);
      return {
        vardiya: v,
        // Pasif ekipman listede yok; açık etiketi kalmışsa kapatılabilsin diye görünür
        ekipmanlar: ana().ekipmanlar.filter((e) => !e.pasif || acik.some((x) => x.ekipman === e.kod)).map((e) => {
          const k = buVardiyaKontrolu(kontroller, e.kod, an);
          const et = acik.filter((x) => x.ekipman === e.kod);
          return {
            ...e,
            calisiyor: v.no > 0 && calismaGunu(v.gun) && (ana().tipler[e.tip]?.vardiyalar.includes(v.no) ?? true),
            kontrol: k ? { id: k.id, saat: isoTr(k.bitis).slice(11, 16), nokSayisi: k.nokSayisi, kisiAd: kisiBul(k.kisi)?.ad } : null,
            acikEtiket: { kirmizi: et.filter((x) => x.renk === 'kirmizi').length, beyaz: et.filter((x) => x.renk === 'beyaz').length, durus: et.some((x) => x.durus), geciken: et.filter((x) => geciktiMi({ ...x, durum: 'acik' }, v.gun)).length },
            duruyor: duran.get(e.kod) ?? null,
            etiketsiz: etiketsiz.get(e.kod) ?? [],
          };
        }),
      };
    },

    /** Ekipman kartı (QR'ın açtığı sayfa). Arıza Defteri'ne ulaşılamazsa kart yine açılır, son arızalar boş gelir. */
    async ekipmanKarti(kum, kod) {
      const e = ekipmanZorunlu(kod);
      const an = simdi();
      const kontroller = store.kontroller(kum, { ekipman: kod, bas: an - 7 * 86400e3, limit: 30 });
      const etiketsiz = etiketsizler(kum, kod);
      let arizalar = null;
      if (ariza.acik) {
        try {
          // Ekipman kartı en sık açılan ekran: Arıza Defteri geçmişi 30 sn önbellekte (komşu yükü altında her kart
          // açılışında servisler arası istek p95'i yüzlerce ms'ye çıkarıyordu). Yeni arıza en geç 30 sn'de görünür;
          // Nabız'ın kendi etiketleri her zaman anlık.
          arizalar = (await onbellekli(`arizalar:${kod}`, 30_000, () => ariza.arizalar(kod))).kayitlar;
        } catch { /* Arıza Defteri cevap vermedi: kart yine açılır */ }
      }
      return {
        ekipman: e,
        kontrolListesi: listeAktif(kum, e.tip),
        duruyor: duranlar(kum, etiketsiz).get(kod) ?? null,
        etiketsiz: etiketsiz.get(kod) ?? [],
        buVardiya: kontrolGorunumu(buVardiyaKontrolu(kontroller, kod, an)),
        sonKontroller: kontroller.slice(0, 5).map(kontrolGorunumu),
        acikEtiketler: store.etiketler(kum, { ekipman: kod, durum: 'acik' }).map(etiketGorunumu),
        kapananEtiketler: store.etiketler(kum, { ekipman: kod, durum: 'kapali', limit: 5 }).map(etiketGorunumu),
        sonArizalar: arizalar,
        duruslar: store.duruslar(kum, { ekipman: kod, limit: 10 }).map(durusGorunumu),
      };
    },

    /**
     * Vardiya başı kontrolü kaydeder. Her madde bir kez ve "ok"/"nok" olmalı.
     * Bağlantısız kontrol: telefon kontrolü kaydedemezse saklar ve sonra gönderir (rakip bakım uygulamalarının çevrimdışı
     * modu; depoda yüksek raf arası kapsama boşluğu). O durumda istemciId (tekrar gönderimde aynı kontrolü bir kez yazmak
     * için) ve bitisMs gelir; kontrol, sunucuya ulaştığı saate değil telefonda bitirildiği saate (ve vardiyasına) yazılır.
     * Geriye en çok 12 saat kabul edilir: bir vardiyadan uzun bekleyen kontrol o vardiyanın kanıtı olmaktan çıkar.
     */
    kontrolKaydet(kum, g = {}) {
      const e = aktifEkipman(g.ekipman);
      const kisi = kisiZorunlu(g.kisi, 'kontrol');
      const liste = listeAktif(kum, e.tip);
      // Arıza Defteri'nde yeni eklenen tipin listesi henüz yok: boş kontrol "her şey yolunda" sayılmasın
      if (!liste.length) throw new KuralHatasi(__('Bu ekipman tipi için kontrol listesi tanımlı değil. Mühendislik yöneticisi, Özet → Tanımlar\'dan ekler.'), { kod: 'liste_yok' });
      const istemciId = g.istemciId == null ? null : String(g.istemciId);
      if (istemciId != null && !/^[A-Za-z0-9-]{8,64}$/.test(istemciId)) throw new KuralHatasi(__('İstemci kimliği geçersiz.'));
      if (!Array.isArray(g.sonuc) || g.sonuc.length !== liste.length) throw new KuralHatasi(__('Listedeki her madde bir kez işaretlenmeli.'));
      const sonuc = liste.map((m) => {
        const s = g.sonuc.find((x) => x && x.madde === m.kod);
        if (!s || !['ok', 'nok'].includes(s.durum)) throw new KuralHatasi(__('"{0}" maddesi işaretlenmedi.', [m.metin]));
        return { madde: m.kod, durum: s.durum };
      });
      hak(kum, 'kontrol');
      const yanit = (id, tekrar = false, etiketsiz = etiketsizler(kum, e.kod)) => ({
        kontrol: kontrolGorunumu(store.kontrolBul(kum, id)), tekrar,
        sorunlu: sonuc.filter((s) => s.durum === 'nok').map((s) => liste.find((m) => m.kod === s.madde)),
        // "Vardiyaya hazır" demeden önce: ekipman başka bir nedenle duruyor mu, açık etiketi ya da eski kontrolden etiketsiz sorunu var mı?
        duruyor: duranlar(kum, etiketsiz).get(e.kod) ?? null,
        etiketsiz: (etiketsiz.get(e.kod) ?? []).filter((x) => x.kontrol !== id),
        acikEtiketler: store.etiketler(kum, { ekipman: e.kod, durum: 'acik' }).map(etiketGorunumu),
      });
      if (istemciId) {
        const onceki = store.kontrolIstemcidenBul(kum, istemciId);
        if (onceki) return yanit(onceki.id, true);
      }
      const an = simdi();
      const geri = istemciId ? 12 * 3_600_000 : 30 * 60_000;
      // Ön test (18 Aralık 2026): 12 saatten eski bekleyen kontrol sessizce "şimdi"ye yazılıyordu; kimsenin bakmadığı
      // bu vardiya "kontrol edildi" görünüyordu. Belgelenen kural ret: telefon iletiyi gösterir, ekipman yeniden kontrol edilir.
      if (istemciId && Number.isInteger(g.bitisMs) && g.bitisMs < an - geri) {
        throw new KuralHatasi(__('Bu kontrol telefonda 12 saatten uzun bekledi; hangi vardiyanın kontrolü olduğu artık belli değil, kaydedilmedi. Ekipmanı şimdi yeniden kontrol et.'), { durum: 422, kod: 'eski' });
      }
      const bit = istemciId && Number.isInteger(g.bitisMs) && g.bitisMs <= an && g.bitisMs >= an - geri ? g.bitisMs : an;
      let bas = Number.isInteger(g.baslangicMs) && g.baslangicMs <= bit && g.baslangicMs >= bit - 30 * 60_000 ? g.baslangicMs : bit;
      // Bir kişi aynı anda iki ekipmanın başında olamaz (ön test 18 Aralık 2026: üç formu birden açıp birlikte kaydeden
      // operatörün her kontrolü 10 dakika sürmüş görünüyor, "hızlı kontrol" uyarısından kaçıyordu). Kişinin önceki kontrolüyle
      // çakışan başlangıç o kontrolün bitişine çekilir (süre gerçeğe iner); bitişi de kapsanıyorsa kayıt reddedilir.
      for (const x of store.kisiKontrolleri(kum, kisi.kod, bas - 30 * 60_000, bit)) {
        if (x.bitis <= bas || x.baslangic >= bit) continue;
        if (x.bitis >= bit) {
          throw new KuralHatasi(__('{0} bu saatlerde başka bir kontrol yapıyor görünüyor ({1}, {2}–{3}). Bir kişi aynı anda iki ekipmanı kontrol edemez.', [kisi.ad, x.ekipman, isoTr(x.baslangic).slice(11, 16), isoTr(x.bitis).slice(11, 16)]), { durum: 409, kod: 'cakisiyor' });
        }
        bas = x.bitis;
      }
      const v = kontrolVardiyasi(bas, kisi.vardiya);   // vardiya başından ≤15 dk önceki devir kontrolü kişinin vardiyasına
      let id;
      try {
        id = store.kontrolEkle(kum, { ekipman: e.kod, kisi: kisi.kod, gun: v.gun, vardiya: v.no, baslangic: bas, bitis: bit, sonuc, istemciId });
      } catch (err) {
        const onceki = istemciId && /UNIQUE/.test(err.message) ? store.kontrolIstemcidenBul(kum, istemciId) : null;
        if (!onceki) throw err;
        return yanit(onceki.id, true);   // aynı anda iki gönderim: ikincisi ilkinin kaydını döner
      }
      return yanit(id);
    },

    /**
     * Etiket açar. "Çalışamıyor" → Arıza Defteri'ne arıza. Takip Nabız'da: sorumlu (isteğe bağlı) ve hedef tarih.
     * Hedef verilmezse kurala göre konur (kurallar.js → HEDEF_GUN); beyazın sorumlusu verilmezse açan kişidir.
     */
    etiketAc(kum, g = {}) {
      const e = aktifEkipman(g.ekipman);
      const kisi = kisiZorunlu(g.kisi, 'etiket_ac');
      if (!RENKLER[g.renk]) throw new KuralHatasi(__('Etiket rengi kırmızı ya da beyaz olmalı.'));
      const aciklama = metin(g.aciklama, __('Açıklama'), { zorunlu: true });
      let madde = null;
      if (g.madde != null) {
        madde = listeAktif(kum, e.tip).find((m) => m.kod === g.madde);
        if (!madde) throw new KuralHatasi(__('Kontrol maddesi bu ekipmana ait değil.'));
      }
      // Emniyet maddesi: ekipman kilitlenir (kullanılmaz) ve etiket kırmızıdır; işaretlemeyi operatöre bırakmayız.
      const emniyet = madde?.emniyet === true;
      if (emniyet && g.renk !== 'kirmizi') throw new KuralHatasi(__('Emniyet maddesi kırmızı etiketle bildirilir: ekipman kullanılmaz.'));
      const durus = g.durus === true || emniyet;
      // Hazır kontrol listesinin türü (FL-FRN) kurumun listesinde olmayabilir: olduğu gibi gönderilince Arıza Defteri kalıcı
      // reddediyor, fren arızası deftere hiç düşmüyordu (NB-02, 24 Aralık 2026). Tür o zaman kullanıcıya sorulur.
      const turler = ana().arizaTurleri.filter((x) => x.tip === e.tip && !x.pasif);
      let tur = turler.some((x) => x.kod === madde?.tur) ? madde.tur : null;
      if (g.tur != null) {
        const t = ana().arizaTurleri.find((x) => x.kod === g.tur && x.tip === e.tip);
        if (!t) throw new KuralHatasi(__('Arıza türü bu ekipman tipine ait değil.'));
        tur = t.kod;
      }
      // Emniyet bildirimi türsüz de kaybolmaz: telefonda bekleyip gelen ya da hiç türü tanımlanmamış tipin etiketi açılır,
      // türü bakım ekibi etiket sayfasında seçer ve arıza o zaman gider (etiketTur).
      if (durus && !tur && turler.length && !(madde && g.istemciId != null)) throw new KuralHatasi(__('Ekipman çalışamıyorsa arıza türü seçilmeli.'), { kod: 'tur_gerekli' });
      if (durus && g.renk !== 'kirmizi') throw new KuralHatasi(__('Ekipmanı durduran sorun kırmızı etiketle bildirilir.'));
      let kontrol = null;
      if (g.kontrol != null) {
        if (!kimlikBicimi(g.kontrol, 'K') || !store.kontrolBul(kum, g.kontrol)) throw new KuralHatasi(__('Kontrol kaydı bulunamadı.'));
        kontrol = g.kontrol;
      }
      // Bağlantısız açılan etiket: telefon saklar, sonra gönderir (kontrol kuyruğu ile aynı düzen: istemciId bir kez yazar,
      // açılış saati telefondaki an, en çok 12 saat geri). Hedef tarih de o güne göre denetlenir.
      const istemciId = g.istemciId == null ? null : String(g.istemciId);
      if (istemciId != null && !/^[A-Za-z0-9-]{8,64}$/.test(istemciId)) throw new KuralHatasi(__('İstemci kimliği geçersiz.'));
      const onceki = istemciId ? store.etiketIstemcidenBul(kum, istemciId) : null;
      if (onceki) return { ...this.etiketDetay(kum, onceki.id), tekrar: true };
      const an = simdi();
      const acilis = istemciId && Number.isInteger(g.olusturmaMs) && g.olusturmaMs <= an && g.olusturmaMs >= an - 12 * 3_600_000 ? g.olusturmaMs : an;
      const bugun = istanbulGunu(acilis);
      // Kırmızı etiket bakım ekibine giden bir taleptir: sorumluyu ve hedef tarihi teknisyen ya da mühendislik yöneticisi belirler (iş yükünü
      // ve önceliği onlar görür; MaintainX, UpKeep ve Limble'da da talep eden atama yapmaz). Operatör sahada birini
      // çağırdıysa bunu "cagrilan" olarak kayda geçirir; atama değildir.
      if (kisi.rol === 'operator' && g.renk === 'kirmizi' && (g.sorumlu != null || g.hedefTarih != null)) {
        throw new KuralHatasi(__('Kırmızı etiketin sorumlusunu ve hedef tarihini bakım ekibi (teknisyen ya da mühendislik yöneticisi) belirler. Birini çağırdıysan "Kimi çağırdın?" alanına yaz.'));
      }
      let cagrilan = null;
      if (g.cagrilan != null) {
        const c = kisiBul(g.cagrilan);
        if (!c || !['teknisyen', 'sef'].includes(c.rol)) throw new KuralHatasi(__('Çağrılan kişi bir teknisyen ya da mühendislik yöneticisi olmalı.'));
        cagrilan = c.kod;
      }
      const sorumlu = g.sorumlu != null ? sorumluDogrula(g.sorumlu, g.renk).kod : g.renk === 'beyaz' && sorumluOlabilirMi(kisi, 'beyaz') ? kisi.kod : null;
      const hedef = g.hedefTarih != null ? hedefDogrula(g.hedefTarih, bugun) : varsayilanHedef(g.renk, durus, bugun, emniyet);
      // Aynı sorun için ikinci etiket çoğu zaman yanlışlıktır (iş listesi iki kez sayar): önce açık olan gösterilir, yine de açılabilir.
      if (g.yineDeAc !== true) {
        const benzer = store.acikAciklamalar(kum, e.kod).find((x) => (madde ? x.madde === madde.kod : adAnahtari(x.aciklama) === adAnahtari(aciklama)));
        if (benzer) throw new KuralHatasi(__('Bu sorun için zaten açık bir etiket var: "{0}".', [benzer.aciklama]), { durum: 409, kod: 'benzer', ek: { benzer: { id: benzer.id, aciklama: benzer.aciklama, olusturma: isoTr(benzer.olusturma) } } });
      }
      hak(kum, 'etiket');
      const id = store.etiketEkle(kum, { ekipman: e.kod, renk: g.renk, madde: madde?.kod, tur, aciklama, kisi: kisi.kod, olusturma: acilis, durus, kontrol, sorumlu, hedef, cagrilan, istemciId });
      if (durus && tur) kuyruk(kum, id, 'ariza_bildir', { ekipman: e.kod, tur, bildiren: kisi.kod, aciklama: __('Nabız etiketi {0}: {1}', [id, aciklama]).slice(0, 300), baslangic: isoTr(acilis) });
      return this.etiketDetay(kum, id);
    },

    /** Etiketi kapatır. Bağlı Arıza Defteri kaydı da kapatılır (kuyrukla). */
    etiketKapat(kum, id, g = {}, { onayZorunlu = false } = {}) {
      if (!kimlikBicimi(id, 'E')) throw new KuralHatasi(__('Etiket kimliği geçersiz.'));
      const etiket = store.etiketBul(kum, id);
      if (!etiket) throw new KuralHatasi(__('Etiket bulunamadı.'), { durum: 404, kod: 'yok' });
      if (etiket.durum !== 'acik') throw new KuralHatasi(__('Etiket zaten kapalı.'), { durum: 409, kod: 'kapali' });
      const kisi = kisiZorunlu(g.kisi, 'etiket_kapat', etiket);
      const not = metin(g.not, __('Yapılan işlem'), { zorunlu: true });
      const an = simdi();
      // Açanın kendisi ya da mühendislik yöneticisi kapatırsa iş biter; başkası kapattıysa açan kişi "sorun gitti mi" diye onaylar (kör test)
      // onayZorunlu: ortak girişte (GIRIS=site) açanın kimliği doğrulanmaz; şef dışında herkesin kapatması şefin onayını bekler.
      const asama = kisi.rol === 'sef' || (!onayZorunlu && kisi.kod === etiket.kisi) ? 'kapali' : 'onay';
      if (!store.etiketKapat(kum, id, { kapatan: kisi.kod, kapanis: an, not, asama })) throw new KuralHatasi(__('Etiket zaten kapalı.'), { durum: 409, kod: 'kapali' });
      const gidenler = store.gidenler(kum, id);
      if (gidenler.some((x) => x.hedef === 'ariza_bildir')) {
        // Arıza Defteri kapatırken çözen kişi kodu ister; operatör kapattıysa da kendi kodu gider.
        kuyruk(kum, id, 'ariza_kapat', { cozen: kisi.kod, islem: not, bitis: isoTr(an) });
      }
      return this.etiketDetay(kum, id);
    },

    /**
     * Arıza Defteri gönderimi kişi ayrıldığı için durduysa (400 'ayrildi') mühendislik yöneticisi bildiren/çözen yerine başka kişi seçer, gönderim
     * yeniden kuyruğa girer. Kayıt hiçbir aşamada silinmez (18 Aralık 2026).
     */
    gonderimKisi(kum, gidenId, g = {}) {
      const id = Number(gidenId);
      const x = Number.isSafeInteger(id) ? store.gidenBul(kum, id) : null;
      if (!x) throw new KuralHatasi(__('Gönderim bulunamadı.'), { durum: 404, kod: 'yok' });
      const kisi = kisiZorunlu(g.kisi, 'gonderim_kisi');
      const alan = x.sonuc?.kisiGerekli;
      if (x.durum !== 'hata' || !['bildiren', 'cozen'].includes(alan)) throw new KuralHatasi(__('Bu gönderim kişi beklemiyor.'), { durum: 409, kod: 'asama' });
      const yeni = typeof g.yeni === 'string' ? kisiBul(g.yeni) : null;
      if (!yeni) throw new KuralHatasi(__('Yeni kişi seçilmeli (kişi kodu tanınmıyor).'));
      if (yeni.pasif) throw new KuralHatasi(__('Bu kişi pasife alınmış ya da ayrılmış; başka bir kişi seç.'), { kod: 'pasif' });
      if (!store.gidenKisiYenile(x.id, { ...x.govde, [alan]: yeni.kod }, simdi())) throw new KuralHatasi(__('Bu gönderim kişi beklemiyor.'), { durum: 409, kod: 'asama' });
      store.izEkle(simdi(), kisi.kod, null, 'gonderim_kisi', `${x.id}:${alan}:${x.govde?.[alan] ?? ''}>${yeni.kod}`);
      return x.etiket ? this.etiketDetay(kum, x.etiket) : this.durusDetay(kum, x.durus);
    },

    /** Kuyruktaki gönderimleri hemen yeniden dener (mühendislik yöneticisi): reddedilenler ve bekleyenler. */
    gonderimYeniden(kum, g = {}) {
      const kisi = kisiZorunlu(g.kisi, 'gonderim_kisi');
      const s = store.gidenTopluYenile(kum, simdi());
      store.izEkle(simdi(), kisi.kod, null, 'gonderim_yeniden', `${s.hata}+${s.bekleyen}`);
      return { yeniden: s.hata + s.bekleyen };
    },

    /**
     * Ekipmanı durduran etiketin arıza türü sonradan seçilir (teknisyen ya da mühendislik yöneticisi): türsüz açılan etiketin
     * arızası o an gönderilir; Arıza Defteri türü reddettiyse aynı gönderim yeni türle yeniden kuyruğa girer.
     */
    etiketTur(kum, id, g = {}) {
      if (!kimlikBicimi(id, 'E')) throw new KuralHatasi(__('Etiket kimliği geçersiz.'));
      const etiket = store.etiketBul(kum, id);
      if (!etiket) throw new KuralHatasi(__('Etiket bulunamadı.'), { durum: 404, kod: 'yok' });
      kisiZorunlu(g.kisi, 'etiket_ata', etiket);
      const bildirim = store.gidenler(kum, id).filter((x) => x.hedef === 'ariza_bildir').at(-1);
      if (!etiket.durus || (bildirim && bildirim.durum !== 'hata')) throw new KuralHatasi(__('Bu etiketin arıza türü artık değişmez.'), { durum: 409, kod: 'asama' });
      const tip = ekipmanBul(etiket.ekipman)?.tip;
      const t = ana().arizaTurleri.find((x) => x.kod === g.tur && x.tip === tip && !x.pasif);
      if (!t) throw new KuralHatasi(__('Arıza türü bu ekipman tipine ait değil.'));
      store.etiketTurYaz(kum, id, t.kod);
      if (bildirim) store.gidenGovdeYenile(bildirim.id, { ...bildirim.govde, tur: t.kod }, simdi());
      else {
        kuyruk(kum, id, 'ariza_bildir', { ekipman: etiket.ekipman, tur: t.kod, bildiren: etiket.kisi, aciklama: __('Nabız etiketi {0}: {1}', [id, etiket.aciklama]).slice(0, 300), baslangic: isoTr(etiket.olusturma) });
        if (etiket.durum === 'kapali') kuyruk(kum, id, 'ariza_kapat', { cozen: etiket.kapatan, islem: etiket.kapatmaNotu, bitis: isoTr(etiket.kapanis) });
      }
      return this.etiketDetay(kum, id);
    },

    /** Sorumlu atar ve/veya hedef tarihi değiştirir (teknisyen ve mühendislik yöneticisi). sorumlu: null → atamayı kaldırır. */
    etiketAta(kum, id, g = {}) {
      if (!kimlikBicimi(id, 'E')) throw new KuralHatasi(__('Etiket kimliği geçersiz.'));
      const etiket = store.etiketBul(kum, id);
      if (!etiket) throw new KuralHatasi(__('Etiket bulunamadı.'), { durum: 404, kod: 'yok' });
      if (etiket.durum !== 'acik') throw new KuralHatasi(__('Kapalı etiketin sorumlusu değiştirilemez.'), { durum: 409, kod: 'kapali' });
      const kisi = kisiZorunlu(g.kisi, 'etiket_ata', etiket);
      if (g.sorumlu === undefined && g.hedefTarih === undefined) throw new KuralHatasi(__('Sorumlu ya da hedef tarih verilmeli.'));
      const sorumlu = g.sorumlu === undefined ? etiket.sorumlu : g.sorumlu === null ? null : sorumluDogrula(g.sorumlu, etiket.renk).kod;
      // Ön test kararı (18 Aralık 2026): atanmış etiketi yalnız şef ya da mevcut sorumlu devreder; sorumlusuzu teknisyen
      // yalnız kendine alır. Önceden başka teknisyen önce kendine atayıp sonra kapatarak "yalnız sorumlu kapatır" kuralını aşıyordu.
      const engel = atamaYetkisi(kisi, etiket, { sorumluDegisir: (sorumlu ?? null) !== (etiket.sorumlu ?? null), yeniSorumlu: sorumlu });
      if (engel === 'sorumlu') throw new KuralHatasi(__('Bu etiketin sorumlusu {0}: sorumluyu ve hedef tarihi yalnız o ya da mühendislik yöneticisi değiştirir. İşi almak istiyorsan mühendislik yöneticisine söyle.', [kisiBul(etiket.sorumlu)?.ad ?? etiket.sorumlu]), { durum: 403, kod: 'yetki' });
      if (engel === 'kendine') throw new KuralHatasi(__('Sorumlusuz etiketi yalnız kendine alabilirsin; başkasına vermek mühendislik yöneticisinin işi.'), { durum: 403, kod: 'yetki' });
      const hedef = g.hedefTarih === undefined ? etiket.hedef : hedefDogrula(g.hedefTarih, istanbulGunu(simdi()));
      if (!store.etiketAta(kum, id, { sorumlu, hedef, kisi: kisi.kod, zaman: simdi() })) throw new KuralHatasi(__('Kapalı etiketin sorumlusu değiştirilemez.'), { durum: 409, kod: 'kapali' });
      return this.etiketDetay(kum, id);
    },

    /**
     * Aşama değişikliği. eylem: basla (atanmamışsa üstlenir), beklet (neden zorunlu), devam, onayla, reddet (neden zorunlu).
     * Müdahaleyi sorumlu ya da mühendislik yöneticisi yönetir; onayı ve reddi açan kişi ya da mühendislik yöneticisi verir.
     */
    etiketAsama(kum, id, g = {}) {
      if (!kimlikBicimi(id, 'E')) throw new KuralHatasi(__('Etiket kimliği geçersiz.'));
      const etiket = store.etiketBul(kum, id);
      if (!etiket) throw new KuralHatasi(__('Etiket bulunamadı.'), { durum: 404, kod: 'yok' });
      const kisi = typeof g.kisi === 'string' ? kisiBul(g.kisi) : null;
      if (!kisi) throw new KuralHatasi(__('Kişi seçilmeli (kişi kodu tanınmıyor).'));
      // Diğer yazma işleri gibi (kisiZorunlu): pasif kişi üstlenemez, onaylayamaz, reddedemez (ön test 18 Aralık 2026)
      if (kisi.pasif) throw new KuralHatasi(__('Bu kişi pasife alınmış; başka bir kişi seç.'), { durum: 403, kod: 'pasif' });
      const an = simdi();
      const yetki = (kosul, mesaj) => { if (!kosul) throw new KuralHatasi(mesaj, { durum: 403, kod: 'yetki' }); };
      const asamaHatasi = () => new KuralHatasi(__('Etiket bu işlem için uygun aşamada değil (şu an: {0}).', [etiket.asama]), { durum: 409, kod: 'asama' });
      const yonetir = kisi.rol === 'sef' || (etiket.sorumlu && kisi.kod === etiket.sorumlu);
      const neden = typeof g.neden === 'string' ? g.neden : null;
      switch (g.eylem) {
        case 'basla': {
          if (etiket.durum !== 'acik' || !['acik', 'atandi', 'beklemede'].includes(etiket.asama)) throw asamaHatasi();
          // Sorumlusuz etiketi uygun kişi tek dokunuşla üstlenir (M70: listeden adını bulup Kaydet'e basmak gerekiyordu)
          const ustlen = !etiket.sorumlu && kisi.rol !== 'sef' && sorumluOlabilirMi(kisi, etiket.renk);
          yetki(yonetir || ustlen, __('Müdahaleye sorumlu, mühendislik yöneticisi ya da etiketi üstlenebilecek biri başlar.'));
          if (!store.etiketAsama(kum, id, { yeni: 'mudahale', kisi: kisi.kod, zaman: an, eskiler: ['acik', 'atandi', 'beklemede'], ...(ustlen ? { sorumlu: kisi.kod } : {}) })) throw asamaHatasi();
          break;
        }
        case 'beklet': {
          if (etiket.durum !== 'acik' || etiket.asama !== 'mudahale') throw asamaHatasi();
          yetki(yonetir, __('İşi sorumlusu ya da mühendislik yöneticisi bekletir.'));
          if (!BEKLEME_NEDENLERI.includes(neden)) throw new KuralHatasi(__('Bekleme nedeni seçilmeli.'));
          const not = metin(g.not, __('Not'), { zorunlu: neden === 'diger' });
          if (!store.etiketAsama(kum, id, { yeni: 'beklemede', kisi: kisi.kod, zaman: an, neden, not, eskiler: ['mudahale'] })) throw asamaHatasi();
          break;
        }
        case 'devam': {
          if (etiket.durum !== 'acik' || etiket.asama !== 'beklemede') throw asamaHatasi();
          yetki(yonetir, __('İşi sorumlusu ya da mühendislik yöneticisi sürdürür.'));
          if (!store.etiketAsama(kum, id, { yeni: 'mudahale', kisi: kisi.kod, zaman: an, eskiler: ['beklemede'] })) throw asamaHatasi();
          break;
        }
        case 'onayla': {
          if (etiket.asama !== 'onay') throw asamaHatasi();
          yetki(kisi.rol === 'sef' || kisi.kod === etiket.kisi, __('Çözümü etiketi açan kişi ya da mühendislik yöneticisi onaylar.'));
          if (!store.etiketAsama(kum, id, { yeni: 'kapali', kisi: kisi.kod, zaman: an, eskiler: ['onay'] })) throw asamaHatasi();
          break;
        }
        case 'reddet': {
          if (etiket.asama !== 'onay') throw asamaHatasi();
          yetki(kisi.rol === 'sef' || kisi.kod === etiket.kisi, __('Çözümü etiketi açan kişi ya da mühendislik yöneticisi reddeder.'));
          const gerekce = metin(g.neden, __('Neden'), { zorunlu: true });
          if (!store.etiketReddet(kum, id, { kisi: kisi.kod, zaman: an, neden: gerekce })) throw asamaHatasi();
          // Ekipmanı durduran arıza gitmediyse Arıza Defteri'ndeki kayıt yeniden açılır (NB-07). Bildirim alanları, kaydı yeniden
          // açamayan eski sürüm içindir: yeni kayıt onarımın kapandığı saatten başlar (7 günden eskiyse ret saatinden).
          if (etiket.durus && etiket.tur) {
            const neden = __('Nabız etiketi {0}: çözüm reddedildi: {1}', [id, gerekce]).slice(0, 300);
            const bas = etiket.kapanis && etiket.kapanis > an - 6 * 24 * 3_600_000 ? etiket.kapanis : an;
            const yeniden = store.gidenler(kum, id).some((x) => x.hedef === 'ariza_bildir');
            kuyruk(kum, id, yeniden ? 'ariza_yeniden_ac' : 'ariza_bildir', { ...(yeniden ? { gerekce: neden } : {}), ekipman: etiket.ekipman, tur: etiket.tur, bildiren: kisi.kod, aciklama: neden, baslangic: isoTr(bas) });
          }
          break;
        }
        default: throw new KuralHatasi(__('Bilinmeyen işlem.'));
      }
      return this.etiketDetay(kum, id);
    },

    // --- Tanımlar (17 Aralık 2026 kör testi) ------------------------------------------------------------------
    /** Kontrol listeleri (pasifler dahil) ve Arıza Defteri'nden gelen ana veriler (salt okunur). */
    tanimlar(kum) {
      const a = ana();
      const ozel = store.kontrolTanimlari(kum);
      return {
        kontrolListeleri: tumListeler(kum),
        /** Türü bu kurumda tanımlı olmayan maddeler: arızası deftere düşmesi için türün seçilmesi gerekir (NB-02). */
        tursuz: Object.fromEntries(Object.entries(tumListeler(kum)).map(([tip, l]) => [tip, l.filter((m) => !m.pasif && m.renk === 'kirmizi' && !a.arizaTurleri.some((t) => t.kod === m.tur && t.tip === tip && !t.pasif)).map((m) => m.kod)]).filter(([tip, l]) => l.length && a.ekipmanlar.some((e) => e.tip === tip && !e.pasif))),
        ozel: Object.keys(ozel),
        tipler: a.tipler,
        ekipmanlar: a.ekipmanlar,
        arizaTurleri: a.arizaTurleri.map(({ kod, tip, ad, kayip, pasif }) => ({ kod, tip, ad, kayip, ...(pasif ? { pasif: true } : {}) })),
        kisiler: a.kisiler.map(({ kod, ad, rol, vardiya, pasif }) => ({ kod, ad, rol, vardiya, ...(pasif ? { pasif: true } : {}) })),
        anaVeriKaynagi: ariza.acik ? 'ariza' : 'gomulu',
      };
    },
    /**
     * Listeyi düzenleyicinin gönderdiğiyle değiştirir. Gönderilen listede HİÇ olmayan aktif madde kendiliğinden pasif olmaz (K2,
     * 27 Aralık 2026): ekran açıkken başka biri eklemiş olabilir. `kapanacak`ta döner, `kapatOnay`da adı geçen pasif olur.
     * Ekranda "Kaldır" denen madde listede pasif: true ile gelir; o açık istektir, onay sorulmaz.
     */
    kontrolTanimKaydet(kum, g = {}) {
      const kisi = kisiZorunlu(g.kisi, 'tanim');
      const tip = typeof g.tip === 'string' && ana().tipler[g.tip] ? g.tip : null;
      if (!tip) throw new KuralHatasi(__('Ekipman tipi tanınmıyor.'));
      const { liste, hatalar } = kontrolListesiDogrula(kodsuzEsle(g.liste, listeTum(kum, tip)), { tip, turler: ana().arizaTurleri, onceki: listeTum(kum, tip) });
      if (hatalar.length) throw new KuralHatasi(tanimHataMetni(hatalar), { ek: { hatalar } });
      const { listeler, kapanacak } = kapatmaKapisi(kum, { [tip]: { liste, gelen: liste.slice(0, g.liste.length).map((m) => m.kod) } }, g.kapatOnay);
      store.kontrolTanimYaz(kum, tip, listeler[tip], kisi.kod, simdi());
      tanimOnbellek.delete(kum);
      return { ...this.tanimlar(kum), kapanacak };
    },
    /** Hazır listeye dönüş: hazır listede olmayan aktif madde de onaysız kalkmaz (K2); `dene` yalnız kapanacakları döndürür. */
    kontrolTanimVarsayilan(kum, g = {}) {
      const kisi = kisiZorunlu(g.kisi, 'tanim');
      const tip = typeof g.tip === 'string' && ana().tipler[g.tip] ? g.tip : null;
      if (!tip) throw new KuralHatasi(__('Ekipman tipi tanınmıyor.'));
      const hazir = KONTROL_LISTELERI[tip] ?? [], kodlar = hazir.map((m) => m.kod);
      const onceki = listeTum(kum, tip);
      const { listeler, kapanacak } = kapatmaKapisi(kum, { [tip]: { liste: [...hazir, ...onceki.filter((m) => !kodlar.includes(m.kod)).map((m) => ({ ...m, pasif: true }))], gelen: kodlar } }, g.kapatOnay, { dene: g.dene });
      // Hazır listede emniyet maddesi olmayan ama kurumun emniyet işareti koyduğu madde: işaret de onaysız kalkmaz
      const kalkan = Object.fromEntries(hazir.filter((m) => !m.emniyet && onceki.some((e) => e.kod === m.kod && e.emniyet)).map((m) => [m.kod, m.renk]));
      const { soru: emniyetSoru, liste } = emniyetKapisi(tip, listeler[tip].map((m) => (Object.hasOwn(kalkan, m.kod) ? { ...m, renk: 'kirmizi', emniyet: true } : m)), kalkan, g.emniyetOnay);
      if (g.dene) return { dene: true, kapanacak, emniyetSoru };
      if (kapanacak.onayGerekir || liste.some((m) => m.emniyet && Object.hasOwn(kalkan, m.kod))) store.kontrolTanimYaz(kum, tip, liste, kisi.kod, simdi());
      else store.kontrolTanimSil(kum, tip);
      tanimOnbellek.delete(kum);
      return { ...this.tanimlar(kum), kapanacak, emniyetSoru };
    },
    /** Excel için: tip;kod;madde;renk;emniyet;arıza türü;durum (her tip, pasifler dahil). */
    disaKontrolListeleri(kum) {
      const evetHayirD = (x) => (x ? __('evet') : __('hayır'));
      return {
        basliklar: [__('Tip'), __('Kod'), __('Madde'), __('Renk'), __('Emniyet'), __('Arıza türü'), __('Durum')],
        satirlar: Object.entries(tumListeler(kum)).flatMap(([tip, l]) => l.map((m) => [tip, m.kod, __d(m.metin), m.renk === 'kirmizi' ? __('kırmızı') : __('beyaz'), evetHayirD(m.emniyet), m.tur ?? '', m.pasif ? __('pasif') : __('aktif')])),
      };
    },
    /**
     * Excel'den içe aktarma: dosyadaki her tip için liste baştan yazılır (dosyada olmayan tip değişmez). Bir satırda hata
     * varsa hiçbir şey yazılmaz; hata satır numarasıyla döner. Önce "dene" ile önizlenir.
     * Dosyada olmayan aktif madde kendiliğinden pasif olmaz: `kapanacak` listesinde döner, `kapatOnay`da adı geçen ("tip/kod")
     * pasife alınır, ötekiler aktif kalır. Eklenen ve değişen maddeler bunu beklemez.
     * Dosyada OLMAYAN sütun var olan maddeyi değiştirmez (`eksikSutun`). Emniyet hücresi boş bırakılan emniyet maddesi işaretini
     * korur ve `emniyetSoru`da döner; `emniyetOnay`da adı geçenin işareti kalkar. "hayır" yazılan `emniyetKalkan`da gösterilir.
     */
    kontrolCsvIce(kum, g = {}) {
      const kisi = kisiZorunlu(g.kisi, 'tanim');
      if (typeof g.csv !== 'string' || !g.csv.trim()) throw new KuralHatasi(__('CSV metni gerekli.'));
      // Ortak paket (web/ice-aktarma.js): kodlama, ayraç, tırnak, başlık ve Excel satır numarası orada. Örnek satır denetimi
      // kapalı: şablon dışa aktarılan gerçek listedir, "Örnek koli…" diye başlayan madde atılmasın.
      let t;
      try {
        t = tabloOku(g.csv, { ornekDenetimi: false, alanlar: ALANLAR });
      } catch (err) {
        if (err instanceof IceAktarmaHatasi) throw new KuralHatasi(err.message);
        throw err;
      }
      if (t.eksik.includes('tip') || t.eksik.includes('metin')) throw new KuralHatasi(__('Başlıkta en az "Tip" ve "Madde" sütunları olmalı (Excel\'e aktar (CSV) ile şablon alınabilir).'));
      // Aynı alan iki sütunda ("Emniyet" ve "Safety") ve içerikleri çelişiyorsa ilki sessizce seçilmez
      const cift = ciftSutun(t, ALANLAR);
      if (cift) throw new KuralHatasi(__('"{0}" ve "{1}" sütunları aynı bilgiyi farklı veriyor; birini sil.', cift));
      if (!t.satirlar.length && !yazmaEngeli(t)) throw new KuralHatasi(__('Dosyada başlık satırından sonra en az bir madde olmalı.'));
      const norm = (x) => baslikAnahtari(x);
      const tipler = ana().tipler;
      const yakinAdlar = [], tipBellek = new Map();
      const tipBul = (x) => {
        if (tipBellek.has(x)) return tipBellek.get(x);
        // Önce kodun kendisi, sonra ad. Adın harfleri indirgenince başka tipin koduna denk gelebilir ("KİL taşıyıcı" → kil_tasiyici,
        // KIL taşıyıcının kodu): yalnız ad hiçbir tipe uymuyorsa kod sayılır ve önizlemede söylenir
        const n = norm(x), ad = (k) => [tipler[k].ad, __d(tipler[k].ad)];
        let { kayit, yakin, belirsiz } = Object.hasOwn(tipler, x.trim()) ? { kayit: x.trim() } : adEsle(Object.keys(tipler), x, ad);
        if (!kayit && !belirsiz && Object.hasOwn(tipler, n)) { kayit = n; yakin = true; }
        if (kayit && yakin) yakinAdlar.push({ yazilan: x, eslesen: __d(tipler[kayit].ad) });
        tipBellek.set(x, kayit);
        return kayit;
      };
      const var_ = (alan) => alan in t.eslesme;
      // Tanınmayan söz "hayır" ya da "aktif" sayılmaz (K5): satır numarasıyla söylenir. '' boş hücredir; tek çizgi de boş demektir.
      const sozluk = (x, evet, hayir) => (/^[-–—]*$/.test(x) ? '' : /^[✓✔☑+]$/.test(x) || evet.includes(norm(x)) ? true : hayir.includes(norm(x)) ? false : '?');
      const emniyetOku = (x) => sozluk(x, ['evet', 'e', 'yes', 'y', '1', 'true', 'dogru', 'x', 'var'], ['hayir', 'h', 'no', 'n', '0', 'false', 'yanlis', 'yok']);
      const aktifOku = (x) => sozluk(x, ['aktif', 'active', 'acik', 'kullanimda', 'evet', 'yes'], ['pasif', 'inactive', 'passive']);
      // Sonda eksik alan sağlamdır (6-04): Excel'in CSV'si 16 satırdan sonra sondaki boş hücrelerin ayracını yazmayabilir. Yalnız ortadan
      // alanı düştüğü belli olan satır (madde yerinde renk ya da durum, emniyet yerinde başka söz) alınmaz.
      const SABIT = ['kirmizi', 'red', 'beyaz', 'white', 'evet', 'hayir', 'yes', 'no', 'aktif', 'pasif', 'active', 'inactive'];
      const kaymis = (r) => SABIT.includes(norm(r.metin)) || ana().arizaTurleri.some((x) => x.kod === r.metin) || (!!r.emniyet && emniyetOku(r.emniyet) === '?');
      const kisa = new Set(t.doldurulanlar);
      // K1 (okuma kapısı): alınamayan ya da kuşkulu satır alınmaz ve dosya eksik okunduğu için HİÇBİR madde kapatılmaz (onay da
      // yetmez). Sağlam satırların eklenmesi ve güncellenmesi durmaz.
      const sorunlu = [...(yazmaEngeli(t)?.satirlar ?? []).filter((x) => x.neden !== 'dolduruldu'), ...t.satirlar.filter((x) => kisa.has(x.satir) && kaymis(x.kayit)).map((x) => ({ satir: x.satir, neden: 'alan-eksik' }))].sort((a, b) => a.satir - b.satir);
      const engel = sorunlu.length ? { satirlar: sorunlu } : null, disarida = new Set(sorunlu.map((x) => x.satir));
      const saglam = t.satirlar.filter((x) => !disarida.has(x.satir));
      const uyarilar = t.uyarilar.filter((u) => u.kod === 'ayrac-belirsiz');
      // Kısa satır notu yalnız sonuç değişebilecekse: Renk hücresi de yoksa satır yarıda kesilmiş olabilir; türü kayıtlı maddenin
      // türü siliniyorsa alan düşmüş olabilir. Excel'in yazmadığı boş son hücreler söylenmez: temiz dosyada gürültüydü (27 Aralık 2026).
      const boyu = new Map(t.satirlar.filter((x) => kisa.has(x.satir)).map((x) => [x.satir, x]));
      const kuskuluKisa = (x) => (var_('renk') && !x.kayit.renk) || (var_('tur') && !x.kayit.tur && !!x.kayit.kod && !!listeTum(kum, tipBul(x.kayit.tip)).find((m) => m.kod === x.kayit.kod)?.tur);
      const doldurulan = t.doldurulanlar.filter((n) => !disarida.has(n) && kuskuluKisa(boyu.get(n)));
      if (doldurulan.length) uyarilar.push({ kod: 'alan-dolduruldu', sayi: doldurulan.length, ilk: doldurulan[0], beklenen: t.basliklar.length });
      if (!saglam.length) {
        throw new KuralHatasi([__('Dosyadan alınabilen satır yok. Hiçbir şey değişmedi.'), ...sorunlu.slice(0, 20).map((x) => __('{0}. satır: {1}', [x.satir, kodMetni(x.neden)]))].join('\n'), { ek: { engel } });
      }
      // Alınmayan satırın kodu (okunabiliyorsa): o madde başka satıra metniyle eşlenmez
      const alinmayan = [...t.atlananlar.map((a) => a.hucreler?.[t.eslesme.kod]), ...t.satirlar.filter((x) => disarida.has(x.satir)).map((x) => x.kayit.kod)].filter(Boolean);
      const kodFarkli = [];
      const gruplar = {};
      const hatalar = [];
      for (const { satir: sira, kayit: r } of saglam) {
        const tip = tipBul(r.tip);
        if (!tip) { hatalar.push(__('{0}. satır: tip tanınmıyor ("{1}").', [sira, r.tip])); continue; }
        const rn = norm(r.renk), em = var_('emniyet') ? emniyetOku(r.emniyet) : '', ak = var_('durum') ? aktifOku(r.durum) : undefined;
        const alanHatasi = em === '?' ? 'emniyet' : ak === '?' ? 'durum' : null;
        if (alanHatasi) { hatalar.push(__('{0}. satır: {1}', [sira, tanimHataMetni([{ sira: 0, alan: alanHatasi }])])); continue; }
        const renk = ['kirmizi', 'red', 'k'].includes(rn) ? 'kirmizi' : ['beyaz', 'white', 'b'].includes(rn) ? 'beyaz' : r.renk ? rn || '?' : undefined;
        // Söylenmeyen alan undefined gider: var olan maddede değer korunur, yeni maddede beyaz, emniyetsiz, türsüz, aktif olur
        (gruplar[tip] ||= []).push({ sira, emniyetBos: var_('emniyet') && em === '', m: { kod: r.kod || undefined, metin: r.metin, renk, emniyet: em === '' ? undefined : em,
          tur: var_('tur') ? r.tur || null : undefined, pasif: ak === undefined ? undefined : ak === false } });
      }
      const sonuc = {}, emniyetSoru = [], emniyetKalkan = [], pasifKalan = [];
      let yeniVar = false;
      for (const [tip, ogeler] of Object.entries(gruplar)) {
        const eski = new Map(listeTum(kum, tip).map((m) => [m.kod, m]));
        const gelen = kodsuzEsle(ogeler.map((x) => x.m), listeTum(kum, tip), { kodFarkli, alinmayan, yakinAdlar }).map((m) => (m.renk === undefined && !eski.has(m.kod) ? { ...m, renk: 'beyaz' } : m));
        const d = kontrolListesiDogrula(gelen, { tip, turler: ana().arizaTurleri, onceki: listeTum(kum, tip) });
        for (const h of d.hatalar) hatalar.push(h.sira ? __('{0}. satır: {1}', [ogeler[h.sira - 1].sira, tanimHataMetni([{ ...h, sira: 0 }])]) : `${__d(tipler[tip].ad)}: ${tanimHataMetni([h])}`);
        if (d.hatalar.length) { sonuc[tip] = d.liste; continue; }
        const kapi = emniyetKapisi(tip, d.liste, Object.fromEntries(ogeler.flatMap((o, i) => (o.emniyetBos && eski.get(d.liste[i].kod)?.emniyet ? [[d.liste[i].kod, gelen[i].renk]] : []))), g.emniyetOnay);
        emniyetSoru.push(...kapi.soru);
        gelen.forEach((m, i) => {
          const e = eski.get(d.liste[i].kod), oge = { anahtar: `${tip}/${d.liste[i].kod}`, tip, kod: d.liste[i].kod, metin: d.liste[i].metin };
          if (!e) yeniVar = true;
          if (e?.emniyet && m.emniyet === false) emniyetKalkan.push(oge);
          if (e?.pasif && m.pasif === undefined) pasifKalan.push(oge);
        });
        sonuc[tip] = kapi.liste;
      }
      const eksikSutun = { sutunlar: ['renk', 'emniyet', 'tur', 'durum'].filter((x) => !var_(x)), yeniVar };
      const bilgi = { yakinAdlar, emniyetSoru, emniyetKalkan, pasifKalan, eksikSutun };
      if (hatalar.length) throw new KuralHatasi(hatalar.slice(0, 10).join(' '), { ek: { hatalar } });
      const { listeler, kapanacak } = kapatmaKapisi(kum, Object.fromEntries(Object.entries(gruplar).map(([tip, ogeler]) =>
        [tip, { liste: sonuc[tip], gelen: sonuc[tip].slice(0, ogeler.length).map((m) => m.kod), satirlar: ogeler.map((x) => x.sira) }])), engel ? [] : g.kapatOnay, { dene: g.dene && !engel });
      // Denemenin özeti dosyadaki listeyi (hepsi onaylanırsa; engel varsa hiçbiri kapanmadan) sayar; yazarken onaylanmayan madde aktif kalır
      Object.assign(sonuc, listeler);
      const ozet = Object.entries(sonuc).map(([tip, l]) => ({ tip, aktif: l.filter((m) => !m.pasif).length, pasif: l.filter((m) => m.pasif).length }));
      if (g.dene) return { dene: true, ozet, kapanacak, engel, uyarilar, kodFarkli, ...bilgi };
      for (const [tip, l] of Object.entries(sonuc)) store.kontrolTanimYaz(kum, tip, l, kisi.kod, simdi());
      tanimOnbellek.delete(kum);
      return { ...this.tanimlar(kum), ozet, kapanacak, engel, uyarilar, kodFarkli, ...bilgi };
    },

    etiketDetay(kum, id) {
      if (!kimlikBicimi(id, 'E')) throw new KuralHatasi(__('Etiket kimliği geçersiz.'));
      const e = store.etiketBul(kum, id);
      if (!e) throw new KuralHatasi(__('Etiket bulunamadı.'), { durum: 404, kod: 'yok' });
      return {
        ...etiketGorunumu(e),
        hedefIzi: store.hedefIzi(kum, id).map((x) => ({ zaman: isoTr(x.zaman), kisiAd: kisiBul(x.kisi)?.ad ?? x.kisi, eski: x.eski, yeni: x.yeni })),
        /** Sorumlu değişiklikleri (kim, kimden kime): ön test kararı 18 Aralık 2026. */
        sorumluIzi: store.sorumluIzi(kum, id).map((x) => ({ zaman: isoTr(x.zaman), kisi: x.kisi, kisiAd: kisiBul(x.kisi)?.ad ?? x.kisi, eski: x.eski, eskiAd: x.eski ? kisiBul(x.eski)?.ad ?? x.eski : null, yeni: x.yeni, yeniAd: x.yeni ? kisiBul(x.yeni)?.ad ?? x.yeni : null })),
        asamaIzi: store.asamaIzi(kum, id).map((x) => ({ zaman: isoTr(x.zaman), kisiAd: kisiBul(x.kisi)?.ad ?? x.kisi, eski: x.eski, yeni: x.yeni, neden: x.neden, not: x.notu })),
        sureler: asamaSureleri(e, store.asamaIzi(kum, id), simdi()),
        etiketsiz: e.durum === 'acik' ? etiketsizler(kum, e.ekipman).get(e.ekipman) ?? [] : [],
        gonderimler: store.gidenler(kum, id).map((x) => ({ id: x.id, hedef: x.hedef, durum: x.durum, deneme: x.deneme, hata: x.son_hata, govde: x.govde, sonuc: x.sonuc, zaman: isoTr(x.guncelleme) })),
      };
    },

    /** Etiket listesinin ve dışa aktarmanın ortak süzgeci (adresteki sorgudan). */
    etiketSuzgeci(q = {}) {
      const durum = ['acik', 'kapali'].includes(q.durum) ? q.durum : undefined;
      const renk = RENKLER[q.renk] ? q.renk : undefined;
      if (q.ekipman) ekipmanZorunlu(q.ekipman);
      if (q.sorumlu && !kisiBul(q.sorumlu)) throw new KuralHatasi(__('Sorumlu kişi tanınmıyor.'));
      const geciken = q.geciken === true || q.geciken === 'true' || q.geciken === '1';
      return { durum, renk, ekipman: q.ekipman || undefined, sorumlu: q.sorumlu || undefined, gecikenBugun: geciken ? istanbulGunu(simdi()) : undefined };
    },

    /** Liste en çok ETIKET_SAYFA satır döner; toplam ve devamiVar kesildiğini söyler, atla ile devamı istenir (NB-09). */
    etiketler(kum, q = {}, { limit = ETIKET_SAYFA } = {}) {
      const suzgec = this.etiketSuzgeci(q);
      if (q.atla != null && q.atla !== '' && !/^\d{1,6}$/.test(String(q.atla))) throw new KuralHatasi(__('atla 0 ya da pozitif tam sayı olmalı.'));
      const atla = Number(q.atla || 0);
      const etiketler = store.etiketler(kum, { ...suzgec, oncelikBugun: istanbulGunu(simdi()), limit, atla }).map(etiketGorunumu);
      const toplam = store.etiketSayisi(kum, suzgec);
      return { toplam, devamiVar: atla + etiketler.length < toplam, etiketler };
    },

    /** Fotoğraf: yalnız JPEG (arayüz telefonda küçültüp JPEG'e çevirir), en çok 1,5 MB. Başlık baytları denetlenir. */
    fotoKaydet(kum, id, veri) {
      if (!kimlikBicimi(id, 'E')) throw new KuralHatasi(__('Etiket kimliği geçersiz.'));
      const e = store.etiketBul(kum, id);
      if (!e) throw new KuralHatasi(__('Etiket bulunamadı.'), { durum: 404, kod: 'yok' });
      if (!Buffer.isBuffer(veri) || veri.length < 100) throw new KuralHatasi(__('Fotoğraf boş.'));
      if (veri.length > FOTO_SINIRI) throw new KuralHatasi(__('Fotoğraf çok büyük.'), { durum: 413 });
      if (!(veri[0] === 0xff && veri[1] === 0xd8 && veri[2] === 0xff && veri.at(-2) === 0xff && veri.at(-1) === 0xd9)) throw new KuralHatasi(__('Fotoğraf JPEG olmalı.'), { durum: 415 });
      hak(kum, 'foto');
      store.fotoYaz(kum, id, veri);
      return { tamam: true };
    },
    fotoOku(kum, id) {
      if (!kimlikBicimi(id, 'E')) throw new KuralHatasi(__('Etiket kimliği geçersiz.'));
      const v = store.fotoOku(kum, id);
      if (!v) throw new KuralHatasi(__('Fotoğraf yok.'), { durum: 404, kod: 'yok' });
      return v;
    },

    // ---------------------------------------------------------------------------------------------
    // V2: duruş kaydı, OEE ve 6 büyük kayıp, güvenilirlik, A3 taslağı
    // ---------------------------------------------------------------------------------------------

    /**
     * Elle duruş kaydı (6 büyük kaybın herhangi biri). Süre verilirse kapanmış kaydedilir; "devam" ise sonra bitirilir.
     * Arıza Defteri'ne gerçek kayıt olarak gider (giden kutusu); planlı bakım buradan girilmez.
     */
    durusKaydet(kum, g = {}) {
      const e = aktifEkipman(g.ekipman);
      // Planlı bakım (AD-04): tür tipin önekiyle <ÖNEK>-PLN'dir, kayıp sayılmaz; teknisyen ya da mühendislik yöneticisi girer.
      const planli = g.planli === true;
      const kisi = kisiZorunlu(g.kisi, planli ? 'planli_bakim' : 'kontrol');
      const onek = ana().tipler[e.tip]?.onek;
      if (planli && g.devam === true) throw new KuralHatasi(__('Planlı bakım bitince girilir; süresini yaz.'));
      if (planli && !onek) throw new KuralHatasi(__('Bu ekipman tipinin öneki alınamadı; Arıza Defteri 0.5.0 ya da sonrası gerekir.'));
      const t = planli ? { kod: `${onek}-PLN`, kayip: 'planli' } : ana().arizaTurleri.find((x) => x.kod === g.tur && x.tip === e.tip);
      if (!t) throw new KuralHatasi(__('Duruş türü bu ekipman tipine ait değil.'));
      if (t.pasif) throw new KuralHatasi(__('Bu duruş türü pasife alınmış.'), { kod: 'pasif' });
      const devam = g.devam === true;
      // Bir ekipman aynı anda bir kez durur: süren kayıt varken ikincisi aynı süreyi iki kez sayar.
      const suren = devam ? store.duruslar(kum, { ekipman: e.kod, acik: true, limit: 1 })[0] : null;
      if (suren) throw new KuralHatasi(__('{0} için süren bir duruş kaydı zaten var; önce onu ekipman kartından bitir.', [e.kod]), { durum: 409, kod: 'suruyor', ek: { durus: suren.id } });
      let sure = null;
      if (!devam) {
        sure = Number(g.sureDk);
        if (!Number.isInteger(sure) || sure < 1 || sure > 600) throw new KuralHatasi(__('Süre 1 ile 600 dakika arasında bir tam sayı olmalı (sürüyorsa "devam ediyor" seç).'));
      }
      const aciklama = metin(g.aciklama, __('Açıklama'));
      const an = simdi();
      // Başlangıç verilmezse duruş az önce bitmiş (ya da şimdi başlamış) sayılır; verilirse doğru saate ve vardiyaya yazılır.
      let baslangic = devam ? an : an - sure * 60_000;
      if (g.baslangic != null) {
        const p = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(String(g.baslangic));
        if (!p || !gecerliGun(p[1])) throw new KuralHatasi(__('Başlangıç zamanı geçersiz.'));
        baslangic = anMs(p[1], Number(p[2]), Number(p[3]));
        if (baslangic > an) throw new KuralHatasi(__('Başlangıç gelecekte olamaz.'));
        if (baslangic < an - 7 * 86400e3) throw new KuralHatasi(__('Başlangıç en çok 7 gün geriye girilebilir.'));
        if (!devam && baslangic + sure * 60_000 > an) throw new KuralHatasi(__('Duruş gelecekte bitemez: başlangıcı ya da süreyi düzelt (sürüyorsa "devam ediyor" seç).'));
      }
      const bitis = devam ? null : baslangic + sure * 60_000;
      // Ekipman aynı dakikada iki kez duramaz: iki kişi aynı arızayı girince süre iki kez sayılıyordu.
      const cakisan = store.cakisanDurus(kum, e.kod, baslangic, bitis, planli);
      if (cakisan) {
        throw new KuralHatasi(__('{0} için bu saatlerde kayıtlı bir duruş var ({1} – {2}). Aynı duruşsa yeniden girme; değilse başlangıç saatini düzelt.', [e.kod, isoTr(cakisan.baslangic).slice(5, 16).replace('T', ' '), cakisan.bitis ? isoTr(cakisan.bitis).slice(11, 16) : __('sürüyor')]), { durum: 409, kod: 'cakisiyor', ek: { durus: cakisan.id } });
      }
      hak(kum, 'durus');
      const id = store.durusEkle(kum, { ekipman: e.kod, tur: t.kod, kayip: t.kayip, kisi: kisi.kod, baslangic, bitis, aciklama, olusturma: an });
      kuyruk(kum, null, 'ariza_bildir', { ekipman: e.kod, tur: t.kod, bildiren: kisi.kod, aciklama: (planli ? __('Nabız planlı bakım {0}{1}', [id, aciklama ? `: ${aciklama}` : '']) : __('Nabız duruş kaydı {0}{1}', [id, aciklama ? `: ${aciklama}` : ''])).slice(0, 300), baslangic: isoTr(baslangic) }, id);
      if (!devam) kuyruk(kum, null, 'ariza_kapat', { cozen: kisi.kod, islem: aciklama || (planli ? __('Periyodik bakım yapıldı') : __('Nabız duruş kaydı')), bitis: isoTr(bitis) }, id);
      return this.durusDetay(kum, id);
    },

    durusBitir(kum, id, g = {}) {
      if (!kimlikBicimi(id, 'D')) throw new KuralHatasi(__('Duruş kimliği geçersiz.'));
      const d = store.durusBul(kum, id);
      if (!d) throw new KuralHatasi(__('Duruş bulunamadı.'), { durum: 404, kod: 'yok' });
      const kisi = kisiZorunlu(g.kisi, 'durus_bitir', d);
      const not = metin(g.not, __('Yapılan işlem'), { zorunlu: true });
      const an = simdi();
      if (!store.durusBitir(kum, id, an, kisi.kod)) throw new KuralHatasi(__('Duruş zaten bitmiş.'), { durum: 409, kod: 'kapali' });
      kuyruk(kum, null, 'ariza_kapat', { cozen: kisi.kod, islem: not, bitis: isoTr(an) }, id);
      return this.durusDetay(kum, id);
    },

    durusDetay(kum, id) {
      const d = store.durusBul(kum, id);
      if (!d) throw new KuralHatasi(__('Duruş bulunamadı.'), { durum: 404, kod: 'yok' });
      return { ...durusGorunumu(d), gonderimler: store.gidenler(kum, id).map((x) => ({ id: x.id, hedef: x.hedef, durum: x.durum, hata: x.son_hata, govde: x.govde, sonuc: x.sonuc })) };
    },

    /**
     * OEE + 6 büyük kayıp + Pareto (Arıza Defteri verisinden). Paylaşılan veri dakikada bir hesaplanır. Arıza Defteri'ne
     * gitmeyen alanda (deneme alanı, bağlantısız kurulum) elle girilen bitmiş duruşlar üstüne eklenir; gönderilen alanda
     * eklenmez, çünkü kayıt Arıza Defteri'nden zaten gelir (çift sayılmaz).
     */
    async kayipAnalizi(kum, q = {}) {
      disZorunlu(ariza, 'Arıza Defteri');
      const gun = [7, 30, 90].includes(Number(q.gun)) ? Number(q.gun) : 30;
      const rapor = (u, o, duruslar = []) => {
        const a = ana();
        const satirlar = duruslar.length ? durusEkle(u.satirlar, duruslar, { ekipmanlar: a.ekipmanlar, tipler: a.tipler, simdi: simdi() }) : u.satirlar;
        const oee = oeeRaporu(satirlar, u.tipler, a.ekipmanlar);
        const kayiplar = o.kayiplar.map((k) => ({ ...k }));
        const pareto = o.pareto.map((p) => ({ ...p }));
        for (const d of duruslar) {
          const dk = Math.round((d.bitis - d.baslangic) / 60_000);
          const k = kayiplar.find((x) => x.kod === d.kayip);
          if (k) { k.adet++; k.durusDk += dk; }
          let p = pareto.find((x) => x.kod === d.tur);
          if (!p) { p = { kod: d.tur, adet: 0, durusDk: 0, ad: a.arizaTurleri.find((t) => t.kod === d.tur)?.ad ?? d.tur, kayip: d.kayip }; pareto.push(p); }
          p.adet++;
          p.durusDk += dk;
        }
        if (duruslar.length) {
          pareto.sort((x, y) => y.durusDk - x.durusDk || y.adet - x.adet);
          const toplam = pareto.reduce((t, p) => t + p.durusDk, 0) || 1;
          let kum2 = 0;
          for (const p of pareto) { kum2 += p.durusDk; p.pay = p.durusDk / toplam; p.kumulatif = kum2 / toplam; }
        }
        // sureDk: kaybın yediği süre. Duruş kayıplarında kaydın süresi; hız ve kalitede kayıt süresi değil OEE'nin kendi kaybı
        // (aynı ekranda "en büyük kayıp hız" derken listede "Hız düşüklüğü 0 dk" yazıyordu).
        for (const k of kayiplar) k.sureDk = DURUS_KAYIPLARI.has(k.kod) ? k.durusDk : oee.depo.kayipDk[k.kod] ?? k.durusDk;
        const kayitliDurusDk = kayiplar.filter((k) => DURUS_KAYIPLARI.has(k.kod)).reduce((t, k) => t + k.durusDk, 0);
        return {
          yerelDurus: duruslar.length,
          /** Kayıtlı duruşun OEE'ye girmeyen kısmı: planlı kullanım süresinin dışında kalan ya da vardiyası henüz bitmemiş. */
          oeeDisiDurusDk: Math.max(0, kayitliDurusDk - oee.depo.durusDk),
          donemGun: gun,
          /** Bu dönemde vardiya üretimi (iş adedi) girilmiş mi? Girilmemişse OEE hesaplanamaz, kullanılabilirlik gösterilir (NB-05). */
          uretimVar: u.satirlar.length > 0,
          kullanilabilirlik: depoKullanilabilirligi(o.ekipmanlar),
          oee,
          dunyaSinifi: DUNYA_SINIFI,
          kayiplar: kayiplar.sort((x, y) => y.sureDk - x.sureDk),
          pareto: pareto.slice(0, PARETO_SINIRI),
          /** Listede gösterilmeyen türler: tür sayısı, süre ve kayıt toplamı (kümülatif pay bütün türlere göredir). */
          paretoDiger: pareto.length > PARETO_SINIRI ? pareto.slice(PARETO_SINIRI).reduce((t, p) => ({ tur: t.tur + 1, durusDk: t.durusDk + p.durusDk, adet: t.adet + p.adet }), { tur: 0, durusDk: 0, adet: 0 }) : null,
          ekipmanlar: o.ekipmanlar.map(({ kod, ad, arizaSayisi, durusDk, mttrDk, mtbfSaat, kullanilabilirlik }) => ({ kod, ad, arizaSayisi, durusDk, mttrDk, mtbfSaat, kullanilabilirlik: kullanilabilirlik ?? null })),
        };
      };
      const ham = await onbellekli(`kayip:${gun}`, 60_000, () => dis(async () => {
        const [u, o] = await Promise.all([ariza.uretim(gun), ariza.ozet(gun)]);
        return { u, o, rapor: rapor(u, o) };
      }));
      const yerel = kum === 'ana' && ariza.yazabilir ? []
        : store.duruslar(kum, { bas: anMs(gunEkle(istanbulGunu(simdi()), -(gun - 1))), limit: null }).filter((d) => d.bitis && d.kayip !== 'planli');
      return yerel.length ? rapor(ham.u, ham.o, yerel) : ham.rapor;
    },

    /**
     * Ekipman OEE ayrıntısı (17 Aralık 2026 kör testi): seçilen tarih aralığında (en çok 365 gün) ve isteğe bağlı vardiyada
     * OEE bileşenleri, nasıl hesaplandığının sayıları, günlük ve vardiya kırılımı, o dönemin arıza/duruş kayıtları ve kontrol
     * sonuçları. Arıza Defteri'nden ekipmanın üretimi gün sayısıyla alınır, aralık ve vardiya burada süzülür.
     */
    async ekipmanOee(kum, kod, q = {}) {
      disZorunlu(ariza, 'Arıza Defteri');
      const e = ekipmanZorunlu(kod);
      const bugun = istanbulGunu(simdi());
      const bit = q.bit ? String(q.bit) : bugun;
      const bas = q.bas ? String(q.bas) : gunEkle(bit, -29);
      if (!gecerliGun(bas) || !gecerliGun(bit)) throw new KuralHatasi(__('Tarih YYYY-AA-GG biçiminde olmalı.'));
      if (bas > bit) throw new KuralHatasi(__('Başlangıç tarihi bitişten sonra olamaz.'));
      if (bit > bugun) throw new KuralHatasi(__('Bitiş tarihi bugünden sonra olamaz.'));
      const geri = gunFarki(bas, bugun) + 1;
      if (geri > 365) throw new KuralHatasi(__('En çok son 365 gün seçilebilir.'));
      const vardiya = q.vardiya == null || q.vardiya === '' ? null : Number(q.vardiya);
      if (vardiya != null && ![1, 2, 3].includes(vardiya)) throw new KuralHatasi(__('Vardiya 1, 2 ya da 3 olmalı.'));
      const [u, k] = await dis(() => Promise.all([
        onbellekli(`uretim:${kod}:${geri}`, 60_000, () => ariza.uretim(geri, kod)),
        onbellekli(`arizalar:${kod}:${bas}:${bit}`, 60_000, () => ariza.arizalarDonem(kod, gunEkle(bas, -ONCEKI_GUN), gunEkle(bit, 1))), // +1: gece yarısını aşan vardiyanın 00:30'daki arızası son güne aittir
      ]));
      const a = ana();
      const aralikta = (s) => s.ekipman === kod && s.gun >= bas && s.gun <= bit;
      let satirlar = u.satirlar.filter(aralikta);
      // Gönderilmeyen alanda (deneme alanı) elle girilen bitmiş duruşlar da OEE'ye girer (Kayıp ekranıyla aynı kural)
      const yerel = kum === 'ana' && ariza.yazabilir ? []
        : store.duruslar(kum, { ekipman: kod, bas: anMs(gunEkle(bas, -ONCEKI_GUN)), limit: null }).filter((d) => d.bitis && d.kayip !== 'planli' && d.baslangic < anMs(gunEkle(bit, 2)));
      if (yerel.length) satirlar = durusEkle(satirlar, yerel, { ekipmanlar: a.ekipmanlar, tipler: a.tipler, simdi: simdi() }).filter(aralikta);
      const secili = vardiya ? satirlar.filter((s) => s.vardiya === vardiya) : satirlar;
      const ozet = oeeTopla(secili, u.tipler);
      const tip = u.tipler[e.tip] ?? {};
      // Kayıt listesi duruş dakikasıyla aynı kuralı izler (1 Ocak 2027): arıza bir kez, başladığı vardiyada sayılır; dakikası sürdüğü
      // her vardiyaya kesiştiği kadar yazılır. Önceden yalnız başladığı vardiyada aranıyordu: "duruş 480 dk" altında liste boştu.
      // Pencere de duruş kartınındır: seçilen günlerin vardiyaları (23:00'te başlayan gece bittiği güne aittir). Vardiya dışı saat ve
      // ekipmanın çalışmadığı vardiya karta girmediği için listeye de dakika yazmaz.
      const satirVar = new Set(satirlar.map((s) => `${s.gun}|${s.vardiya}`)), calisir = u.tipler[e.tip]?.vardiyalar;
      const sayilir = (v) => v.gun >= bas && v.gun <= bit && (!vardiya || v.no === vardiya)
        && (satirVar.has(`${v.gun}|${v.no}`) || (calismaGunu(v.gun) && (!calisir || calisir.includes(v.no))));
      // Planlı bakım sürerken geçen duruş, Arıza Defteri'nin durus_dk'sı gibi sayılmaz: bakım planlı süreden zaten düşülmüştür
      const bakimlar = bakimAraliklari(k.kayitlar, simdi());
      const kayitlar = [...k.kayitlar,
        ...yerel.map((d) => ({ id: d.id, tur: { kod: d.tur, ad: a.arizaTurleri.find((t) => t.kod === d.tur)?.ad ?? d.tur },
          kayip: { kod: d.kayip }, vardiya: vardiyaBul(d.baslangic).no, baslangic: isoTr(d.baslangic), bitis: isoTr(d.bitis), sure_dk: Math.round((d.bitis - d.baslangic) / 60_000), yerel: true }))]
        .map((x) => {
          const b = Date.parse(x.baslangic), s = x.bitis ? Date.parse(x.bitis) : x.sure_dk != null ? b + x.sure_dk * 60_000 : simdi(); // süren kayıt: şu ana kadar
          const ms = araliktakiVardiyalar(Math.max(b, anMs(gunEkle(bas, -1))), Math.min(s, simdi(), anMs(gunEkle(bit, 2)))).reduce((t, v) => t + (sayilir(v) ? v.ortakMs - (x.kayip.kod === 'planli' ? 0 : ortakMs(bakimlar, Math.max(b, v.bas), Math.min(s, simdi(), v.bit))) : 0), 0);
          const { gun } = vardiyaBul(b);
          return { ...x, basladi: gun >= bas && gun <= bit && (!vardiya || x.vardiya === vardiya), dilimDk: Math.round(ms / 60_000) };
        }).filter((x) => x.basladi || x.dilimDk > 0);
      const turler = new Map();
      for (const x of kayitlar) {
        const t = turler.get(x.tur.kod) ?? { kod: x.tur.kod, ad: x.tur.ad, kayip: x.kayip.kod, adet: 0, sureDk: 0, oncedenDk: 0 };
        if (x.basladi) t.adet++; else t.oncedenDk += x.dilimDk;
        t.sureDk += x.dilimDk;
        turler.set(x.tur.kod, t);
      }
      const kontroller = store.kontroller(kum, { ekipman: kod, bas: anMs(bas) })
        .filter((x) => x.gun <= bit && (!vardiya || x.vardiya === vardiya));
      const gruplu = (anahtar) => [...secili.reduce((m, s) => m.set(anahtar(s), [...(m.get(anahtar(s)) ?? []), s]), new Map())];
      return {
        ekipman: { kod: e.kod, ad: e.ad, tip: e.tip, tipAd: a.tipler[e.tip]?.ad },
        bas, bit, vardiya, gunSayisi: gunFarki(bas, bit) + 1,
        ozet,
        // "Nasıl hesaplandı?" için girdiler: ekrandaki her oran bu sayılardan yeniden hesaplanabilir
        hesap: { idealHiz: tip.idealHiz ?? null, birim: tip.birim ?? null, cevrimSn: tip.idealHiz ? Math.round(3600 / tip.idealHiz * 10) / 10 : null,
          calismaDk: ozet.planliDk - ozet.durusDk, vardiyaSayisi: secili.length },
        gunluk: gruplu((s) => s.gun).sort(([x], [y]) => x.localeCompare(y)).map(([g, l]) => ({ gun: g, ...oeeTopla(l, u.tipler) })),
        vardiyalar: [1, 2, 3].map((no) => ({ no, ...oeeTopla(satirlar.filter((s) => s.vardiya === no), u.tipler), satir: satirlar.filter((s) => s.vardiya === no).length })).filter((x) => x.satir),
        turler: [...turler.values()].sort((x, y) => y.sureDk - x.sureDk),
        kayitlar: kayitlar.sort((x, y) => String(y.baslangic).localeCompare(String(x.baslangic))).slice(0, 50),
        kayitSayisi: kayitlar.length,
        // Yeniden eskiye gelir: en eskisi dönemden önceyse kesilen yalnız geriye bakış kısmıdır
        kayitKesildi: !!k.devamiVar && !k.kayitlar.some((x) => vardiyaBul(Date.parse(x.baslangic)).gun < bas),
        kontrol: { toplam: kontroller.length, sorunlu: kontroller.filter((x) => x.sonuc.some((m) => m.durum === 'nok')).length },
      };
    },

    /**
     * Dışa aktarma (Excel'de açılan CSV): etiketler, ekrandaki süzgeç ve sırayla, BÜTÜN satırlar (sınır yok, K2). Satırlar `parcalar()`
     * ile sayfa sayfa üretilir ve akışla yazılır (app.js csvAkisi): 320 MB'lık kapta bütün listeyi belleğe almak 100.000 etikette
     * süreci düşürüyordu (27 Aralık 2026, ikinci tur). Süzgeç hatası ilk parçadan önce fırlar.
     */
    disaEtiketler(kum, q = {}, { sayfa = 500 } = {}) {
      const idler = store.etiketKimlikleri(kum, { ...this.etiketSuzgeci(q), oncelikBugun: istanbulGunu(simdi()) });
      const an = simdi();
      const ASAMA = { acik: __('Açık'), atandi: __('Atandı'), mudahale: __('Müdahalede'), beklemede: __('Beklemede'), onay: __('Onay bekliyor'), kapali: __('Kapalı') };
      function* parcalar() {
        for (let i = 0; i < idler.length; i += sayfa) {
          const liste = store.etiketSayfasi(kum, idler.slice(i, i + sayfa)).map(etiketGorunumu);
          // Aşama süreleri (17 Aralık 2026): bekleme, iş ve beklemede süreleri sayfa başına tek sorguyla
          const izler = new Map();
          for (const x of store.asamaIzleri(kum, liste.map((e) => e.id))) { if (!izler.has(x.etiket)) izler.set(x.etiket, []); izler.get(x.etiket).push(x); }
          yield liste.map((e) => {
            const sr = asamaSureleri({ ...e, olusturma: Date.parse(e.olusturma), kapanis: e.kapanis ? Date.parse(e.kapanis) : null }, izler.get(e.id) ?? [], an);
            return [e.id, e.ekipman, __d(e.ekipmanAd), __d(e.renkAd), e.durum === 'acik' ? __('Açık') : __('Kapalı'), __d(e.aciklama), e.maddeMetni && __d(e.maddeMetni), e.kisiAd,
              e.olusturma?.slice(0, 16).replace('T', ' '), e.sorumluAd, e.hedef, evetHayir(e.gecikti), e.gecikmeGun, evetHayir(e.durus), e.kapatanAd, e.kapanis?.slice(0, 16).replace('T', ' '), e.kapatmaNotu && __d(e.kapatmaNotu), e.arizaId, e.ilkHedef, e.erteleme,
              ASAMA[e.asama] ?? e.asama, sr.beklemeDk, sr.isDk, sr.beklemedeDk, e.ret];
          });
        }
      }
      return {
        basliklar: [__('Etiket no'), __('Ekipman kodu'), __('Ekipman'), __('Renk'), __('Durum'), __('Açıklama'), __('Kontrol maddesi'), __('Açan'), __('Açılış'), __('Sorumlu'), __('Hedef'), __('Gecikti'), __('Gecikme (gün)'), __('Duruş'), __('Kapatan'), __('Kapanış'), __('Kapatma notu'), __('Arıza Defteri kaydı'), __('İlk hedef'), __('Erteleme'),
          __('Aşama'), __('Bekleme (dk)'), __('İş süresi (dk)'), __('Beklemede (dk)'), __('Reddedilme')],
        parcalar,
        /** Bütün satırlar tek dizide: yalnız küçük liste ve test için. */
        get satirlar() { return [...parcalar()].flat(); },
      };
    },
    async disaOee(kum, q = {}) {
      const k = await this.kayipAnalizi(kum, q);
      const yuzde = (x) => (x == null ? null : Math.round(x * 1000) / 10);
      const satir = (ad, kod, o) => [kod, __d(ad), k.donemGun, o.planliDk, o.durusDk, o.uretilen, o.hatali, yuzde(o.kullanilabilirlik), yuzde(o.performans), yuzde(o.kalite), yuzde(o.oee), o.uyari === 'performans_100_ustu' ? __('Performans %100 üstü: ideal çevrim süresini denetleyin') : ''];
      return {
        basliklar: [__('Kod'), __('Ekipman'), __('Dönem (gün)'), __('Planlı süre (dk)'), __('Duruş (dk)'), __('Üretilen'), __('Hatalı'), __('Kullanılabilirlik (%)'), __('Performans (%)'), __('Kalite (%)'), 'OEE (%)', __('Uyarı')],
        satirlar: [...k.oee.ekipman.map((e) => satir(e.ad, e.kod, e)), satir(__('Depo toplamı'), '', k.oee.depo)],
      };
    },

    /** Nabız Analiz (Python) raporu: tür başına β ve sınıf, tip başına bakım aralığı önerisi. 10 dakikalık önbellek. */
    async guvenilirlik() {
      disZorunlu(analiz, 'Nabız Analiz');
      return onbellekli('guvenilirlik', 10 * 60_000, () => dis(() => analiz.guvenilirlik()));
    },

    /** Bir arıza türü için A3 taslağı. Güvenilirlik alınamazsa taslak yine çıkar (o bölüm "alınamadı" der). */
    async a3(tur, q = {}) {
      disZorunlu(ariza, 'Arıza Defteri');
      const t = ana().arizaTurleri.find((x) => x.kod === tur);
      if (!t) throw new KuralHatasi(__('Arıza türü bulunamadı.'), { durum: 404, kod: 'yok' });
      const gun = [30, 90, 180].includes(Number(q.gun)) ? Number(q.gun) : 180; // gerçek sıklıkta bir tür 90 günde birkaç kez görülür
      const [kayitlar, o, b] = await dis(() => Promise.all([ariza.turKayitlari(tur, gun), ariza.ozet(gun), ariza.bulgular(gun)]));
      let gv = null, aralik = null;
      if (analiz.acik) {
        try {
          const r = await this.guvenilirlik();
          gv = r.turler.find((x) => x.tur === tur) ?? null;
          aralik = r.tipler.find((x) => x.tip === t.tip) ?? null;
        } catch { /* analiz servisi yoksa taslak yine çıkar */ }
      }
      return a3Taslagi({
        tur, turBilgi: { ...t, tipAd: ana().tipler[t.tip]?.ad }, kayitlar: kayitlar.kayitlar, pareto: o.pareto,
        guvenilirlik: gv, aralik, bulgular: b.bulgular, donemGun: gun,
      });
    },

    /**
     * Planlı bakım tablosu (V3): Arıza Defteri takvimi + sayaç + Nabız Analiz önerisi. Analiz kapalıysa öneri sütunu boş.
     * Paylaşılan veri: dakikada bir.
     */
    async bakimDurumu() {
      disZorunlu(ariza, 'Arıza Defteri');
      return onbellekli('bakim', 60_000, async () => {
        const [o, o180] = await dis(() => Promise.all([ariza.ozet(30), ariza.ozet(180)]));
        let oneriler = null;
        if (analiz.acik) { try { oneriler = (await this.guvenilirlik()).tipler; } catch { oneriler = null; } }
        const bugun = istanbulGunu(simdi());
        const tablo = bakimTablosu(o.ekipmanlar, oneriler, bugun);
        const a = ana();
        const sapma = ekipmanSapmalari(o180.ekipmanlar).map((x) => ({ ...x, tipAd: a.tipler[x.tip]?.ad ?? x.tip }));
        return { gun: bugun, oneriVar: !!oneriler, ...tablo, takvim: bakimTakvimi(tablo.satirlar, a.tipler, bugun), sapma, sapmaDonemGun: 180 };
      });
    },

    /** Otonom bakım olgunluğu (7 adım), tip başına; son 30 günün kontrol ve etiketlerinden. */
    *olgunlukUret(kum) {
      const an = simdi();
      const bugun = istanbulGunu(an);
      const gunSayisi = kayitliDonem(kum, 30, bugun);
      const bas = anMs(gunEkle(bugun, -(gunSayisi - 1)));
      const a = ana();
      const { gruplar: kontroller } = yield* kontrolSay(kum, bas, enAzSure((tip) => listeBul(tip).length));
      const etiketler = new Map(); // aynı cevapları veren etiketler tek satırda, adet ile
      let n = 0;
      for (const { hedef, kapanis, ...x } of store.olgunlukEtiketAkisi(kum, bas)) {
        if (!(++n % ADIM)) yield;
        // Tarih yerine ölçütün sorduğu cevap: hedef gününde mi kapandı, açık ve hedefi geçti mi (gün gün gruplamak on binlerce satırdı)
        x.zamaninda = !hedef || (x.durum === 'kapali' && istanbulGunu(kapanis) <= hedef); x.gecikti = geciktiMi({ durum: x.durum, hedef }, bugun);
        const k = `${x.ekipman}|${x.renk}|${x.madde}|${x.durum}|${x.kontrol}|${x.zamaninda}|${x.gecikti}`, g = etiketler.get(k);
        if (g) g.adet++; else etiketler.set(k, { ...x, adet: 1, emniyet: emniyetMaddesi(kum, x) });
      }
      return {
        donemGun: gunSayisi,
        tipler: olgunluk({ kontroller, etiketler: [...etiketler.values()],
          ekipmanlar: a.ekipmanlar, tipler: a.tipler, bugun, simdi: an, gunSayisi }),
      };
    },

    /**
     * Mühendislik yöneticisinin sabah özeti (bildirim metni ve önizleme): geciken etiketler, sorumlusuz kırmızılar, gecikme kimde, geciken bakım.
     * kisiOlcu: "gecikme kimde" (kişi başına toplam) yalnız mühendislik yöneticisine (ön test kararı 18 Aralık 2026); varsayılan kapalı.
     */
    async sabahOzeti(kum, { kisiOlcu = false } = {}) {
      const bugun = istanbulGunu(simdi());
      const acik = store.etiketler(kum, { durum: 'acik', limit: null });
      const gecikenler = acik.filter((e) => geciktiMi(e, bugun)).map(etiketGorunumu);
      const sorumsuzKirmizilar = acik.filter((e) => e.renk === 'kirmizi' && !e.sorumlu).map(etiketGorunumu);
      const sorumluYuku = !kisiOlcu ? [] : [...Map.groupBy(gecikenler.filter((e) => e.sorumlu), (e) => e.sorumluAd)].map(([ad, l]) => ({ ad, geciken: l.length }))
        .sort((x, y) => y.geciken - x.geciken);
      // Takvime göre geciken planlı bakımlar (Arıza Defteri'ne ulaşılamazsa özet yine gider, bakım satırı olmaz)
      let gecikenBakimlar = [];
      if (ariza.acik) { try { gecikenBakimlar = (await this.bakimDurumu()).satirlar.filter((x) => x.durum === 'gecikti'); } catch { gecikenBakimlar = []; } }
      return { gun: bugun, kisiOlcu, ...sabahOzeti({ gecikenler, sorumsuzKirmizilar, sorumluYuku, gecikenBakimlar }, { bugun, uygulamaUrl: appUrl }) };
    },

    /**
     * Yönetici özeti: kontrol uyumu, açık etiketler, kapanma süreleri, en sık sorunlu maddeler.
     * kisiOlcu: kişiyi değerlendiren bölümler ("hızlı kontrol yapan kişiler", sorumlu başına yük) yalnız şefe (ön test kararı
     * 18 Aralık 2026). Varsayılan kapalı: yeni bir çağıran (MCP gibi) kimliği bilinmeyen birine kişi kırılımı açmasın.
     */
    *ozetUret(kum, q = {}, { kisiOlcu = false } = {}) {
      const gunSayisi = [1, 7, 30].includes(Number(q.gun)) ? Number(q.gun) : 7;
      const an = simdi();
      const bugun = istanbulGunu(an);
      const bas = anMs(gunEkle(bugun, -(gunSayisi - 1)));
      const a = ana();
      const { gruplar: kontroller, kisiler: hizliKisiler, maddeler } = yield* kontrolSay(kum, bas, enAzSure((tip) => listeAktif(kum, tip).length));
      const uyumGun = kayitliDonem(kum, gunSayisi, bugun);
      const uyum = kontrolUyumu(kontroller, a.ekipmanlar, a.tipler, { bugun, simdi: an, gunSayisi: uyumGun });
      const bugunUyum = kontrolUyumu(kontroller, a.ekipmanlar, a.tipler, { bugun, simdi: an, gunSayisi: 1 });
      // Dönem etiketi ve kapanma süresi veritabanında sayılır: sınırlı listeden sayılınca 20.001. etikette eksik çıkıyordu (K2)
      const donem = new Map(store.etiketDonemOzeti(kum, bas).map((x) => [x.renk, x]));
      yield;
      const acik = store.acikEtiketAlanlari(kum); yield;
      // Ekranda gösterilen birkaç etiket: üç liste tek sorguda okunur
      const enEski = acik.slice().sort((x, y) => x.olusturma - y.olusturma).slice(0, 5);
      const ertelenen = acik.filter((e) => e.erteleme).sort((x, y) => x.ilkHedef.localeCompare(y.ilkHedef)).slice(0, 10);
      const geciken = acik.filter((e) => geciktiMi(e, bugun)).sort((x, y) => x.hedef.localeCompare(y.hedef)).slice(0, 10);
      const tam = new Map(store.etiketSayfasi(kum, [...new Set([...enEski, ...ertelenen, ...geciken].map((e) => e.id))]).map((e) => [e.id, etiketGorunumu(e)]));
      const tamOku = (l) => l.map((e) => tam.get(e.id)).filter(Boolean);
      const etiketsiz = yield* etiketsizlerUret(kum); yield;
      const kapanmaSaat = (renk) => {
        const x = donem.get(renk);
        return x?.kapali ? Math.round((x.ortKapanmaMs / 3600e3) * 10) / 10 : null;
      };
      return {
        donemGun: gunSayisi,
        /** Uyumun hesaplandığı gün sayısı: kontrol kaydı dönemden kısaysa kaydın başladığı günden bugüne. */
        uyumGun,
        uyum: { oran: uyum.oran, beklenen: uyum.beklenen, yapilan: uyum.yapilan },
        /** Madde başına 6 sn'den kısa süren kontroller: bakılmadan işaretlenmiş olabilir. */
        hizliKontrol: (() => {
          const topla = (alan) => kontroller.reduce((n, k) => n + k[alan], 0), adet = topla('hizli'), hepsi = topla('adet');
          return { adet, oran: hepsi ? adet / hepsi : null,
            ...(kisiOlcu ? { kisiler: hizliKisiler.slice(0, 3).map((x) => ({ kod: x.kisi, ad: kisiBul(x.kisi)?.ad ?? x.kisi, adet: x.adet })) } : {}) };
        })(),
        bugunUyum: { oran: bugunUyum.oran, eksik: bugunUyum.ekipmanlar.filter((x) => x.eksik.length).map((x) => ({ kod: x.kod, vardiyalar: x.eksik })) },
        ekipmanUyum: uyum.ekipmanlar.map(({ kod, beklenen, yapilan }) => ({ kod, ad: ekipmanBul(kod)?.ad, beklenen, yapilan, oran: beklenen ? yapilan / beklenen : null })),
        acik: {
          kirmizi: acik.filter((e) => e.renk === 'kirmizi').length, beyaz: acik.filter((e) => e.renk === 'beyaz').length, 
          /** Duran EKİPMAN sayısı (etiket sayısı değil): açık duruş etiketi, süren duruş kaydı ya da etiketsiz emniyet sorunu. */
          durus: duranlar(kum, etiketsiz).size,
          geciken: acik.filter((e) => geciktiMi(e, bugun)).length, sorumsuzKirmizi: acik.filter((e) => e.renk === 'kirmizi' && !e.sorumlu).length,
          ertelenen: acik.filter((e) => e.erteleme).length,
        },
        kisiOlcu,
        /** Sorumlu başına açık ve geciken etiket: iş kimde birikiyor? (yalnız şef) */
        ...(kisiOlcu ? { sorumluYuku: [...Map.groupBy(acik.filter((e) => e.sorumlu), (e) => e.sorumlu)].map(([kod, l]) => ({
          kod, ad: kisiBul(kod)?.ad ?? kod, acik: l.length, geciken: l.filter((e) => geciktiMi(e, bugun)).length,
        })).sort((x, y) => y.geciken - x.geciken || y.acik - x.acik) } : {}),
        donemEtiket: { kirmizi: donem.get('kirmizi')?.adet ?? 0, beyaz: donem.get('beyaz')?.adet ?? 0 },
        /** Arıza Defteri'ne gönderim kuyruğu: birikme ya da kalıcı hata mühendislik yöneticisinin önüne çıksın (GH-012). */
        gonderim: (() => { const d = store.gidenDurumu(kum); return { bekliyor: d.bekliyor ?? 0, hata: d.hata ?? 0, enEskiDk: d.enEski ? Math.round((an - d.enEski) / 60_000) : null }; })(),
        ortKapanmaSaat: { kirmizi: kapanmaSaat('kirmizi'), beyaz: kapanmaSaat('beyaz') },
        sikMaddeler: [...maddeler.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, n]) => {
          const [ekipman, madde] = k.split('|');
          return { ekipman, ekipmanAd: ekipmanBul(ekipman)?.ad, madde, metin: listeTum(kum, ekipmanBul(ekipman)?.tip).find((m) => m.kod === madde)?.metin, adet: n };
        }),
        enEskiAcik: tamOku(enEski),
        /** Kontrolde işaretlenip etiketi açılmamış sorunlar (emniyet önce). */
        etiketsiz: [...etiketsiz].flatMap(([ekipman, l]) => l.map((x) => ({ ekipman, ...x }))).sort((x, y) => Number(y.emniyet) - Number(x.emniyet)),
        /** Hedefi en az bir kez ileri alınmış açık etiketler: gecikme listesinden düşseler de görünür kalır. */
        ertelenenler: tamOku(ertelenen),
        gecikenler: tamOku(geciken),
      };
    },
  };
}
