# Nabız · Kararlar

Tarihli karar kaydı: ne kararlaştırıldı, neden, hangi seçenekler neden seçilmedi, sonucu ne oldu. En yeni üstte.

## 2026-12-19 (ek) · Ortak girişte her onay ve ret mühendislik yöneticisi PIN'i ister

**Kullanıcı kararı (19 Aralık, uygulama sonrası):** ortak şifreyle girişte (`GIRIS=site`) mühendislik yöneticisi olmayan biri telefonda
kendini etiketi açan kişi seçip onay verebiliyordu (önceki karar yalnız gövdedeki kişi şefse PIN istiyordu). Artık
`/asama` `onayla` ve `reddet` ortak girişte her zaman mühendislik yöneticisinin 15 dakikalık PIN doğrulamasını ister ve gövdedeki kişi o mühendislik yöneticisi
olmalı (`403 sef_pin`).

**Seçilen (kararda açık değildi), aşma yolu:** aynı kipte "açan kişi kapattı" (doğrudan `kapali`) ve "şef kapattı" da
seçimle taklit edilebiliyordu; ikisi de onaysız kapanış demekti. Ortak girişte mühendislik yöneticisi dışında herkesin kapatması `onay`
aşamasına düşer; mühendislik yöneticisi olarak kapatmak PIN ister. Kişi girişi (`GIRIS=kisi`) ve demo değişmedi: orada açan kişi kendi
oturumuyla onaylar. Test: `tests/ek-karar-19.test.js`.

## 2026-12-19 · PIN ağ sınırında doğru PIN geçer; ortak girişte mühendislik yöneticisine özel yazma PIN'li; kurumda varsayılan GIRIS=kisi; analizde döngü dışı arıza

**Kullanıcı kararları (19 Aralık, tur 2 soruları):**
1. **Ağ başına PIN sınırı (B):** aynı ağdan 20 yanlış PIN herkesi 15 dakika kilitliyordu (depoda telefonlar tek adresten
   çıkar). Artık ağ sınırı dolunca yanlış PIN 429 alır ama doğru PIN girer; kişi başı sınır (5 / 15 dk) doğru PIN'i de
   bekletir. Aynı kural ortak girişteki mühendislik yöneticisi PIN adımında (`/v1/sef-pin`). Ortak site şifresinde (`GIRIS=site`, `/v1/giris
   {sifre}`) kişi başı sınır olmadığı için ağ sınırı değişmedi: doğru şifreyi geçirmek tahmini sınırsız bırakırdı.
2. **Ortak girişte mühendislik yöneticisine özel yazma (B):** atama (`/etiket/{id}/ata`), aşama (`/asama`: onay/ret ve mühendislik yöneticisinin yönettiği adımlar),
   tanımlar (`/tanimlar/kontrol`, `/varsayilan`, `/ice`) ve gönderim kişisi (`/gonderim/{id}/kisi`) gövdedeki kişi şefse
   o mühendislik yöneticisinin 15 dakikalık PIN doğrulamasını ister (`403 sef_pin`). Başka mühendislik yöneticisinin koduyla aşılamaz (doğrulama kişiye bağlı).
   Teknisyenin kendine alması ve kapatması PIN istemez. Kayıt işlem izine mühendislik yöneticisinin koduyla yazılır.
3. **Kurumda varsayılan GIRIS=kisi (C):** `MOD=kurum` ve `GIRIS` yazılmamışsa kişi girişi. **Seçilen (kararda açık değildi):**
   `SITE_SIFRESI` dolu ve `GIRIS` yazılmamış eski kurulum sessizce kişi girişine geçmez, sunucu başlamaz ve seçimi ister;
   aksi hâlde PIN'i olmayan herkes güncellemeden sonra dışarıda kalırdı.
4. **Nabız Analiz döngü dışı arıza (A):** Analiz yanıtındaki `donguDisi` alanı Bakım ekranında yazılır: "47 arıza (2'si ilk
   bakımdan önce, hesaba girmedi)". İyelik eki sayının okunuşuna göre seçilir (`iyelikEki`); alan yoksa (eski Analiz) yalnız
   "47 arıza".

