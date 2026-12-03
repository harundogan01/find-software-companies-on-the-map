import { beforeEach, describe, expect, it } from "vitest";
import { listCompanies, logScan, recentScan, upsertPlaces } from "@/lib/companies";
import { resetDbForTests } from "@/lib/db";
import { isSoftwareLike, toPlace } from "@/lib/here";
import { LimitReachedError, reserveRequest, usageStats } from "@/lib/usage";

const cat = (id: string, primary = false) => ({ id, name: id, primary });

describe("HERE sonuçları", () => {
  it("mağaza ve servisleri eler, yazılım/iş hizmetlerini tutar", () => {
    expect(isSoftwareLike({ title: "Figensoft", categories: [cat("600-6500-0075", true), cat("700-7200-0261")] })).toBe(true);
    expect(isSoftwareLike({ title: "Support Yazilim", categories: [cat("700-7400-0141", true)] })).toBe(true);
    expect(isSoftwareLike({ title: "Vatan Bilgisayar", categories: [cat("600-6500-0072", true), cat("600-6500-0075")] })).toBe(false);
    expect(isSoftwareLike({ title: "Akıllı Bilişim", categories: [cat("600-6500-0075", true), cat("700-7400-0285")] })).toBe(false);
    expect(isSoftwareLike({ title: "Legacy", categories: [cat("600-6500-0075", true)] })).toBe(false);
    expect(isSoftwareLike({ title: "Setxrm Bulut Çözümleri", categories: [cat("600-6500-0075", true)] })).toBe(true);
  });

  it("Google biçimine çevirir", () => {
    const p = toPlace({
      id: "here:pds:place:abc",
      title: "Figensoft",
      address: { label: "Figensoft, Maslak Mah., Sarıyer/İstanbul" },
      position: { lat: 41.11, lng: 29.02 },
      categories: [cat("700-7200-0261", true)],
      contacts: [{ www: [{ value: "http://www.figensoft.com" }], phone: [{ value: "+902120000000" }] }],
    });
    expect(p).toMatchObject({
      id: "here:pds:place:abc",
      displayName: { text: "Figensoft" },
      formattedAddress: "Maslak Mah., Sarıyer/İstanbul",
      location: { latitude: 41.11, longitude: 29.02 },
      websiteUri: "http://www.figensoft.com",
    });
  });
});

describe("kaynak birleştirme, önbellek ve sayaç (PGlite)", () => {
  beforeEach(() => {
    process.env.PGLITE_DIR = "memory://";
    delete process.env.DATABASE_URL;
    resetDbForTests();
  });

  it("HERE'den gelen şirket sonra Google'dan gelince tek kayıt kalır ve Google kimliğini alır", async () => {
    const here = toPlace({ id: "here:pds:place:x1", title: "Delfin Yazılım", position: { lat: 40.98, lng: 29.08 } });
    const r1 = await upsertPlaces([here]);
    expect(r1.newIds.length).toBe(1);
    const r2 = await upsertPlaces([
      { id: "g-delfin", displayName: { text: "Delfin Yazılım Ltd." }, location: { latitude: 40.9801, longitude: 29.0801 }, websiteUri: "https://delfin.com.tr" },
    ]);
    expect(r2.newIds.length).toBe(0);
    const rows = (await listCompanies()).filter((c) => c.name.startsWith("Delfin"));
    expect(rows.length).toBe(1);
    expect(rows[0].place_id).toBe("g-delfin");
    expect(rows[0].source).toBe("here");
    expect(rows[0].website).toBe("https://delfin.com.tr");
  });

  it("aynı sorguyla kapsanan alan son 30 günde tarandıysa bulur", async () => {
    await logScan("Yazılım firması", [41.1, 29.0, 41.12, 29.04], 20, 5);
    expect(await recentScan("yazılım firması", [41.105, 29.01, 41.115, 29.03])).not.toBeNull();
    expect(await recentScan("bilişim şirketi", [41.105, 29.01, 41.115, 29.03])).toBeNull();
    expect(await recentScan("yazılım firması", [41.05, 29.01, 41.115, 29.03])).toBeNull();
  });

  it("Google ve HERE sayaçları ayrı tutulur", async () => {
    process.env.HERE_API_KEY = "test";
    await reserveRequest("google");
    await reserveRequest("here");
    await reserveRequest("here");
    const u = await usageStats();
    expect(u.month).toBe(1);
    expect(u.here?.month).toBe(2);
    delete process.env.HERE_API_KEY;
  });

  it("günlük sınır dolunca istek engellenir", async () => {
    for (let i = 0; i < 60; i++) await reserveRequest("google");
    await expect(reserveRequest("google")).rejects.toBeInstanceOf(LimitReachedError);
    await expect(reserveRequest("here")).resolves.toBeUndefined();
  });
});

