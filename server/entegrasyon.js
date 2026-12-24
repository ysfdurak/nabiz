// Dış servisler: Arıza Defteri (/v1 API) ve Nabız Analiz (salt okuma). Hepsi sunucudan sunucuya, zaman aşımıyla.
// Pusula bağlantısı 25.11.2026'da kaldırıldı: arıza Arıza Defteri'nde, takip (sorumlu + hedef tarih) Nabız'ın kendisinde.
//
// Giden kutusu: Etiket açılınca/kapanınca yapılacak gönderimler önce "giden" tablosuna yazılır, sonra işlenir.
// Arıza Defteri o an cevap vermezse kayıt kaybolmaz; 1, 5, 15, 60 dakika arayla, sonra saatte bir, cevap gelene kadar
// yeniden denenir (NB-03, 24 Aralık 2026: 6 denemeden sonra bırakılıyordu, 2 saat 20 dakikalık kesintide bütün arızalar
// kayboluyordu). Yalnız Arıza Defteri'nin reddettiği kayıt (4xx) "hata" kalır ve etiketin sayfasında görünür. Ziyaretçi alanlarında gönderim yapılmaz,
// "benzetim" olarak "şu gidecekti" bilgisiyle saklanır.

const ZAMAN_ASIMI = 8000;
const BEKLEME_DK = [1, 5, 15, 60, 60];

export class DisServisHatasi extends Error {
  constructor(mesaj, { kalici = false, kod = null } = {}) {
    super(mesaj);
    this.kalici = kalici; // true: yeniden denemek işe yaramaz (ör. 400 doğrulama hatası)
    this.kod = kod;       // karşı servisin hata kodu (ör. 'ayrildi': bildiren/çözen kişi ayrılmış)
  }
}