**Arıza Defteri 0.6.0 ile uyum:** kurumda anahtarsız okumada kişi alanları boş gelir; Nabız `/v1/arizalar`'ı anahtarsız
okur ve ekipman kartında yalnız süreyi gösterir (çözen adı yok). Kaydı yalnız açan istemci kapatır: Nabız kendi açtığını
kapatır. Üç servis birlikte yerelde denendi (bildir → kapat, ekipman kartı, Bakım, Kayıp, OEE, A3).

## 2026-12-18 · Ortak girişte kişi bazlı bölümler yalnız mühendislik yöneticisinin kendi PIN'iyle

**Kullanıcı kararı (18 Aralık):** Ortak girişli kurum kurulumunda (`MOD=kurum`, `GIRIS=site`) kişi bazlı bölümler (özetteki
"hızlı kontrol yapan kişiler" ve sorumlu başına iş, sabah özetindeki "Gecikme kimde") yalnız mühendislik yöneticisi kendi PIN'ini
girince açılır; telefonda seçilen kişi kimliği (`X-Nabiz-Kisi`) tek başına yetmez. Demoda kişi seçerek görüntüleme serbest
kalır (vitrin için).

**Nasıl:** Başlık mühendislik yöneticisini gösteriyor ama doğrulama yoksa `/v1/ozet` ve `/v1/sabah-ozeti` özeti kırılımsız ve
`sefPin: true` ile döner (200); arayüz "Kişi bazlı bölümler" PIN kutusunu gösterir. 0.5.0'a kadar 403 `sef_pin` dönüyor, arayüz
aynı isteği kırılımsız yineliyordu: her Özet açılışı konsola 403 yazdı (gece yük testi ajanı, 24 Aralık 2026). Karar değişmedi;
kırılım yine yalnız PIN'le açılır. Yazma işlerinde (atama, onay/ret) PIN'siz istek yine 403 `sef_pin` alır. `POST /v1/sef-pin {kisi, pin}` doğrulamayı 15 dakikalık
HttpOnly `nabiz_sef` çereziyle açar (oturum tablosunda `sef:` önekiyle; site oturumu yerine geçmez, site girişi olmadan işe
yaramaz), işlem izine `sef_pin` yazılır; `{cikis: true}` ve `/v1/cikis` kapatır; telefonda kişi değişince arayüz kapatır.
Doğrulama yalnız aynı mühendislik yöneticisinin başlığıyla geçerlidir (başka kişi ya da başka mühendislik yöneticisi seçilince kırılımsız). Yanlış PIN girişteki
sınırla sayılır (5 yanlış → kişi için 15 dk). Mühendislik yöneticisinin PIN'i bu kipte `node server/pin.js <kod>` ile tanımlanır.

**Seçilen (kararda açık değildi):** süre 15 dk (ortak telefonda kısa tutmak güvenli yol), başlıkla taklitte sessizce
kırılımsız 200 yerine 403 (istemci farkı görsün). GIRIS=kisi değişmedi (kimlik zaten oturumdan). MCP'de kırılım yine yok.
**Test:** `tests/api.test.js` › "kullanıcı kararı (18 Aralık 2026): ortak girişli kurumda…", `tests/tarayici/giris_test.py` › `sef_pin_ortak`.

## 2026-12-18 · Ön test kararları: devralma, kişi kırılımı yalnız mühendislik yöneticisine, demo kimlik notu, vardiya devri

Kullanıcının ön test sorularına verdiği cevaplar (ortak "Pusula kararı" dahil); ayrıntı `/home/claude/on-test` bulgularında.

1. **Devralma (Pusula kararı etikette):** Atanmış etiketin sorumlusunu ve hedef tarihini yalnız mühendislik yöneticisi ya da mevcut sorumlu
   değiştirir (sorumlu işi bırakabilir ya da devredebilir). Sorumlusuz etiketi teknisyen yalnız kendine alır; başkasına
   vermek mühendislik yöneticisinin işidir. Her sorumlu değişikliği (üstlenme dahil) `sorumlu_iz` tablosuna eski/yeni ve değiştirenle yazılır,
   etiket sayfasında "Sorumlu değişikliği" olarak görünür. Kural tek yerde: `kurallar.js › atamaYetkisi`.
   **Neden:** ön testte başka teknisyen önce kendine atayıp sonra kapatarak "yalnız sorumlu kapatır" kuralını aşıyordu.
   **Seçilmeyen:** hedef tarihi her teknisyene açık bırakmak (başkasının işini erteleyebilirdi; kararda açık değildi,
   güvenli yol seçildi).
