"""Tarayıcı duman testi (telefon boyutu): kişi seç → ekipman kartı → vardiya kontrolü (1 sorun) → etiket + fotoğraf →
etiket sayfası (benzetim gönderimi) → etiketler → özet → QR. Konsol hatası ve CSP ihlali olmamalı. Ekran görüntüleri docs/ekranlar/.
Kullanım: python3 tests/tarayici/duman_test.py [chrome-yolu] [adres]   (sunucu çalışıyor olmalı: npm run start:dev)"""
import sys, io, tempfile, json, re
from pathlib import Path
from playwright.sync_api import sync_playwright

KOK = Path(__file__).resolve().parents[2]
_KAT = (KOK / "web" / "i18n-en.js").read_text(encoding="utf-8")
_KAT = json.loads(_KAT[_KAT.index("{"):_KAT.rindex("}") + 1])
_AD = r"[A-ZÇĞİÖŞÜ][a-zçğıöşü]+"
# İzinli: i18n.json turkce_izin ve örnek verideki "Ad Soyad" değerlerinden katalogda karşılığı olmayanlar (kişi adları)
IZINLI = sorted(set(json.loads((KOK / "i18n.json").read_text(encoding="utf-8")).get("turkce_izin", []))
                | {x for f in (KOK / "src" / "cekirdek").glob("*.js")
                   for tam in re.findall(rf"'({_AD} {_AD})'", f.read_text(encoding="utf-8")) if tam not in _KAT
                   for x in (tam, *tam.split())}, key=len, reverse=True)
# Örnek kişiler ortak evrenden gelir (sablonlar/evren): adları ve ad parçaları özel addır, çevrilmez.
IZINLI = sorted(set(IZINLI) | {x for k in json.loads((KOK / "veri/evren/evren.json").read_text(encoding="utf-8"))["kisiler"]
                               for x in (k["ad"], *k["ad"].split())}, key=len, reverse=True)
GORUNEN_JS = """(izin) => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { if (n.parentElement.closest('[translate=no], script, style, textarea, .gizli')) continue;
    let t = n.textContent; for (const k of izin) t = t.split(k).join(''); if (/[çğıöşüÇĞİÖŞÜ]/.test(t)) out.push(n.textContent.trim().slice(0, 120)); }
  return out; }"""

chrome = sys.argv[1] if len(sys.argv) > 1 else None
adres = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8081/"
cikti = Path(__file__).resolve().parents[2] / "docs" / "ekranlar"
cikti.mkdir(parents=True, exist_ok=True)

# Fotoğraf: Pillow varsa gerçek bir JPEG, yoksa en küçük geçerli JPEG
foto = Path(tempfile.gettempdir()) / "nabiz-test.jpg"
try:
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (1600, 1200), (200, 190, 170)); d = ImageDraw.Draw(im); d.ellipse((600, 700, 900, 850), fill=(60, 45, 20))
    im.save(foto, "JPEG", quality=85)
    beklenen_genislik = 1280  # 1600 piksel 1280'e küçültülmeli
except ImportError:
    beklenen_genislik = 1  # 1×1 JPEG küçültülmez
    foto.write_bytes(bytes.fromhex("ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b080001000101011100ffc4001f0000010501010101010100000000000000000102030405060708090a0bffda0008010100003f00d2cf20ffd9"))

def etiketi_ac(s, ad, yine):
    """Örnek veride o gün aynı madde için açık etiket olabilir: uygulama önce sorar, test yine de açar."""
    s.get_by_role("button", name=ad, exact=True).click()
    for _ in range(50):
        if "#/etiket/" in s.url: return
        if s.get_by_role("button", name=yine).count(): s.get_by_role("button", name=yine).click()
        s.wait_for_timeout(100)
    raise AssertionError("etiket açılmadı")


