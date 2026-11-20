import { describe, expect, it } from "vitest";
import { analyzeCareerPage, checkSite, findCareerLinks, type Fetcher } from "@/lib/career";

describe("findCareerLinks", () => {
  it("link metninden kariyer sayfasını bulur", () => {
    const html = '<a href="/hakkimizda">Hakkımızda</a><a href="/tr/kariyer">Kariyer</a>';
    expect(findCareerLinks("https://firma.com.tr/", html)[0]).toEqual([2, "https://firma.com.tr/tr/kariyer"]);
  });

  it("ilan sistemi linkine en yüksek puanı verir", () => {
    const html = '<a href="/careers">Careers</a><a href="https://apply.workable.com/firma/">Açık pozisyonlar</a>';
    expect(findCareerLinks("https://firma.com/", html)[0]).toEqual([3, "https://apply.workable.com/firma/"]);
  });

  it("mailto ve boş linkleri atlar", () => {
    expect(findCareerLinks("https://firma.com/", '<a href="mailto:ik@firma.com">Kariyer</a><a href="#">Jobs</a>')).toEqual([]);
  });
});

describe("analyzeCareerPage", () => {
  it("açık pozisyon olmadığını anlar", () => {
    const html = "<p>Şu anda açık pozisyonumuz bulunmamaktadır. CV'nizi gönderebilirsiniz.</p>";
    expect(analyzeCareerPage("https://firma.com/kariyer", html).status).toBe("page");
  });

  it("ilan linklerini sayar", () => {
    const html = '<a href="/kariyer/ilan/backend-developer">Backend</a><a href="/kariyer/ilan/qa">QA</a>';
    const r = analyzeCareerPage("https://firma.com/kariyer", html);
    expect(r.status).toBe("jobs");
    expect(r.info.startsWith("2 ")).toBe(true);
  });
});

describe("checkSite", () => {
  const make = (pages: Record<string, string>): Fetcher => async (url) => (url in pages ? { url, html: pages[url] } : null);

  it("sitesi olmayanı işaretler", async () => {
    expect((await checkSite(null)).career_status).toBe("nosite");
  });

  it("açılmayan siteyi işaretler", async () => {
    expect((await checkSite("https://yok.com/", make({}))).career_status).toBe("error");
  });

  it("ana sayfadan kariyer sayfasına gidip ilanları bulur", async () => {
    const r = await checkSite(
      "https://firma.com/",
      make({
        "https://firma.com/": '<a href="/kariyer">Kariyer</a>',
        "https://firma.com/kariyer": '<a href="https://firma.com/kariyer/ilan/frontend">Frontend Developer</a>',
      }),
    );
    expect(r).toMatchObject({ career_status: "jobs", career_url: "https://firma.com/kariyer" });
  });

  it("ana sayfada link yoksa yaygın adresleri dener", async () => {
    const r = await checkSite(
      "https://firma.com/",
      make({ "https://firma.com/": "<p>Merhaba</p>", "https://firma.com/careers": "<h1>Careers</h1><p>No open positions</p>" }),
    );
    expect(r).toMatchObject({ career_status: "page", career_url: "https://firma.com/careers" });
  });

  it("hiçbir şey bulamazsa none döner", async () => {
    expect((await checkSite("https://firma.com/", make({ "https://firma.com/": "<p>Merhaba</p>" }))).career_status).toBe("none");
  });

  it("kariyer sayfası ilan sistemine yönlendiriyorsa onu da kontrol eder", async () => {
    const r = await checkSite(
      "https://firma.com/",
      make({
        "https://firma.com/": '<a href="/kariyer">Kariyer</a>',
        "https://firma.com/kariyer": '<a href="https://jobs.lever.co/firma">Pozisyonlar</a>',
        "https://jobs.lever.co/firma": '<a href="https://jobs.lever.co/firma/1234abcd-5678">Backend</a>',
      }),
    );
    expect(r).toMatchObject({ career_status: "jobs", career_url: "https://jobs.lever.co/firma" });
  });
});
