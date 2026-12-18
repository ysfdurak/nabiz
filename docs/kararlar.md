# Nabız · Kararlar

Tarihli karar kaydı: ne kararlaştırıldı, neden, hangi seçenekler neden seçilmedi, sonucu ne oldu. En yeni üstte.

## 2026-12-18 · Ortak girişte kişi bazlı bölümler yalnız şefin kendi PIN'iyle

**Kullanıcı kararı (18 Aralık):** Ortak girişli kurum kurulumunda (`MOD=kurum`, `GIRIS=site`) kişi bazlı bölümler (özetteki
"hızlı kontrol yapan kişiler" ve sorumlu başına iş, sabah özetindeki "Gecikme kimde") yalnız vardiya amiri kendi PIN'ini
girince açılır; telefonda seçilen kişi kimliği (`X-Nabiz-Kisi`) tek başına yetmez. Demoda kişi seçerek görüntüleme serbest
kalır (vitrin için).

**Nasıl:** Başlık vardiya amirini gösteriyor ama doğrulama yoksa `/v1/ozet` ve `/v1/sabah-ozeti` 403 `sef_pin` döner; arayüz
özeti kırılımsız okur ve "Kişi bazlı bölümler" PIN kutusunu gösterir. `POST /v1/sef-pin {kisi, pin}` doğrulamayı 15 dakikalık
HttpOnly `nabiz_sef` çereziyle açar (oturum tablosunda `sef:` önekiyle; site oturumu yerine geçmez, site girişi olmadan işe
yaramaz), işlem izine `sef_pin` yazılır; `{cikis: true}` ve `/v1/cikis` kapatır; telefonda kişi değişince arayüz kapatır.
Doğrulama yalnız aynı şefin başlığıyla geçerlidir (başka kişi ya da başka şef seçilince 403/kırılımsız). Yanlış PIN girişteki
sınırla sayılır (5 yanlış → kişi için 15 dk). Şefin PIN'i bu kipte `node server/pin.js <kod>` ile tanımlanır.

**Seçilen (kararda açık değildi):** süre 15 dk (ortak telefonda kısa tutmak güvenli yol), başlıkla taklitte sessizce
kırılımsız 200 yerine 403 (istemci farkı görsün). GIRIS=kisi değişmedi (kimlik zaten oturumdan). MCP'de kırılım yine yok.
**Test:** `tests/api.test.js` › "kullanıcı kararı (18 Aralık 2026): ortak girişli kurumda…", `tests/tarayici/giris_test.py` › `sef_pin_ortak`.

## 2026-12-18 · Ön test kararları: devralma, kişi kırılımı yalnız şefe, demo kimlik notu, vardiya devri

Kullanıcının ön test sorularına verdiği cevaplar (ortak "Pusula kararı" dahil); ayrıntı `/home/claude/on-test` bulgularında.

1. **Devralma (Pusula kararı etikette):** Atanmış etiketin sorumlusunu ve hedef tarihini yalnız şef ya da mevcut sorumlu
   değiştirir (sorumlu işi bırakabilir ya da devredebilir). Sorumlusuz etiketi teknisyen yalnız kendine alır; başkasına
   vermek şefin işidir. Her sorumlu değişikliği (üstlenme dahil) `sorumlu_iz` tablosuna eski/yeni ve değiştirenle yazılır,
   etiket sayfasında "Sorumlu değişikliği" olarak görünür. Kural tek yerde: `kurallar.js › atamaYetkisi`.
   **Neden:** ön testte başka teknisyen önce kendine atayıp sonra kapatarak "yalnız sorumlu kapatır" kuralını aşıyordu.
   **Seçilmeyen:** hedef tarihi her teknisyene açık bırakmak (başkasının işini erteleyebilirdi; kararda açık değildi,
   güvenli yol seçildi).
2. **Kişi kırılımı yalnız şefe:** `/v1/ozet`'te "hızlı kontrol yapan kişiler" ve sorumlu başına yük, sabah özetinde
   "Gecikme kimde" satırı yalnız şefe gider; etiket listeleri (sorumlu adıyla) herkese açık kalır (görsel yönetim).
   Kimlik: `GIRIS=kisi`'de oturum; demo ve ortak girişte telefonda seçilen kişi `X-Nabiz-Kisi` başlığıyla (bu kiplerde
   yazma işleri de gövdedeki kişiye güvenir). Kimlik yoksa kişi kırılımı verilmez. MCP `tpm_ozeti`'nde kimlik olmadığı
   için verilmez. Sabah bildirimi şefin telefonuna gittiği için tam kalır.
3. **Demo kimlik notu:** Kişi penceresinde "Kurumda herkes kendi PIN'iyle girer ve yalnız kendi adına işlem yapar" (TR/EN).
4. **Vardiya devri:** Sonraki vardiyanın başlangıcından en çok 15 dk önce başlayan kontrol, kişinin vardiyası o sonraki
   vardiyaysa sonraki vardiyaya yazılır (`kurallar.js › kontrolVardiyasi`; 07:50'de başlayan 1. vardiya operatörü →
   1. vardiya; aynı saatte 3. vardiya operatörünün son turu → 3. vardiya; gün dönümü 23:50 → ertesi günün 3. vardiyası).
5. **12 saatten eski bekleyen kontrolün reddi kalır** (değişiklik yok; `api.test.js` "bağlantısız kontrol" testi duruyor).
6. **Arıza Defteri 0.5.0 uyumu (AD PR #42):** Kişinin `ayrilis` tarihi geçmişse Nabız onu pasif sayar (seçimde düşer,
   giriş ve yeni kayıt yok; ayrılış günü çalışır; alan yoksa eski davranış; `kurallar.js › ayrilisSuzgeci`). Ana veri
   saatlik yenilendiği için arada açılan kaydın gönderimi 400 `ayrildi` alırsa kayıt silinmez, `sonuc.kisiGerekli` ile
   bekler; şef etiket sayfasında başka kişi seçer (`POST /v1/gonderim/:id/kisi`, izde). **Seçilen:** yalnız şef (kişiyi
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