2. **Kişi kırılımı yalnız mühendislik yöneticisine:** `/v1/ozet`'te "hızlı kontrol yapan kişiler" ve sorumlu başına yük, sabah özetinde
   "Gecikme kimde" satırı yalnız mühendislik yöneticisine gider; etiket listeleri (sorumlu adıyla) herkese açık kalır (görsel yönetim).
   Kimlik: `GIRIS=kisi`'de oturum; demo ve ortak girişte telefonda seçilen kişi `X-Nabiz-Kisi` başlığıyla (bu kiplerde
   yazma işleri de gövdedeki kişiye güvenir). Kimlik yoksa kişi kırılımı verilmez. MCP `tpm_ozeti`'nde kimlik olmadığı
   için verilmez. Sabah bildirimi mühendislik yöneticisinin telefonuna gittiği için tam kalır.
3. **Demo kimlik notu:** Kişi penceresinde "Kurumda herkes kendi PIN'iyle girer ve yalnız kendi adına işlem yapar" (TR/EN).
4. **Vardiya devri:** Sonraki vardiyanın başlangıcından en çok 15 dk önce başlayan kontrol, kişinin vardiyası o sonraki
   vardiyaysa sonraki vardiyaya yazılır (`kurallar.js › kontrolVardiyasi`; 07:50'de başlayan 1. vardiya operatörü →
   1. vardiya; aynı saatte 3. vardiya operatörünün son turu → 3. vardiya; gün dönümü 23:50 → ertesi günün 3. vardiyası).
5. **12 saatten eski bekleyen kontrolün reddi kalır** (değişiklik yok; `api.test.js` "bağlantısız kontrol" testi duruyor).
6. **Arıza Defteri 0.5.0 uyumu (AD PR #42):** Kişinin `ayrilis` tarihi geçmişse Nabız onu pasif sayar (seçimde düşer,
   giriş ve yeni kayıt yok; ayrılış günü çalışır; alan yoksa eski davranış; `kurallar.js › ayrilisSuzgeci`). Ana veri
   saatlik yenilendiği için arada açılan kaydın gönderimi 400 `ayrildi` alırsa kayıt silinmez, `sonuc.kisiGerekli` ile
   bekler; mühendislik yöneticisi etiket sayfasında başka kişi seçer (`POST /v1/gonderim/:id/kisi`, izde). **Seçilen:** yalnız mühendislik yöneticisi (kişiyi
   değiştirmek başkası adına kayıt demek; vekalet de şefte). Arıza Defteri'nin "aynı arıza zaten açık" uyarısı gönderim
   sonucuna kayıt numaralarıyla yazılır, etiket sayfasında Nabız'ın kendi dilinde gösterilir. Kurulum: `nabiz:` adlı
   istemci anahtarı (KURULUM).

## 2026-12-15 · Kurum kiti MOD=kurum, sürüm 0.3.1, hatalı v0.3.0 silindi

**Sorun:** v0.3.0 kurum kiti `MOD=demo` ile çıkmıştı. Demo kipinde kurum alanı ("ana") her gün örnek veriyle baştan
yazılır (`server/index.js` → `vitrin()`); kılavuzu izleyen bir kurumun verisi silinirdi. Kök neden ortak kit üreticisindeydi
(ysfdurak.com `araclar/kurulum/sunucu_kit_uret.py`, hata defteri kaydı).

**Karar:** Kit `MOD=kurum` ve `GIRIS=kisi` ile üretilir; duman testi `MOD=kurum` ile koşar (#39). Ortak iş akışı aynı
sürümü ikinci kez yayımlamadığı için sürüm 0.3.1'e yükseltildi (#42) ve kit yeniden yayımlandı. Hatalı v0.3.0 Release'i
ve etiketi silindi.

**Seçilmeyen:** v0.3.0'ı silmek yerine Release notuna uyarı eklemek. İndirilebilir hatalı kit kalırdı; İvme'deki hatalı
v1.0.0 için de silme seçilmişti.

**Sonuç:** v0.3.1 Release'indeki kitte `MOD=kurum`, `GIRIS=kisi`; kit ayarlarıyla yerelde `mod: kurum` açılıyor. Canlı
portföy sunucusu etkilenmedi.
