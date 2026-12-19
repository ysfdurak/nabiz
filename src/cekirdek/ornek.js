// Demo için sentetik geçmiş: son 7 günün kontrolleri ve etiketleri. Tohum = tarih; aynı gün hep aynı veri.
// Hikâye Arıza Defteri'yle uyumlu: RT-03'te hidrolik sorunu sık (cuma), forkliftlerde otonom bakım oturmuş (uyum yüksek),
// gece vardiyasında kontrol daha sık atlanıyor, sorter'ın kırmızı etiketleri Murat Kaya'yı bekliyor (sorumlu o, gecikenler onda birikir).
import '../../server/i18n.js';
import { listeBul } from './kontrol-listeleri.js';
import { uretec } from './rastgele.js';
import { gunEkle, haftaGunu, istanbulGunu } from './zaman.js';
import { geciktiMi, vardiyaBasi, varsayilanHedef } from './kurallar.js';

const ACIKLAMALAR = {
  hidrolik: [__n('Sol silindirin altında yağ damlası var'), __n('Zeminde avuç kadar yağ lekesi'), __n('Kaldırırken hortumdan sızıntı')],
  aku: [__n('Soket gevşek, ısınma izi var'), __n('Akü kablosu ezilmiş görünüyor')],
  lastik: [__n('Ön sağ lastikte kesik var')],
  fren: [__n('Park freni rampada tutmuyor')],
  ikaz: [__n('Ekranda E-14 hata kodu'), __n('Sağ far yanmıyor')],
  catal: [__n('Sol çatalın ucunda eğilme')],
  direk: [__n('Direk zinciri bir tarafta gevşek')],
  sensor: [__n('Yükseklik göstergesi 20 cm sapıyor')],
  bant: [__n('Bant sağa kaçıyor')],
  fotosel: [__n('Giriş fotoseli tozlu')],
  acil: [__n('Acil stop basınca hat 2 saniye geç duruyor')],
  ses: [__n('Redüktörden tıkırtı sesi')],
  temiz: [__n('Hat altında ezik koli parçaları')],
  okuyucu: [__n('Okuyucu camı tozlu, test barkodu iki kez okutuldu')],
  klape: [__n('12 numaralı klape geç açılıyor')],
  acilis: [__n('Açılış testi 1 kez hata verdi, ikinci denemede geçti')],
  oluk: [__n('7 numaralı olukta koli kalmış')],
  film: [__n('Film rulosu yarım vardiyaya yeter')],
  gerdirme: [__n('Makarada film artığı birikmiş')],
  tabla: [__n('Döner tablada gıcırtı')],
  bariyer: [__n('Fotosel bir kez tepki vermedi')],
};

/**
 * @param {{ ekipmanlar: object[], kisiler: object[], tipler: object }} ana  Arıza Defteri ana verileri
 * @param {number} simdi
 * @returns {{ kontroller: object[], etiketler: object[] }}
 */
