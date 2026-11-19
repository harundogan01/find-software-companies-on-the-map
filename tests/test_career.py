from app.career import analyze_career_page, find_career_links
from app.matching import domain_of, same_company


def test_finds_career_link_by_text():
    html = '<a href="/hakkimizda">Hakkımızda</a><a href="/tr/kariyer">Kariyer</a>'
    links = find_career_links("https://firma.com.tr/", html)
    assert links[0][1] == "https://firma.com.tr/tr/kariyer"


def test_ats_link_scores_highest():
    html = '<a href="/careers">Careers</a><a href="https://apply.workable.com/firma/">Açık pozisyonlar</a>'
    links = find_career_links("https://firma.com/", html)
    assert links[0] == (3, "https://apply.workable.com/firma/")


def test_no_open_positions_text():
    html = "<p>Şu anda açık pozisyonumuz bulunmamaktadır. CV'nizi gönderebilirsiniz.</p>"
    assert analyze_career_page("https://firma.com/kariyer", html)[0] == "page"


def test_job_links_counted():
    html = '<a href="/kariyer/ilan/backend-developer">Backend</a><a href="/kariyer/ilan/qa">QA</a>'
    status, info = analyze_career_page("https://firma.com/kariyer", html)
    assert status == "jobs" and info.startswith("2 ")


def test_domain_and_matching():
    assert domain_of("http://www.Firma.com.tr/tr") == "firma.com.tr"
    assert domain_of("https://instagram.com/firma") is None
    assert same_company("Kron", 41.1074, 29.0322, "Kron Teknoloji A.Ş.", 41.1075, 29.0323)
    assert not same_company("Mikro Yazılım", 41.11, 29.02, "Makro Yazılım", 41.11, 29.02)


def test_check_site_flow(monkeypatch):
    import asyncio
    from app import career

    pages = {
        "https://firma.com/": '<a href="/kariyer">Kariyer</a>',
        "https://firma.com/kariyer": '<a href="https://firma.com/kariyer/ilan/frontend">Frontend Developer</a>',
    }

    async def fake_fetch(client, url):
        return (url, pages[url]) if url in pages else None

    monkeypatch.setattr(career, "_fetch", fake_fetch)
    res = asyncio.run(career.check_site("https://firma.com/"))
    assert res["career_status"] == "jobs"
    assert res["career_url"] == "https://firma.com/kariyer"

    pages["https://firma.com/kariyer"] = "<p>Şu an açık pozisyonumuz yok.</p>"
    assert asyncio.run(career.check_site("https://firma.com/"))["career_status"] == "page"

    # Ana sayfada link yok ama /kariyer yolu var: yedek yollarla bulunmalı
    pages["https://firma.com/"] = "<p>Merhaba</p>"
    assert asyncio.run(career.check_site("https://firma.com/"))["career_url"] == "https://firma.com/kariyer"

    del pages["https://firma.com/kariyer"]
    assert asyncio.run(career.check_site("https://firma.com/"))["career_status"] == "none"
