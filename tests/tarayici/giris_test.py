"""Kurum girişi (tarayıcı): girişten sonra uygulama açılmalı. İki kip: ortak site şifresi (GIRIS=site), kişi kodu + PIN (GIRIS=kisi).
Giriş location.hash'i değiştirir; ekran değişince bayat sayılan yanıt /v1/baslangic olursa giriş ekranı takılı kalır (17 Aralık 2026).
API testleri bunu göremez: sunucu 200 döner, takılan ekrandır. Sunucuları kendisi açar, gerçek veriye dokunmaz.
Kullanım: python3 tests/tarayici/giris_test.py [chrome-yolu]"""
import http.server, os, re, signal, subprocess, sys, tempfile, threading, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

KOK = Path(__file__).resolve().parents[2]
chrome = sys.argv[1] if len(sys.argv) > 1 else None
SIFRE = "giris-testi-sifresi-2026"
NODE = ["node", "--disable-warning=ExperimentalWarning"]


class Defter(http.server.BaseHTTPRequestHandler):
    """Kurum kipi listeleri yalnız Arıza Defteri'nden alır (NB-08): burada yerine gömülü listeyi veren küçük sunucu."""
    def do_GET(self):
        var = self.path.startswith("/v1/ana-veriler")
        self.send_response(200 if var else 404)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write((KOK / "veri/ana-veriler.json").read_bytes() if var else b'{"hata": "yok"}')

    def log_message(self, *a):
        pass


defter = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Defter)
threading.Thread(target=defter.serve_forever, daemon=True).start()


def sunucu(port, giris, dizin):
    env = {**os.environ, "ARIZA_DEFTERI_URL": f"http://127.0.0.1:{defter.server_port}", "MOD": "kurum", "GIRIS": giris, "SITE_SIFRESI": SIFRE, "PORT": str(port), "APP_URL": f"http://localhost:{port}/", "DATA_DIR": dizin}
    s = subprocess.Popen([*NODE, "server/index.js"], cwd=KOK, env=env)
    for _ in range(100):
        try:
            urllib.request.urlopen(f"http://localhost:{port}/healthz", timeout=1).read()
            return s, env
        except OSError:
            time.sleep(0.1)
    s.kill()
    raise AssertionError("sunucu açılmadı")


def site_gir(s, env):
    s.fill("#sifre", SIFRE)
    s.get_by_role("button", name="Giriş").click()
    s.wait_for_selector("#kisi-penceresi[open]", timeout=8000)


def kisi_gir(s, env, kod="K-EYILDIRIM"):
    cikti = subprocess.run([*NODE, "server/pin.js", kod], cwd=KOK, env=env, capture_output=True, text=True, check=True).stdout
    s.fill("#kisi-kod", kod)
    s.fill("#pin", re.search(r"\b\d{6,8}\b", cikti).group())
    s.get_by_role("button", name="Giriş").click()


def ortak_telefon(t, port, env):
    """Ön test 18 Aralık 2026: ileti "çıkış yapıp gir" diyordu ama çıkış düğmesi yoktu; ortak telefonda sonraki kişi önceki
    kişinin oturumuyla kayıt açıyordu. Ayrıca bekleyen (bağlantısız) kayıt başka kişinin oturumunda 403 alıp siliniyordu."""
    b = t.new_context(viewport={"width": 390, "height": 844})
    s = b.new_page()
    s.goto(f"http://localhost:{port}/")
    s.wait_for_selector("#kisi-kod")
    kisi_gir(s, env, "K-O01")
    s.wait_for_selector(".liste .satir", timeout=8000, state="attached")
    # Ali'nin raf arasında bağlantısız bitirdiği kontrol telefonda bekliyor
    bekleyen = """() => { const sonuc = ['aku','hidrolik','lastik','fren','ikaz','catal'].map((madde) => ({ madde, durum: 'ok' }));
      localStorage.setItem('nabiz_bekleyen_kontrol', JSON.stringify([{ ekipman: 'FL-01', kisi: 'K-O01', baslangicMs: Date.now() - 120000,
        bitisMs: Date.now() - 60000, istemciId: 'ortak-telefon-0001', sonuc }])); }"""
    b.set_offline(True)
    s.evaluate(bekleyen)
    s.click("#kisi-dugme")
    s.wait_for_selector("#kisi-penceresi[open]")
    assert "1 kaydın bekliyor" in s.inner_text("#kisi-listesi"), "çıkışta bekleyen kayıt söylenmeli"
    s.evaluate("() => localStorage.removeItem('nabiz_bekleyen_kontrol')")  # bağlantı gelince Ali'nin oturumuyla gitmesin
    b.set_offline(False)
    s.get_by_role("button", name=re.compile("Çıkış yap")).click()
    s.wait_for_selector("#kisi-kod", timeout=8000)
    s.evaluate(bekleyen)  # kayıt Ali çıktıktan sonra hâlâ telefonda (ör. bağlantı çıkıştan sonra geldi)
    # Sonraki vardiyanın operatörü (Mehmet) girer: Ali'nin kaydı onun oturumuyla gönderilmez, silinmez
    kisi_gir(s, env, "K-O02")
    s.wait_for_selector(".liste .satir", timeout=8000, state="attached")
    s.wait_for_timeout(1500)
    kuyruk = s.evaluate("() => JSON.parse(localStorage.getItem('nabiz_bekleyen_kontrol') || '[]').length")
    assert kuyruk == 1, f"başka kişinin bekleyen kaydı silindi (kuyrukta {kuyruk})"
    assert "başka kişinin" in s.inner_text("#bekleyen-serit"), "şerit bekleyen kaydın başka kişiye ait olduğunu söylemeli"
    # Ali yeniden girince kayıt gider
    s.click("#kisi-dugme")
    s.get_by_role("button", name=re.compile("Çıkış yap")).click()
    s.wait_for_selector("#kisi-kod", timeout=8000)
    kisi_gir(s, env, "K-O01")
    s.wait_for_selector(".liste .satir", timeout=8000, state="attached")
    s.wait_for_function("() => JSON.parse(localStorage.getItem('nabiz_bekleyen_kontrol') || '[]').length === 0", timeout=8000)
    kart = s.evaluate("async () => (await (await fetch('/v1/ekipman/FL-01')).json()).sonKontroller.map((k) => k.kisi)")
    assert "K-O01" in kart, f"Ali'nin kontrolü sunucuya ulaşmadı: {kart}"
    b.close()
    print("GIRIS=kisi ortak telefon: çıkış ve bekleyen kayıt tamam")