export function ornekGecmis(ana, simdi, gunSayisi = 7) {
  const kontroller = [];
  const etiketler = [];
  const bugun = istanbulGunu(simdi);
  const operator = (v) => ana.kisiler.filter((k) => k.rol === 'operator' && k.vardiya === v);
  const teknisyen = ana.kisiler.filter((k) => k.rol === 'teknisyen');
  for (let i = gunSayisi - 1; i >= 0; i--) {
    const gun = gunEkle(bugun, -i);
    const r = uretec(`nabiz-ornek:${gun}`);
    const ra = uretec(`nabiz-ornek-atama:${gun}`); // atama ayrı üreteçte: eski örnek verinin geri kalanı değişmesin
    for (const v of [3, 1, 2]) {
      for (const e of ana.ekipmanlar) {
        if (!ana.tipler[e.tip]?.vardiyalar.includes(v)) continue;
        const bas = vardiyaBasi(gun, v) + r.tam(5, 40) * 60_000;
        if (bas > simdi) continue;
        const yapildiOrani = (v === 3 ? 0.72 : 0.9) + (e.tip === 'forklift' ? 0.06 : 0);
        if (r.sayi() > yapildiOrani) continue;
        const kisi = r.sec(operator(v));
        const liste = listeBul(e.tip);
        const sonuc = liste.map((m) => {
          let nok = r.sayi() < 0.025;
          if (e.kod === 'RT-03' && m.kod === 'hidrolik' && haftaGunu(gun) === 5) nok = r.sayi() < 0.7;
          return { madde: m.kod, durum: nok ? 'nok' : 'ok' };
        });
        // %8 kontrol aceleyle yapılır (12-25 sn): özetteki "hızlı kontrol" göstergesi boş kalmasın; ayrı üreteç
        const normal = r.tam(55, 150); // r her durumda çekilir: dizinin geri kalanı değişmesin
        const sure = ra.sayi() < 0.08 ? ra.tam(12, 25) : normal;
        const k = { ekipman: e.kod, kisi: kisi.kod, gun, vardiya: v, baslangic: bas, bitis: bas + sure * 1000, sonuc };
        // Şu an süren kontrol örnek veriye bitmiş diye yazılmaz (19 Aralık 2026: 08:35'te Ali Yılmaz'ın 08:35–08:37
        // kontrolü "bitmiş" görünüyor, aynı kişinin yeni kontrolü çakışma diye reddediliyordu; etiketi de gelecekte açılıyordu).
        // Üreteç çekimleri aynen yapılır, yalnız kayıtlar eklenmez: verinin geri kalanı değişmez.
        const bitti = k.bitis <= simdi;
        if (bitti) kontroller.push(k);
        const kontrolSira = kontroller.length - 1;
        for (const s of sonuc.filter((x) => x.durum === 'nok')) {
          const m = liste.find((x) => x.kod === s.madde);
          const acilis = k.bitis + 60_000;
          // Eski etiketlerin çoğu kapanmıştır; açık kalanlar çoğunlukla son bir-iki günden (gerçekçi bakım kuyruğu).
          const kapanacak = r.sayi() < (m.renk === 'beyaz' ? 0.92 : 0.88);
          const kapanis = acilis + r.tam(m.renk === 'beyaz' ? 10 : 60, m.renk === 'beyaz' ? 60 : 600) * 60_000;
          const kapali = kapanacak && kapanis <= simdi;
          const kapatan = m.renk === 'beyaz' ? kisi : e.tip === 'sorter' ? teknisyen.find((t) => t.kod === 'K-MKAYA') : r.sec(teknisyen);
          const durus = (m.renk === 'kirmizi' && r.sayi() < 0.12) || m.emniyet === true; // emniyet maddesi ekipmanı kilitler
          // Sorumlu: beyazda açan operatör; kırmızıda sorter → Murat Kaya, diğerleri çoğunlukla bir teknisyen (bazısı atanmamış).
          const sorumlu = m.renk === 'beyaz' ? kisi.kod : e.tip === 'sorter' ? 'K-MKAYA' : ra.sayi() < 0.8 ? ra.sec(teknisyen).kod : null;
          const aciklama = r.sec(ACIKLAMALAR[m.kod] || [__('Kontrolde sorun görüldü')]);
          if (!bitti || acilis > simdi) continue;
          etiketler.push({
            ekipman: e.kod, renk: m.renk, madde: m.kod, tur: m.tur, aciklama,
            kisi: kisi.kod, olusturma: acilis, durus, sorumlu, hedef: varsayilanHedef(m.renk, durus, istanbulGunu(acilis), m.emniyet === true), kontrolSira,
            durum: kapali ? 'kapali' : 'acik', kapatan: kapali ? kapatan.kod : null, kapanis: kapali ? kapanis : null,
            kapatmaNotu: kapali ? (m.renk === 'beyaz' ? __('Temizlendi / düzeltildi') : __('Parça değiştirildi, test edildi')) : null,
          });
        }
        // Kontrol dışında, çalışırken fark edilen kırmızı etiket (bozulma ya da operatörün sonradan gördüğü sorun).
        // Forkliftlerde otonom bakım oturduğu için sorunların çoğu kontrolde yakalanır (7 adım: 4. adım); diğerlerinde değil.
        if (ra.sayi() < (e.tip === 'forklift' ? 0.02 : 0.09)) {
          const m = ra.sec(liste.filter((x) => x.renk === 'kirmizi'));
          const acilis = bas + ra.tam(60, 400) * 60_000;
          if (acilis <= simdi) {
            const kapali = ra.sayi() < 0.85 && acilis + 4 * 3600e3 <= simdi;
            const et = {
              ekipman: e.kod, renk: 'kirmizi', madde: null, tur: m.tur, aciklama: __('Çalışırken fark edildi: {0}', [ra.sec(ACIKLAMALAR[m.kod] || [__('anormal ses')])]).slice(0, 300),
              kisi: kisi.kod, olusturma: acilis, durus: ra.sayi() < 0.3, sorumlu: e.tip === 'sorter' ? 'K-MKAYA' : ra.sec(teknisyen).kod,
              hedef: null,
              durum: kapali ? 'kapali' : 'acik', kapatan: kapali ? (e.tip === 'sorter' ? 'K-MKAYA' : ra.sec(teknisyen).kod) : null, kapanis: kapali ? acilis + ra.tam(60, 600) * 60_000 : null,
              kapatmaNotu: kapali ? __('Onarıldı, test edildi') : null,
            };
            et.hedef = varsayilanHedef('kirmizi', et.durus, istanbulGunu(acilis)); // ekipman duruyorsa ertesi gün (kural ile aynı)
            etiketler.push(et);
          }
        }
      }
    }
  }
  // Hikâyenin sözü "gecikenler Murat Kaya'da birikir" her gün tutsun: rastgele kapanışlar bazı günler hiç geciken
  // bırakmıyordu (14 Aralık 2026: duman testi ve "Geciken" süzgeci boş kaldı). O gün geciken yoksa, hedefi geçmiş en yeni
  // kapalı sorter kırmızısı açık kalmış sayılır. Seçim tarihe bağlı ve kararlı; başka hiçbir kayıt değişmez.
  if (!etiketler.some((e) => geciktiMi(e, bugun))) {
    const aday = etiketler
      .filter((e) => e.renk === 'kirmizi' && e.sorumlu === 'K-MKAYA' && e.durum === 'kapali' && e.hedef && e.hedef < bugun)
      .sort((x, y) => y.olusturma - x.olusturma)[0];
    if (aday) Object.assign(aday, { durum: 'acik', kapatan: null, kapanis: null, kapatmaNotu: null });
  }
  return { kontroller, etiketler };
}

