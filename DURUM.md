# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.3.1 (canlıda 0.2.0; pilot bitince yayınlanır). 0.3.1: kurum kiti MOD=kurum ve GIRIS=kisi (0.3.0 kiti MOD=demo ile çıkmıştı) |
| **Son doğrulama** | 2026-12-18 · kullanıcı kararı: ortak girişli kurumda (GIRIS=site) kişi bazlı bölümler yalnız vardiya amiri kendi PIN'ini girince açılır (POST /v1/sef-pin, 15 dk, izde; kişi değişince kapanır); telefonda seçilen kimlik (X-Nabiz-Kisi) tek başına 403 sef_pin; demoda seçim serbest; ana dal (ortak evren, vardiya amiri unvanı #57) alındı, PR'ın yeni iletileri de "vardiya amiri"; npm test 104/104, giriş testi (site kipinde şef PIN akışı), duman testi (üç servis), ekran testleri 54/0, kayma testi yerelde · önceki: 2026-12-18 · ön test kararları: atanmış etiketi yalnız şef ya da sorumlu devreder, sorumlusuzu teknisyen yalnız kendine alır, sorumlu değişikliği izde; özetin ve sabah özetinin kişi kırılımı yalnız şefe (MCP'de yok); demoda "kurumda herkes kendi PIN'iyle girer" notu; vardiya başından ≤15 dk önceki devir kontrolü kişinin vardiyasına; Arıza Defteri 0.5.0 uyumu (ayrılan kişi pasif, "kişi ayrılmış" gönderimi silinmez şef yeni kişiyle yeniden gönderir, aynı arıza uyarısı etikette, nabiz: istemci anahtarı belgede; AD karar-2026-12-18 dalıyla gerçek uçta denendi); npm test 103/103, duman testi (üç servis), giriş testi, ekran testleri 54/0, kayma testi yerelde · önceki: 2026-12-18 · kör test ön testi: aynı kişi aynı anda iki kontrol, 12 saatten eski bekleyen kontrol, ortak telefonda çıkış ve bekleyen kayıt, pasif kişinin girişi, uzun sözcük taşması düzeltildi; npm test, ekran testleri (düzen), hoyrat (tohum 1218), giriş tarayıcı testi yerelde · önceki: 2026-12-15 · kurum kurulumunda "Geri bildirim ver" (ağ isteği yok; NABIZ_GERI_BILDIRIM_ADRES / =kapali): npm test (tests/geri-bildirim.test.js dahil), MOD=kurum yerel sunucu ve gerçek Chromium (TR/EN, kurum adresi, kapalı; dış istek yok) · önceki: 2026-12-08 · kişi seçici önce rol (3 seçenek), sonra o rolün kişileri ('Rol değiştir' ile geri): ilk ekranda 41 seçenek yerine 3; Bakım ekranı Arıza Defteri ya da Nabız Analiz'e ulaşamazsa eksik bölümün nedenini söylüyor (yerelde analiz kapalıyken denendi); 0.3.0 ile birlikte yayınlanır (pilot 16 Aralık'tan sonra) |
| **Test** | `npm test` (kişi PIN, vekalet izi, gönderim kuyruğu) |
| **Demo** | https://nabiz.ysfdurak.com |
| **Yayın** | VPS, Docker Compose + Caddy (ters vekil); elle `docker compose up -d` |
| **Bilinen sınır** | Kişi bazlı giriş (`GIRIS=kisi`) sunucuda henüz açılmadı; açılana kadar ortak giriş geçerli. |
| **Sonraki adım** | 0.3.0'ı pilot bitince (16 Aralık) Arıza Defteri 0.3.0 ile birlikte yayına al; sunucuda `GIRIS=kisi` geçişi ve PIN tanımlama (kullanıcı). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.