def sef_pin_ortak(t, port, env):
    """Kullanıcı kararı 18 Aralık 2026: ortak girişli kurumda (GIRIS=site) telefonda şef seçmek kişi bazlı bölümleri açmaz;
    şef kendi PIN'ini girince açılır, telefonda kişi değişince kapanır."""
    cikti = subprocess.run([*NODE, "server/pin.js", "K-EYILDIRIM"], cwd=KOK, env=env, capture_output=True, text=True, check=True).stdout
    pin = re.search(r"\b\d{6,8}\b", cikti).group()
    b = t.new_context(viewport={"width": 390, "height": 844})
    s = b.new_page()
    hatalar = []
    s.on("pageerror", lambda e: hatalar.append(str(e)))
    s.goto(f"http://localhost:{port}/#/ozet")
    s.wait_for_selector("#sifre")
    site_gir(s, env)
    s.get_by_role("button", name=re.compile("^Mühendislik yöneticisi")).click()
    s.get_by_role("button", name=re.compile("Elif Yıldırım")).click()
    s.evaluate("() => { location.hash = '#/ozet'; }")  # giriş ana ekrana döner
    s.wait_for_selector("#sef-pin", timeout=8000)
    assert s.get_by_role("heading", name="TPM özeti").count() == 1, "özet PIN'siz de açılmalı (kırılımsız)"
    assert s.get_by_role("heading", name="Sorumlu başına açık iş").count() == 0, "PIN'siz kişi kırılımı görünmemeli"
    s.fill("#sef-pin", "00000000")
    s.get_by_role("button", name="Aç", exact=True).click()
    s.wait_for_selector("#bildirim.hata", timeout=8000)
    assert s.get_by_role("heading", name="Sorumlu başına açık iş").count() == 0
    s.fill("#sef-pin", pin)
    s.get_by_role("button", name="Aç", exact=True).click()
    s.wait_for_selector("h2:has-text('Sorumlu başına açık iş')", timeout=8000)
    assert s.locator("#sef-pin").count() == 0
    # Telefonu sonraki kişi alır: şef doğrulaması kapanır; şef yeniden seçilince PIN yine istenir
    s.click("#kisi-dugme")
    s.get_by_role("button", name=re.compile("Rol değiştir")).click()
    s.get_by_role("button", name=re.compile("^Operatör")).click()
    s.locator("#kisi-listesi .kisi-secenek").first.click()
    s.wait_for_selector("text=yalnız mühendislik yöneticisinin özetinde görünür", timeout=8000)
    s.click("#kisi-dugme")
    s.get_by_role("button", name=re.compile("Rol değiştir")).click()
    s.get_by_role("button", name=re.compile("^Mühendislik yöneticisi")).click()
    s.get_by_role("button", name=re.compile("Elif Yıldırım")).click()
    s.wait_for_selector("#sef-pin", timeout=8000)
    assert not hatalar, hatalar
    b.close()
    print("GIRIS=site şef PIN'i: kişi bazlı bölümler yalnız PIN'le, kişi değişince kapanır")


with sync_playwright() as p:
    t = p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch()
    taban = int(os.environ.get("GIRIS_TEST_PORT", "8086"))
    for port, giris, alan, gir in [(taban, "site", "#sifre", site_gir), (taban + 1, "kisi", "#kisi-kod", kisi_gir)]:
        with tempfile.TemporaryDirectory() as dizin:
            srv, env = sunucu(port, giris, dizin)
            try:
                # Adres hash'siz açılır (kullanıcının yazdığı gibi): girişin hash değişimi ekran numarasını artırır
                for yol in ["", "#/etiketler"]:
                    b = t.new_context(viewport={"width": 390, "height": 844})
                    s = b.new_page()
                    # Oturumsuz açılış beklenen durumdur: 4xx yanıt ve konsol hatası olmamalı (24 Aralık 2026; /v1/baslangic
                    # 401 dönüyordu, her ziyarette konsola "Failed to load resource" düşüyor, gece yük testi her kullanıcıyı bir hata sayıyordu)
                    acilis = []
                    s.on("response", lambda r: r.status >= 400 and acilis.append(f"{r.status} {r.url}"))
                    s.on("console", lambda m: m.type == "error" and acilis.append(m.text))
                    s.goto(f"http://localhost:{port}/{yol}")
                    s.wait_for_selector(alan)
                    assert not acilis, f"GIRIS={giris} {yol!r}: oturumsuz açılışta hata: {acilis}"
                    gir(s, env)
                    s.wait_for_selector(".liste .satir", timeout=8000, state="attached")
                    assert s.locator(alan).count() == 0, f"GIRIS={giris} {yol!r}: giriş ekranı açık kaldı"
                    b.close()
                print(f"GIRIS={giris}: tamam")
                if giris == "kisi":
                    ortak_telefon(t, port, env)
                else:
                    sef_pin_ortak(t, port, env)
            finally:
                srv.send_signal(signal.SIGTERM)
                srv.wait(10)
    t.close()