describe("HERE sorgusu", () => {
  it("genel kelimeleri atar", async () => {
    const { hereQuery } = await import("@/lib/here");
    expect(hereQuery("yazılım firması")).toBe("yazılım");
    expect(hereQuery("bilişim şirketi")).toBe("bilişim");
    expect(hereQuery("mobil uygulama geliştirme")).toBe("mobil uygulama");
    expect(hereQuery("e-ticaret yazılım")).toBe("e-ticaret yazılım");
    expect(hereQuery("şirket")).toBe("şirket");
  });
});

describe("TomTom sonuçları", () => {
  it("yazılım kategorisini tutar, genel şirketi yalnızca adı uygunsa tutar, mağazayı eler", async () => {
    const { isSoftwareLike } = await import("@/lib/tomtom");
    const poi = (name: string, id: number) => ({ poi: { name, categorySet: [{ id }] } });
    expect(isSoftwareLike(poi("Univera", 9352005))).toBe(true);
    expect(isSoftwareLike(poi("70Milyon Bilişim", 9352))).toBe(true);
    expect(isSoftwareLike(poi("Arte Gıda", 9352))).toBe(false);
    expect(isSoftwareLike(poi("Smarttek Bilişim", 9361013))).toBe(false);
    expect(isSoftwareLike(poi("Depar Akademi Bilişim", 7372))).toBe(false);
  });

  it("Google biçimine çevirir, şemasız adrese http ekler", async () => {
    const { toPlace } = await import("@/lib/tomtom");
    const p = toPlace({
      type: "POI",
      id: "abc",
      poi: { name: "Naature Bilişim", url: "www.naature.net", phone: "+90 216", categorySet: [{ id: 9352005 }] },
      address: { freeformAddress: "Kozyatağı, İstanbul" },
      position: { lat: 40.97, lon: 29.09 },
    });
    expect(p).toMatchObject({
      id: "tomtom:abc",
      websiteUri: "http://www.naature.net",
      primaryTypeDisplayName: { text: "Yazılım şirketi" },
      location: { latitude: 40.97, longitude: 29.09 },
    });
  });
});

describe("TomTom birleştirme (PGlite)", () => {
  beforeEach(() => {
    process.env.PGLITE_DIR = "memory://";
    delete process.env.DATABASE_URL;
    resetDbForTests();
  });

  it("TomTom kaydı sonra Google'dan gelince Google kimliğini alır; HERE ikinci kayıt açmaz", async () => {
    const { toPlace: tt } = await import("@/lib/tomtom");
    await upsertPlaces([tt({ type: "POI", id: "t1", poi: { name: "Coden Bilişim", categorySet: [{ id: 9352005 }] }, position: { lat: 40.98, lon: 29.08 } })]);
    const h = await upsertPlaces([toPlace({ id: "here:x", title: "Coden Bilişim", position: { lat: 40.9802, lng: 29.0801 } })]);
    expect(h.newIds.length).toBe(0);
    await upsertPlaces([{ id: "g-coden", displayName: { text: "Coden Bilişim" }, location: { latitude: 40.9801, longitude: 29.08 } }]);
    const rows = (await listCompanies()).filter((c) => c.name === "Coden Bilişim");
    expect(rows.length).toBe(1);
    expect(rows[0].place_id).toBe("g-coden");
    expect(rows[0].source).toBe("tomtom");
  });
});

describe("elle site ekleme (PGlite)", () => {
  beforeEach(() => {
    process.env.PGLITE_DIR = "memory://";
    delete process.env.DATABASE_URL;
    resetDbForTests();
  });

  it("adresi düzeltir, geçersizi reddeder", async () => {
    const { normalizeWebsite } = await import("@/lib/companies");
    expect(normalizeWebsite("paycore.com")).toBe("https://paycore.com/");
    expect(normalizeWebsite(" http://www.mobven.com/tr ")).toBe("http://www.mobven.com/tr");
    expect(normalizeWebsite("javascript:alert(1)")).toBeNull();
    expect(normalizeWebsite("paycore")).toBeNull();
    expect(normalizeWebsite("a b.com")).toBeNull();
  });

  it("site eklenince kariyer durumu sıfırlanır ve alan adı yazılır", async () => {
    const { updateCompany } = await import("@/lib/companies");
    const { newIds } = await upsertPlaces([{ id: "tomtom:p", displayName: { text: "Paycore" }, location: { latitude: 41.11, longitude: 29.02 } }]);
    const before = (await listCompanies()).find((c) => c.id === newIds[0])!;
    expect(before.career_status).toBe("nosite");
    const row = await updateCompany(newIds[0], { website: "https://paycore.com/" });
    expect(row).toMatchObject({ website: "https://paycore.com/", domain: "paycore.com", career_status: "unknown", career_info: null });
    const noteOnly = await updateCompany(newIds[0], { note: "bak" });
    expect(noteOnly).toMatchObject({ website: "https://paycore.com/", career_status: "unknown", note: "bak" });
  });
});