/** Arıza Defteri istemcisi. url yoksa kapalıdır (yalnız gömülü ana veri kullanılır). */
export function arizaDefteriIstemcisi({ url, anahtar, fetchImpl = fetch }) {
  const kok = url ? url.replace(/\/$/, '') : null;
  async function iste(yol, { method = 'GET', govde, tekrarAnahtari } = {}) {
    if (!kok) throw new DisServisHatasi('Arıza Defteri adresi tanımlı değil.', { kalici: true });
    let yanit;
    try {
      yanit = await fetchImpl(kok + yol, {
        method,
        headers: { accept: 'application/json', ...(govde ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' && anahtar ? { authorization: `Bearer ${anahtar}` } : {}), ...(tekrarAnahtari ? { 'idempotency-key': tekrarAnahtari } : {}) },
        body: govde ? JSON.stringify(govde) : undefined,
        signal: AbortSignal.timeout(ZAMAN_ASIMI),
      });
    } catch (err) {
      throw new DisServisHatasi(err.name === 'TimeoutError' ? __('Arıza Defteri\'ne ulaşılamadı (zaman aşımı).') : __('Arıza Defteri\'ne ulaşılamadı (bağlantı).'));
    }
    const veri = await yanit.json().catch(() => ({}));
    if (!yanit.ok) throw new DisServisHatasi(`Arıza Defteri ${yanit.status}: ${veri.hata || 'hata'}`, { kalici: yanit.status >= 400 && yanit.status < 500 && yanit.status !== 429, kod: typeof veri.kod === 'string' ? veri.kod : null });
    return veri;
  }
  return {
    acik: !!kok,
    yazabilir: !!(kok && anahtar),
    anaVeriler: () => iste('/v1/ana-veriler'),
    arizalar: (ekipman, gun = 30, limit = 5) => iste(`/v1/arizalar?gun=${gun}&limit=${limit}&ekipman=${encodeURIComponent(ekipman)}`),
    ozet: (gun = 30) => iste(`/v1/ozet?gun=${gun}`),
    uretim: (gun = 30, ekipman = null) => iste(`/v1/uretim?gun=${gun}${ekipman ? `&ekipman=${encodeURIComponent(ekipman)}` : ''}`),
    /** Bir ekipmanın tarih aralığındaki kayıtları (bas/bit YYYY-AA-GG, bit dahil). */
    arizalarDonem: (ekipman, bas, bit, limit = 1000) => iste(`/v1/arizalar?ekipman=${encodeURIComponent(ekipman)}&bas=${bas}&bit=${bit}&limit=${limit}`),
    turKayitlari: (tur, gun = 90) => iste(`/v1/arizalar?gun=${gun}&limit=2000&tur=${encodeURIComponent(tur)}`),
    bulgular: (gun = 90) => iste(`/v1/bulgular?gun=${gun}`),
    // tekrarAnahtari: aynı giden kaydı için hep aynı; yanıtı kaybolan istek tekrar gidince Arıza Defteri çift kayıt açmaz (GH-012).
    bildir: (govde, tekrarAnahtari) => iste('/v1/arizalar', { method: 'POST', govde, tekrarAnahtari }),
    kapat: (id, govde, tekrarAnahtari) => iste(`/v1/arizalar/${encodeURIComponent(id)}/kapat`, { method: 'POST', govde, tekrarAnahtari }),
    /** Onarımı reddedilen arıza: aynı kayıt sürer (Arıza Defteri 0.8.0). Eski sürüm bu adresi tanımaz, 404 döner. */
    yenidenAc: (id, govde, tekrarAnahtari) => iste(`/v1/arizalar/${encodeURIComponent(id)}/yeniden-ac`, { method: 'POST', govde, tekrarAnahtari }),
  };
}

/**
 * Giden kutusunu işler (yalnız 'ana' alanı). Sıra önemlidir: aynı etiketin "aç" kaydı "kapat"tan önce gider;
 * "kapat" giderken "aç"ın sonucu (arıza kimliği) etiketten ya da duruştan okunur.
 */
export function gidenIsleyici({ store, ariza, simdi = Date.now, log = () => {} }) {
  let calisiyor = false;
  // Kurulum başına önek: veritabanı sıfırlanıp giden kimlikleri baştan başlasa da anahtarlar çakışmaz.
  const onek = `nabiz-${String(store.tuz()).replace(/[^A-Za-z0-9]/g, '').slice(0, 10)}`;
  const tekrarAnahtari = (g) => `${onek}-${g.id}`;
  // Etiketin arıza kaydını açan gönderimler: ilk bildirim ve ret sonrası yeniden açma
  const ACAN = new Set(['ariza_bildir', 'ariza_yeniden_ac']);
  /**
   * Çözüm reddedildi (NB-07, 24 Aralık 2026): Arıza Defteri'ndeki kayıt yeniden açılır; önceden ikinci arıza açılıyor, kapanış
   * ile ret arasındaki duruş kayboluyordu. Kayıt açılamıyorsa (eski Arıza Defteri 404, iptal, 7 günden eski) yeni kayıt açılır ve
   * onarımın kapandığı saatten başlar: arıza iki sayılır ama duruş kaybolmaz.
   */
  async function yenidenAc(g) {
    const onceki = store.gidenler('ana', g.etiket).filter((x) => x.id < g.id);
    const acan = onceki.filter((x) => ACAN.has(x.hedef)).at(-1);
    if (acan && acan.durum !== 'benzetim') {
      if (acan.durum !== 'gonderildi') throw new DisServisHatasi('Önce arıza bildirimi gidecek; yeniden açma onu bekliyor.');
      if (onceki.some((x) => x.hedef === 'ariza_kapat' && x.id > acan.id && x.durum === 'bekliyor')) throw new DisServisHatasi('Önce kapatma gidecek; yeniden açma onu bekliyor.');
      try {
        const k = await ariza.yenidenAc(acan.sonuc.id, { gerekce: g.govde.gerekce }, tekrarAnahtari(g));
        return { id: k.id };
      } catch (err) {
        if (!(err instanceof DisServisHatasi) || !err.kalici) throw err;
        if (err.kod === 'acik') return { id: acan.sonuc.id }; // hiç kapanmamış: istenen durum zaten bu
      }
    }
    const { gerekce, ...bildirim } = g.govde;
    const k = await ariza.bildir(bildirim, `${tekrarAnahtari(g)}-yeni`);
    store.etiketBaglanti('ana', g.etiket, { arizaId: k.id });
    return { id: k.id, yeniKayit: true };
  }
  async function gonder(g) {
    // Gönderim bir etikete ya da (V2) elle kaydedilmiş bir duruşa bağlıdır; arıza kimliği hangisindeyse oraya yazılır.
    const etiket = g.etiket ? store.etiketBul('ana', g.etiket) : null;
    const durus = g.durus ? store.durusBul('ana', g.durus) : null;
    let arizaId = etiket?.arizaId ?? durus?.ariza_id ?? null;
    if (g.hedef === 'ariza_kapat') {
      // Kapatma, kendisinden önceki SON bildirimin açtığı kayda aittir (NB-04, 24 Aralık 2026: çözüm reddedilip yeniden
      // kapatılınca kapatma eski kayda gidiyor, "zaten kapalı" sayılıyor, yeni arıza Arıza Defteri'nde açık kalıyordu).
      const hepsi = store.gidenler('ana', g.etiket ?? g.durus);
      // Kişi beklediği için geç kalan kapatma, sonradan reddedilip yeniden açılmış kaydı kapatmasın (NB-07)
      if (hepsi.some((x) => x.hedef === 'ariza_yeniden_ac' && x.id > g.id && x.durum === 'gonderildi')) return { id: arizaId, atlandi: true };
      const bildirim = hepsi.filter((x) => ACAN.has(x.hedef) && x.id < g.id).at(-1);
      if (bildirim) {
        if (bildirim.durum === 'benzetim') throw new DisServisHatasi('Bildirim gönderilmemişti (bağlantı o sırada tanımlı değildi); kapatılacak kayıt yok.', { kalici: true });
        if (bildirim.durum !== 'gonderildi') throw new DisServisHatasi('Önce arıza bildirimi gidecek; kapatma onu bekliyor.');
        arizaId = bildirim.sonuc?.id ?? arizaId;
      }
    }
    if (g.hedef === 'ariza_yeniden_ac') return yenidenAc(g);
    if (g.hedef === 'ariza_bildir') {
      const k = await ariza.bildir(g.govde, tekrarAnahtari(g));
      if (g.durus) store.durusBaglanti('ana', g.durus, k.id);
      else store.etiketBaglanti('ana', g.etiket, { arizaId: k.id });
      // Arıza Defteri 0.5.0: aynı ekipmanda aynı türden açık arıza varsa kayıt alınır, yanıtta uyarı gelir (yoksa alan yok)
      const uyari = k.uyari && Array.isArray(k.uyari.kayitlar) ? { kod: String(k.uyari.kod ?? ''), kayitlar: k.uyari.kayitlar.map(String).slice(0, 10) } : null;
      return { id: k.id, ...(uyari ? { uyari } : {}) };
    }
    if (g.hedef === 'ariza_kapat') {
      if (!arizaId) throw new DisServisHatasi('Arıza kaydı henüz açılmadı; sonra yeniden denenecek.');
      try {
        const k = await ariza.kapat(arizaId, g.govde, tekrarAnahtari(g));
        return { id: k.id, sure_dk: k.sure_dk };
      } catch (err) {
        // Kayıt Arıza Defteri'nde başka bir uygulamayla (el ile giriş, yönetici) zaten kapatılmış (409 'kapali'): yeniden
        // denemek işe yaramaz, kapatma da gerçekleşmiş durumda. Önceden gönderim kalıcı "hata"ya düşüyor, etiket sayfası
        // olmayan bir sorunu gösteriyordu (tur 2, 19 Aralık 2026). Sonuçta "zaten kapalı" bilgisi saklanır.
        if (err instanceof DisServisHatasi && err.kod === 'kapali') return { id: arizaId, zatenKapali: true };
        throw err;
      }
    }
    throw new DisServisHatasi(`Bilinmeyen hedef: ${g.hedef}`, { kalici: true });
  }

  async function isle() {
    if (calisiyor) return 0;
    calisiyor = true;
    let n = 0;
    try {
      for (const g of store.gidenBekleyen(simdi())) {
        try {
          const sonuc = await gonder(g);
          store.gidenSonuc(g.id, { durum: 'gonderildi', sonuc }, simdi());
        } catch (err) {
          const kalici = err instanceof DisServisHatasi && err.kalici;
          // Bağlantı hatası ve 5xx'te sınır yok; tanınmayan (kod) hatası 6 denemede bırakılır
          const son = kalici || (!(err instanceof DisServisHatasi) && g.deneme + 1 >= 6);
          // Bildiren/çözen Arıza Defteri'nde ayrılmış (400 'ayrildi', 18 Aralık 2026): kayıt silinmez, beklemede kalır;
          // etiket sayfasında şef başka kişi seçip yeniden gönderir (gonderimKisi).
          const kisiGerekli = err instanceof DisServisHatasi && err.kod === 'ayrildi' ? (g.hedef === 'ariza_kapat' ? 'cozen' : 'bildiren') : null;
          store.gidenSonuc(g.id, { durum: son ? 'hata' : 'bekliyor', hata: String(err?.message || err).slice(0, 300), sonraki: simdi() + (BEKLEME_DK[g.deneme] ?? 60) * 60_000,
            ...(kisiGerekli ? { sonuc: { kisiGerekli, kisi: g.govde?.[kisiGerekli] ?? null } } : {}) }, simdi());
          log(`Gönderim ${g.id} (${g.hedef}) ${son ? 'başarısız' : 'yeniden denenecek'}: ${err?.message || err}`);
        }
        n++;
      }
    } finally {
      calisiyor = false;
    }
    return n;
  }
  return { isle };
}

/** Nabız Analiz (Python) istemcisi: güvenilirlik raporu. İç ağdan, salt okuma. */
export function analizIstemcisi({ url, fetchImpl = fetch }) {
  const kok = url ? url.replace(/\/$/, '') : null;
  async function iste(yol) {
    if (!kok) throw new DisServisHatasi('Nabız Analiz adresi tanımlı değil.', { kalici: true });
    let y;
    try {
      y = await fetchImpl(kok + yol, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(ZAMAN_ASIMI) });
    } catch (err) {
      throw new DisServisHatasi(err.name === 'TimeoutError' ? __('Nabız Analiz\'e ulaşılamadı (zaman aşımı).') : __('Nabız Analiz\'e ulaşılamadı (bağlantı).'));
    }
    const v = await y.json().catch(() => ({}));
    if (!y.ok) throw new DisServisHatasi(`Nabız Analiz ${y.status}: ${v.hata || 'hata'}`);
    return v;
  }
  return { acik: !!kok, guvenilirlik: () => iste('/v1/guvenilirlik') };
}
