"""Kurum girişi (tarayıcı): girişten sonra uygulama açılmalı. İki kip: ortak site şifresi (GIRIS=site), kişi kodu + PIN (GIRIS=kisi).
Giriş location.hash'i değiştirir; ekran değişince bayat sayılan yanıt /v1/baslangic olursa giriş ekranı takılı kalır (17 Aralık 2026).
API testleri bunu göremez: sunucu 200 döner, takılan ekrandır. Sunucuları kendisi açar, gerçek veriye dokunmaz.
Kullanım: python3 tests/tarayici/giris_test.py [chrome-yolu]"""
import os, re, signal, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

KOK = Path(__file__).resolve().parents[2]
chrome = sys.argv[1] if len(sys.argv) > 1 else None
SIFRE = "giris-testi-sifresi-2026"
NODE = ["node", "--disable-warning=ExperimentalWarning"]


def sunucu(port, giris, dizin):
    env = {**os.environ, "MOD": "kurum", "GIRIS": giris, "SITE_SIFRESI": SIFRE, "PORT": str(port), "APP_URL": f"http://localhost:{port}/", "DATA_DIR": dizin}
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


def kisi_gir(s, env):
    cikti = subprocess.run([*NODE, "server/pin.js", "K-AKOC"], cwd=KOK, env=env, capture_output=True, text=True, check=True).stdout
    s.fill("#kisi-kod", "K-AKOC")
    s.fill("#pin", re.search(r"\b\d{6,8}\b", cikti).group())
    s.get_by_role("button", name="Giriş").click()


with sync_playwright() as p:
    t = p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch()
    for port, giris, alan, gir in [(8086, "site", "#sifre", site_gir), (8087, "kisi", "#kisi-kod", kisi_gir)]:
        with tempfile.TemporaryDirectory() as dizin:
            srv, env = sunucu(port, giris, dizin)
            try:
                # Adres hash'siz açılır (kullanıcının yazdığı gibi): girişin hash değişimi ekran numarasını artırır
                for yol in ["", "#/etiketler"]:
                    b = t.new_context(viewport={"width": 390, "height": 844})
                    s = b.new_page()
                    s.goto(f"http://localhost:{port}/{yol}")
                    s.wait_for_selector(alan)
                    gir(s, env)
                    s.wait_for_selector(".liste .satir", timeout=8000, state="attached")
                    assert s.locator(alan).count() == 0, f"GIRIS={giris} {yol!r}: giriş ekranı açık kaldı"
                    b.close()
                print(f"GIRIS={giris}: tamam")
            finally:
                srv.send_signal(signal.SIGTERM)
                srv.wait(10)
    t.close()