hatalar = []
with sync_playwright() as p:
    t = p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch()
    for tema in ["light", "dark"]:
        b = t.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, color_scheme=tema, is_mobile=True, has_touch=True)
        s = b.new_page()
        # Bağlantısız adımda tarayıcının kendi "ERR_INTERNET_DISCONNECTED" kaydı beklenen sonuçtur, hata sayılmaz
        s.on("console", lambda m: hatalar.append(f"{tema}: {m.text}") if m.type in ("error", "warning") and "ERR_INTERNET_DISCONNECTED" not in m.text and "409 (Conflict)" not in m.text else None)
        s.on("pageerror", lambda e: hatalar.append(f"{tema}: {e}"))
        ek = "" if tema == "light" else "-koyu"
        s.goto(adres)
        s.wait_for_selector("#kisi-penceresi[open]")
        s.screenshot(path=str(cikti / f"kisi-secimi{ek}.png"))
        s.locator("#kisi-listesi button").filter(has_text="Operatör").first.click()  # önce rol (Aralık 2026)
        s.get_by_role("button", name="Ali Yılmaz").click()
        s.wait_for_selector(".liste .satir")
        s.screenshot(path=str(cikti / f"ekipman{ek}.png"), full_page=False)
        if tema == "dark":
            b.close(); continue
        s.goto(adres + "#/e/RT-03")
        s.wait_for_selector(".kart-baslik h1")
        s.wait_for_selector(".bakim-satir .rozet")
        assert "Son bakım" in s.inner_text(".bakim-satir")
        s.screenshot(path=str(cikti / "kart.png"), full_page=True)
        s.goto(adres + "#/kontrol/RT-03")
        s.wait_for_selector(".madde")
        assert s.get_by_text('Hepsini "tamam"').count() == 0, "toplu işaretleme yok (bakmadan işaretlemeyi kolaylaştırır)"
        for i in range(s.locator(".madde").count()):
            s.locator(".madde").nth(i).get_by_role("button", name="Tamam").click()
        s.locator(".madde").nth(1).get_by_role("button", name="Sorun var").click()
        s.screenshot(path=str(cikti / "kontrol.png"), full_page=True)
        s.get_by_role("button", name="Kaydet").click()
        # Sorun varsa kayıttan sonra doğrudan etiket formu açılır, madde seçili ve açıklama dolu gelir (17 Aralık 2026 kör testi)
        s.wait_for_selector("#aciklama")
        assert s.input_value("#aciklama").startswith("Uygun değil"), "açıklama sorun metniyle dolu gelir"
        assert s.input_value("#madde"), "madde seçili gelir"
        s.fill("#aciklama", "Direkte yağ izi var")
        assert s.get_attribute("#foto", "capture") and s.get_attribute("#foto-sec", "capture") is None, "çek kamerayı, seç galeriyi açar"
        with s.expect_file_chooser() as secici:
            s.get_by_role("button", name="Galeriden seç").click()
        secici.value.set_files(str(foto))
        s.wait_for_selector(".onizleme:not(.gizli)")
        with s.expect_file_chooser() as secici:
            s.get_by_role("button", name="Fotoğraf çek").click()
        secici.value.set_files(str(foto))
        s.wait_for_selector(".onizleme:not(.gizli)")
        # Kırmızıda tek soru: "Ekipman çalışabiliyor mu?" (varsayılan yok)
        s.locator("fieldset.durus-soru label", has_text="Hayır").click()
        # Operatör kırmızıda sorumlu/hedef seçmez (bakım belirler); "kimi çağırdın" notu düşer
        assert s.locator("#sorumlu").is_hidden() and s.locator("#hedef").is_hidden()
        assert s.locator("#cagrilan option").count() >= 7, "kimseyi + 6 teknisyen + mühendislik yöneticisi"
        s.select_option("#cagrilan", "K-MKAYA")
        s.screenshot(path=str(cikti / "etiket-ac.png"), full_page=True)
        etiketi_ac(s, "Etiketi aç", "Yine de yeni etiket aç")
        s.wait_for_selector("text=Bağlı sistemler")
        s.wait_for_selector("img.foto")
        assert s.locator("text=Benzetim").count() == 1, "yalnız Arıza Defteri gönderimi (benzetim)"
        assert s.locator("text=Pusula").count() == 0, "Pusula bağlantısı kaldırıldı"
        assert s.locator("text=Sorumluyu ve hedef tarihi teknisyen ya da mühendislik yöneticisi değiştirir").count() == 1
        assert s.locator("text=Murat Kaya adlı kişiyi çağırdı").count() == 1
        s.screenshot(path=str(cikti / "etiket.png"), full_page=True)
        # Görsel yavaş makinede (CI) geç yüklenir; yüklenene kadar bekle (wait_for_function CSP'ye takılır)
        genislik = 0
        for _ in range(50):
            genislik = s.evaluate("(() => { const i = document.querySelector('img.foto'); return i && i.complete ? i.naturalWidth : 0 })()")
            if genislik:
                break
            s.wait_for_timeout(100)
        assert genislik == beklenen_genislik, f"fotoğraf genişliği {beklenen_genislik} olmalı, gelen: {genislik}"
        # Operatör kırmızıyı kapatamaz; teknisyene geç ve kapat
        assert s.locator("text=Kırmızı etiketi teknisyen ya da mühendislik yöneticisi kapatır").count() == 1
        s.click("#kisi-dugme"); s.get_by_role("button", name="← Rol değiştir").click()
        s.locator("#kisi-listesi button").filter(has_text="Teknisyen").first.click(); s.get_by_role("button", name="Serkan Aydın").click()
        s.wait_for_selector("form.ata select")
        # Teknisyen sorumlu atar ve hedefi değiştirir
        s.select_option("form.ata select", "K-SAYDIN")
        s.get_by_role("button", name="Kaydet").click()
        s.wait_for_selector("text=Sorumlu ve hedef kaydedildi")
        s.wait_for_selector("dd:has-text('Serkan Aydın')")
        s.screenshot(path=str(cikti / "etiket-ata.png"), full_page=True)
        s.wait_for_selector("form.kapat textarea")
        s.fill("form.kapat textarea", "Hortum değiştirildi")
        # Başkasının açtığı etiketi teknisyen kapatınca açanın onayına gider (17 Aralık 2026)
        s.get_by_role("button", name="Çözüldü, onaya gönder").click()
        s.wait_for_selector("text=Kapatan")
        s.wait_for_selector(".kart-baslik .rozet:has-text('Onay bekliyor')")
        s.goto(adres + "#/etiketler?durum=acik&renk=&ek=geciken")
        s.wait_for_selector("h1:has-text('Etiketler')")
        s.wait_for_selector(".liste .satir")
        assert s.locator(".rozet:has-text('gecikti')").count() >= 1, "vitrin örneğinde geciken etiket görünmeli"
        s.screenshot(path=str(cikti / "etiketler-geciken.png"))
        s.goto(adres + "#/etiketler?durum=acik&renk=kirmizi")
        s.wait_for_selector("h1:has-text('Etiketler')")
        s.screenshot(path=str(cikti / "etiketler.png"))
        # V2: duruş kaydı, kayıp ve OEE, güvenilirlik, A3
        s.goto(adres + "#/durus/KV-02")
        s.wait_for_selector("#tur")
        s.select_option("#tur", "KV-HIZ")
        s.fill("#sure", "25")
        s.fill("#aciklama", "Hat yavaşladı")
        s.get_by_role("button", name="Kaydet").click()
        s.wait_for_selector(".durus")
        s.goto(adres + "#/kayip")
        s.wait_for_selector(".selale")
        assert "En büyük kayıp" in s.inner_text(".sonuc"), "Kayıp sayfası tek cümlelik sonuçla açılmalı"
        s.wait_for_selector("svg polyline")
        s.screenshot(path=str(cikti / "kayip.png"), full_page=True)
        s.goto(adres + "#/bakim")
        s.wait_for_selector("svg.beta")
        s.wait_for_selector("h2:has-text('Bakım takvimi')")
        assert s.locator("nav.sekmeler a[aria-current]").inner_text() == "Bakım"
        assert "akvime göre" in s.locator(".sonuc").first.inner_text()
        sonuc = " ".join(s.locator(".sonuc").all_inner_texts())
        assert "uzatılabilir" in sonuc or "sıklaştırılmalı" in sonuc
        assert s.locator(".tur-kisa li").count() >= 5, "rastgele türler kısa listede"
        s.screenshot(path=str(cikti / "analiz.png"), full_page=True)
        s.locator(".tur-satir a", has_text="RT-MAS").click()
        s.wait_for_selector(".a3-bolum")
        assert s.locator(".a3-bolum").count() == 7
        s.screenshot(path=str(cikti / "a3.png"), full_page=True)
        # Emniyet maddesi: beyaz seçilemez, "çalışamıyor" işaretli ve değiştirilemez
        s.goto(adres + "#/etiket-ac/KV-01?madde=acil")
        s.wait_for_selector("#aciklama")
        assert s.locator("input[name=renk][value=beyaz]").is_disabled()
        assert s.locator("input[name=durus][value=hayir]").is_checked() and s.locator("input[name=durus][value=evet]").is_disabled()
        assert s.get_by_text("Emniyet maddesi: ekipmanı kullanma").is_visible()
        s.screenshot(path=str(cikti / "etiket-emniyet.png"))
        s.goto(adres + "#/ozet")
        s.wait_for_selector(".kpi")
        # Kişi kırılımı yalnız şefe (ön test kararı 18 Aralık 2026): teknisyen sorumlu yükünü görmez, sunucu da vermez
        s.wait_for_selector("text=yalnız mühendislik yöneticisinin özetinde görünür")
        assert s.locator("h2:has-text('Sorumlu başına açık iş')").count() == 0
        s.click("#kisi-dugme"); s.get_by_role("button", name="← Rol değiştir").click()
        s.locator("#kisi-listesi button").filter(has_text="Mühendislik yöneticisi").first.click(); s.get_by_role("button", name="Elif Yıldırım").click()
        s.wait_for_selector("h2:has-text('Sorumlu başına açık iş')")
        s.locator("details.bildirim-ac summary").click()
        s.wait_for_selector(".bildirim-onizleme pre")
        assert "geciken" in s.inner_text(".bildirim-onizleme"), "sabah özeti önizlemesi geciken etiketleri göstermeli"
        assert s.locator(".kpi:has-text('Hızlı kontrol')").count() == 1
        s.screenshot(path=str(cikti / "ozet.png"), full_page=True)
        s.goto(adres + "#/olgunluk")
        s.wait_for_selector(".adimlar")
        assert s.locator(".adimlar").count() == 5 and s.locator(".adim").count() == 35
        s.screenshot(path=str(cikti / "olgunluk.png"), full_page=True)
        # Bağlantısız kontrol (kıyas, Aralık 2026): ağ yokken kaydet → telefonda saklanır; ağ gelince bir kez gönderilir
        s.goto(adres + "#/kontrol/FL-02")
        s.wait_for_selector(".madde")
        for i in range(s.locator(".madde").count()):
            s.locator(".madde").nth(i).get_by_role("button", name="Tamam").click()
        b.set_offline(True)
        s.get_by_role("button", name="Kaydet").click()
        s.wait_for_selector("text=Bağlantı yok: kontrol telefonda saklandı")
        assert s.is_visible("#bekleyen-serit") and "1 kontrol" in s.inner_text("#bekleyen-serit")
        s.screenshot(path=str(cikti / "kontrol-baglantisiz.png"))
        b.set_offline(False)
        s.evaluate("window.dispatchEvent(new Event('online'))")
        s.wait_for_selector("text=FL-02 kontrolü gönderildi.")
        s.wait_for_selector("#bekleyen-serit.gizli", state="attached")
        kart = s.evaluate("fetch('/v1/ekipman/FL-02').then(r => r.json())")
        assert kart["buVardiya"] and kart["buVardiya"]["sureSn"] >= 0, "kuyruktaki kontrol bu vardiyaya kaydedilmiş olmalı"
        # Ağ yok ve telefonun deposu dolu: "saklandı" denmez, form açık kalır, ağ gelince aynı düğme gönderir (24 Aralık 2026)
        s.goto(adres + "#/kontrol/FL-04")
        s.wait_for_selector(".madde")
        for i in range(s.locator(".madde").count()):
            s.locator(".madde").nth(i).get_by_role("button", name="Tamam").click()
        s.evaluate("""() => { let n = 1 << 20, i = 0; while (n > 0) { try { localStorage.setItem('dolgu' + (i++), 'x'.repeat(n)); } catch { n = n >> 1; } } }""")
        b.set_offline(True)
        s.get_by_role("button", name="Kaydet").click()
        s.wait_for_selector("text=kayıt saklanamadı")
        assert s.locator("text=Bağlantı yok: kontrol telefonda saklandı").count() == 0 and s.locator(".madde").count() > 0
        b.set_offline(False)
        s.evaluate("Object.keys(localStorage).filter((k) => k.startsWith('dolgu')).forEach((k) => localStorage.removeItem(k))")
        s.get_by_role("button", name="Kaydet").click()
        s.wait_for_selector(".madde", state="detached")
        assert s.evaluate("fetch('/v1/ekipman/FL-04').then(r => r.json())")["buVardiya"]
        # Kalıcı hata bildirimi düğmeyi örtmemeli (ajan, ortak gece yük testi 4–5 Aralık 2026): bağlantı yokken
        # "Etiketi aç" → kalıcı hata; kullanıcı aynı düğmeye yeniden dokunabilmeli (Playwright tıklaması örtülüyse düşer).
        # (Etiket artık kuyruğa girdiği için aynı düzen duruş formunda denenir.)
        s.goto(adres + "#/durus/FL-03")
        s.wait_for_selector("#tur")
        s.select_option("#tur", "FL-HID"); s.fill("#sure", "5")
        b.set_offline(True)
        s.evaluate("[...document.querySelectorAll('button')].find(x => x.textContent === 'Kaydet').scrollIntoView({block: 'end'})")
        s.get_by_role("button", name="Kaydet").click()  # telefonda sayfanın sonundaki düğme
        s.wait_for_selector(".bildirim.hata:not(.gizli)")
        assert "Bağlantı yok" in s.inner_text("#bildirim")
        # Düğme bildirimin üstüne kaydırılabilmeli: sayfa sonunda düğmenin altında en az bildirim yüksekliği kadar yer olmalı
        bosluk, yukseklik = s.evaluate("""() => { const d = [...document.querySelectorAll('button')].find(x => x.textContent === 'Kaydet');
          const alt = d.getBoundingClientRect().bottom + scrollY, b = document.getElementById('bildirim').getBoundingClientRect();
          return [document.documentElement.scrollHeight - alt, innerHeight - b.top]; }""")
        assert bosluk >= yukseklik, f"kalıcı hata bildirimi 'Kaydet' düğmesini örtüyor ({bosluk} < {yukseklik} px)"
        b.set_offline(False)
        s.get_by_role("button", name="Kaydet").click(timeout=5000)
        s.wait_for_url("**#/e/FL-03")
        # Bağlantısız etiket (17 Aralık 2026): kontrol gibi telefonda saklanır, bağlantı gelince bir kez açılır
        s.goto(adres + "#/etiket-ac/FL-03")
        s.wait_for_selector("#aciklama")
        s.fill("#aciklama", "Bağlantısız açılan etiket")
        b.set_offline(True)
        s.get_by_role("button", name="Etiketi aç").click()
        s.wait_for_selector("text=Bağlantı yok: etiket telefonda saklandı")
        assert "1 etiket" in s.inner_text("#bekleyen-serit")
        b.set_offline(False)
        s.evaluate("window.dispatchEvent(new Event('online'))")
        s.wait_for_selector("text=FL-03 etiketi gönderildi.")
        kart = s.evaluate("fetch('/v1/ekipman/FL-03').then(r => r.json())")
        assert sum(e["aciklama"] == "Bağlantısız açılan etiket" for e in kart["acikEtiketler"]) == 1
        s.goto(adres + "#/qr")
        s.wait_for_selector(".qr img")
        for _ in range(50):  # wait_for_function CSP'li sayfada çalışmaz (dizeyi eval eder); evaluate ile yokla
            if s.evaluate("[...document.querySelectorAll('.qr img')].slice(0,4).every(i => i.complete && i.naturalWidth > 0)"): break
            s.wait_for_timeout(100)
        s.screenshot(path=str(cikti / "qr.png"))
        b.close()
    # İngilizce sürüm (Aralık 2026): bütün sekmeler, kontrol → etiket akışı, A3; ekranda çevrilmemiş metin kalmamalı
    # (kaynak denetimi tools/i18n/i18n_kontrol.py; burada sunucudan, Arıza Defteri'nden ve Nabız Analiz'den gelen metin)
    b = t.new_context(viewport={"width": 390, "height": 844}); s = b.new_page()
    s.on("pageerror", lambda e: hatalar.append(f"en: {e}"))
    s.goto(adres + "?lang=en")
    s.wait_for_selector("#kisi-penceresi[open]")
    s.locator("#kisi-listesi button").filter(has_text="Operator").first.click()
    s.get_by_role("button", name="Chris Taylor").click()
    s.wait_for_selector(".liste .satir")
    s.screenshot(path=str(cikti / "ekipman-en.png"))
    s.goto(adres + "?lang=en#/kontrol/RT-03")
    s.wait_for_selector(".madde")
    for i in range(s.locator(".madde").count()):
        s.locator(".madde").nth(i).get_by_role("button", name="OK").click()
    s.locator(".madde").nth(1).get_by_role("button", name="Problem").click()
    s.get_by_role("button", name="Save").click()
    s.wait_for_selector("#aciklama")
    s.fill("#aciklama", "Yağ izi")
    s.locator("fieldset.durus-soru label", has_text="Yes").click()
    etiketi_ac(s, "Open the tag", "Open a new tag anyway")
    s.wait_for_selector("text=Owner and target")
    # Kişi adları Arıza Defteri'nden gelir: izin listesine sunucudaki ana veriden eklenir
    IZINLI_T = sorted(set(IZINLI) | {x for ad in s.evaluate("fetch('v1/baslangic').then(r => r.json()).then(v => v.kisiler.map(k => k.ad))") for x in (ad, *ad.split())}, key=len, reverse=True)
    gorunen = s.evaluate(GORUNEN_JS, IZINLI_T)
    for yol, bekle in [("#/etiketler?durum=acik&renk=&ek=geciken", "h1"), ("#/durus/KV-02", "#tur"), ("#/kayip", ".selale"), ("#/bakim", "svg.beta"),
                       ("#/a3/RT-MAS", ".a3-bolum"), ("#/ozet", ".kpi"), ("#/olgunluk", ".adimlar"), ("#/qr", ".qr img")]:
        s.goto(adres + "?lang=en" + yol)
        s.wait_for_selector(bekle)
        s.wait_for_timeout(400)
        gorunen += s.evaluate(GORUNEN_JS, IZINLI_T)
        if yol == "#/bakim":
            s.screenshot(path=str(cikti / "analiz-en.png"), full_page=True)
    eksik = sorted({x for x in s.evaluate("i18nEksik()") + gorunen if "Yağ izi" not in x})  # kullanıcının yazdığı metin çevrilmez
    assert not eksik, f"İngilizce ekranda çevrilmemiş metin: {eksik[:15]}"
    assert s.locator("#dil").inner_text() == "Türkçe"
    b.close()
    t.close()
if hatalar:
    print("\n".join(hatalar)); sys.exit(1)
print("Duman testi geçti; ekran görüntüleri:", cikti)
