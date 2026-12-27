# Nabız: kurumda kurulum (Docker)

Nabız kurumun kendi sunucusunda Docker ile çalışır; veri kurum ağında, `/data` biriminde kalır. TPM telefon uygulaması: otonom bakım turu, arıza bildirimi, makine nabzı.

> **Kısaca:** [Sürümler](https://github.com/ysfdurak/nabiz/releases) sayfasından `nabiz-<sürüm>-kurulum-kiti.zip`
> indirin → `.env.ornek`'i `.env` olarak kopyalayıp doldurun → `docker compose up -d` → önüne HTTPS veren ters vekil koyun.

**Üçünü birlikte mi kuruyorsunuz?** Arıza Defteri, Nabız ve Nabız Analiz için ayrı kitlerle uğraşmayın:
[`bakim-seti/`](bakim-seti/KURULUM.md) klasöründeki `bash kur.sh` üçünü tek ağda kurar ve bağlar.

## 1. Gerekenler

| Gereken | Not |
|---|---|
| Linux sunucu (ya da Windows Server + Docker) | 1 çekirdek, 512 MB bellek yeter |
| Docker Engine 24+ ve Compose | `docker compose version` |
| HTTPS veren ters vekil | Caddy, nginx ya da IIS (ARR). Uygulama yalnız `127.0.0.1:8080` dinler. |
| İnternet | **Gerekmez.** İnternetsiz sunucuda imaj arşivi kullanılır (aşağıda). |

## 2. Paketi indirip doğrulayın

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
unzip nabiz-<sürüm>-kurulum-kiti.zip && cd nabiz-<sürüm>-kurulum-kiti
```

**İnternetsiz sunucu:** imajı arşivden yükleyin; compose aynı adı bulur ve dışarıdan çekmez.

```bash
gunzip -c nabiz-<sürüm>-docker-imaji.tar.gz | docker load
```

## 3. Ayarlar ve çalıştırma

```bash
cp .env.ornek .env
nano .env        # aşağıdaki tablodaki zorunlu alanlar
docker compose up -d
docker compose ps            # "healthy" görünmeli
curl -s http://127.0.0.1:8080/healthz
```

| Ayar | Ne yazılır |
|---|---|
| `APP_URL` | HTTPS adres (ör. `https://nabiz.kurum.local/`) |
| `NABIZ_SAAT_DILIMI` | Kurumun saat dilimi, ör. `Europe/London` (boşsa Türkiye). Gün, vardiya, gecikme ve raporlar buna göredir; yaz saati kendiliğinden işler / Time zone of the organisation (default Turkey) |
| `GIRIS` | `kisi` (kurumda varsayılan, 0.3.2): herkes kendi kişi kodu + PIN'iyle. `site`: ortak şifre (`SITE_SIFRESI`); bu kipte mühendislik yöneticisine özel işler ve her onay/ret mühendislik yöneticisinin PIN'ini ister, mühendislik yöneticisi dışında herkesin kapattığı etiket mühendislik yöneticisinin onayına düşer (0.3.3) |
| `ARIZA_DEFTERI_URL` | **Zorunlu.** Arıza Defteri'nin adresi (aynı Docker ağında `http://ariza-defteri:8080`). Ekipman, kişi ve arıza türleri orada tanımlanır; boşsa Nabız açılmaz ve nedenini kayda yazar |
| `ARIZA_YAZMA_ANAHTARI` | Önerilir: ekipmanı durduran etiket Arıza Defteri'ne arıza olarak düşsün. Boşsa gönderim yalnız benzetim olur |
| `ANALIZ_URL` | İsteğe bağlı: Nabız Analiz servisi |

**Arıza Defteri anahtarı (Arıza Defteri 0.5.0 ve sonrası):** Nabız'a Arıza Defteri'nde kendi adıyla ayrı bir istemci
anahtarı verin; Arıza Defteri her kayda "yazan uygulama" olarak `nabiz` yazar ve anahtar tek başına iptal edilebilir.

1. Anahtarı üretin: `openssl rand -hex 32`
2. Arıza Defteri'nin `.env`'ine ekleyin (başka istemciler varsa virgülle): `ISTEMCI_ANAHTARLARI=nabiz:<üretilen anahtar>`,
   sonra Arıza Defteri'ni yeniden başlatın: `docker compose up -d`
3. Aynı anahtarı Nabız'ın `.env`'ine yazın: `ARIZA_YAZMA_ANAHTARI=<üretilen anahtar>` ve `docker compose up -d`

Eski kurulumlar bozulmaz: Arıza Defteri'nin `YAZMA_ANAHTARLARI`'ndaki tek anahtar çalışmaya devam eder (kayıtta yazan
uygulama o zaman ad yerine "yazma" görünür). Geçişte önce 1–3'ü yapın, Nabız'dan yeni etiket gittiğini görünce eski anahtarı
`YAZMA_ANAHTARLARI`'ndan silin.

Arıza Defteri'nde bir kişiye **ayrılış tarihi** girilirse Nabız o günden sonra kişiyi listelerde pasif gösterir (en geç
beş dakikada; liste beş dakikada bir yenilenir). Arada açılmış bir kaydın gönderimi "kişi ayrılmış" diye dönerse kayıt silinmez;
etiket sayfasında mühendislik yöneticisi başka kişi seçip yeniden gönderir.

