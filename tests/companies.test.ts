import { beforeEach, describe, expect, it } from "vitest";
import { getCompany, listCompanies, markVisited, updateCompany, upsertPlaces } from "@/lib/companies";
import { resetDbForTests } from "@/lib/db";
import type { Place } from "@/lib/places";

const place = (id: string, name: string, lat: number, lon: number, web?: string): Place => ({
  id,
  displayName: { text: name },
  location: { latitude: lat, longitude: lon },
  websiteUri: web,
  formattedAddress: "Maslak, İstanbul",
});

describe("şirket kayıtları (PGlite)", () => {
  beforeEach(() => {
    process.env.PGLITE_DIR = "memory://";
    delete process.env.DATABASE_URL;
    resetDbForTests();
  });

  it("başlangıç listesini 'incelendi' olarak yükler", async () => {
    const all = await listCompanies();
    expect(all.length).toBe(353);
    expect(all.every((c) => c.status === "reviewed")).toBe(true);
  });

  it("listedeki şirketi tanır, yenisini ekler", async () => {
    const r = await upsertPlaces([
      place("p-kron", "Kron Technologies", 41.107459, 29.032292, "https://krontech.com/"),
      place("p-yeni", "Tamamen Yeni Yazılım", 41.11, 29.02, "https://yeni.com.tr/"),
      place("p-sitesiz", "Sitesiz Bilişim", 41.111, 29.021),
    ]);
    expect(r.found).toBe(3);
    expect(r.newIds.length).toBe(2);
    const all = await listCompanies();
    expect(all.length).toBe(355);
    const kron = all.find((c) => c.place_id === "p-kron")!;
    expect(kron.status).toBe("reviewed"); // eski durum korunur
    expect(kron.website).toBe("https://krontech.com/");
    expect(all.find((c) => c.place_id === "p-sitesiz")!.career_status).toBe("nosite");
  });

  it("aynı aramayı tekrar yapınca yeni kayıt eklemez", async () => {
    const page = [place("p-x", "Xyzsoft", 41.1, 29.0, "https://xyzsoft.com")];
    expect((await upsertPlaces(page)).newIds.length).toBe(1);
    expect((await upsertPlaces(page)).newIds.length).toBe(0);
    // farklı Google kimliği ama aynı alan adı => aynı şirket
    expect((await upsertPlaces([place("p-x2", "XYZSoft Şube", 41.2, 29.1, "http://www.xyzsoft.com/tr")])).newIds.length).toBe(0);
  });

  it("kalıcı kapanmış yerleri atlar", async () => {
    const r = await upsertPlaces([{ ...place("p-kapali", "Kapalı Ltd", 41.1, 29.0), businessStatus: "CLOSED_PERMANENTLY" }]);
    expect(r.found).toBe(0);
  });

  it("siteye tıklanınca incelendi yapar, not ve durum güncellenir", async () => {
    const { newIds } = await upsertPlaces([place("p-z", "Zetasoft", 41.1, 29.0, "https://zetasoft.com")]);
    const id = newIds[0];
    expect((await markVisited(id))!.status).toBe("reviewed");
    await updateCompany(id, { status: "applied", note: "Mail attım" });
    const c = (await getCompany(id))!;
    expect(c.status).toBe("applied");
    expect(c.note).toBe("Mail attım");
    // başvurulmuş şirkete tekrar tıklamak durumu bozmaz
    expect((await markVisited(id))!.status).toBe("applied");
  });
});