**Kullanıcılar:** depodaki `docs/SUNUCU_KURULUMU.md` → "Kişiye özel giriş".

## 4. HTTPS (ters vekil)

```caddy
# Caddyfile örneği
nabiz.kurum.local {
    reverse_proxy 127.0.0.1:8080
}
```

nginx'te `proxy_pass http://127.0.0.1:8080;` ile `proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto https;
proxy_set_header X-Forwarded-For $remote_addr;`
satırları yeter. `APP_URL` bu adresle aynı olmalı (çerezler buna göre `Secure` olur).

## 5. BT için: veri nerede, dışarıya ne gider?

| Soru | Cevap |
|---|---|
| Veri nerede? | `/data` Docker biriminde (nabiz.db). |
| Yedek | `docker compose exec nabiz node tools/yedek.mjs al /data/yedek` (çalışırken alınır, kendini denetler, son 14 yedek kalır), sonra sunucu dışına: `docker compose cp nabiz:/data/yedek ./yedek`. Çalışan veritabanının dosyasını doğrudan kopyalamayın (`tar`, `cp`): kopya bozuk çıkabilir. |
| Geri yükleme | `docker compose stop nabiz` → `docker compose run --rm nabiz node tools/yedek.mjs geri-yukle /data/yedek/<dosya>` → `docker compose start nabiz`. Eski veri silinmez, `.eski-<zaman>` adıyla saklanır. |
| Dışarıya ne gider? | Yalnız sizin tanımladığınız iç adreslere (Arıza Defteri, Nabız Analiz). Başka hiçbir yere. |
| Kap güvenliği | Kök dosya sistemi salt okunur, Linux yetkileri kapalı, yetki yükseltme yok, bellek ve süreç sınırlı (`compose.yml`). |
| Güncelleme | `.env`'de `SURUM`'u yeni sürüme yazın → `docker compose pull && docker compose up -d` (internetsiz: yeni imaj arşivini `docker load`). Veri birimi korunur. |
| Claude bağlantısı (MCP) | Varsayılan **kapalı** (`MCP_ENABLED=false`). Açılırsa erişim anahtarla; araçlar salt okumadır ve kişi kimliği taşımadığı için kişi bazlı ölçüleri (hızlı kontrol yapan kişiler, sorumlu başına yük) vermez. Ayrıntı: depodaki [docs/SUNUCU_KURULUMU.md](https://github.com/ysfdurak/nabiz/blob/main/docs/SUNUCU_KURULUMU.md) → "Yapay zekâ bağlantısı (MCP)". |
| Kim neyi görür? | Etiket listeleri herkese açıktır (görsel yönetim). Özet ekranının kişi bazlı bölümleri ve sabah özetindeki "Gecikme kimde" yalnız mühendislik yöneticisine; atanmış etiketin sorumlusunu yalnız mühendislik yöneticisi ya da mevcut sorumlu değiştirir, sorumlusuz etiketi teknisyen kendine alır; her sorumlu değişikliği etiketin geçmişinde. |

Ayrıntılı sunucu notları ve kurum hesabıyla giriş (OIDC): depodaki [docs/SUNUCU_KURULUMU.md](https://github.com/ysfdurak/nabiz/blob/main/docs/SUNUCU_KURULUMU.md).

## 6. Kullanıyorsanız haber verin (isteğe bağlı)

Uygulama kendiliğinden bildirim göndermez. Kurumunuzda kullanıyorsanız [bir e-posta](mailto:iletisim@ysfdurak.com?subject=Nabız%20kurumda%20kullan%C4%B1l%C4%B1yor)
bizi sevindirir ve güvenlik güncellemelerinden haberdar olmanızı sağlar.

## 7. Lisans

PolyForm Shield 1.0.0: kişisel, okul ve kurum içi kullanım ücretsizdir ve izin gerektirmez; satış ve rakip ürün yazılı
izne bağlıdır (`LICENSE.md`).

---

## English summary

Nabız runs on your own server with Docker; data stays in the `/data` volume on your network. Download the install kit
from [Releases](https://github.com/ysfdurak/nabiz/releases), copy `.env.ornek` to `.env` and fill in the required
settings, then `docker compose up -d` and put an HTTPS reverse proxy in front (the app listens on `127.0.0.1:8080`).
No internet needed: load the image archive with `docker load`. Each release is smoke-tested in CI in a container with
no network, a read-only root and no Linux capabilities. MCP (Claude connection) is off by default. Nothing is sent out
unless you configure it. Licence: PolyForm Shield 1.0.0 (free for personal, school and internal use).
