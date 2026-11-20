import { describe, expect, it } from "vitest";
import { domainOf, sameCompany } from "@/lib/matching";
import { pacificDay } from "@/lib/usage";

describe("eşleştirme", () => {
  it("alan adını sadeleştirir, ortak alan adlarını yok sayar", () => {
    expect(domainOf("http://www.Firma.com.tr/tr")).toBe("firma.com.tr");
    expect(domainOf("firma.com")).toBe("firma.com");
    expect(domainOf("https://instagram.com/firma")).toBeNull();
    expect(domainOf("https://firma.business.site")).toBeNull();
  });

  it("isim + yakın konumla aynı şirketi tanır", () => {
    expect(sameCompany({ name: "Kron", lat: 41.1074, lon: 29.0322 }, { name: "Kron Teknoloji A.Ş.", lat: 41.1075, lon: 29.0323 })).toBe(true);
    expect(sameCompany({ name: "Mikro Yazılım", lat: 41.11, lon: 29.02 }, { name: "Makro Yazılım", lat: 41.11, lon: 29.02 })).toBe(false);
    expect(sameCompany({ name: "Kron", lat: 41.1, lon: 29.0 }, { name: "Kron", lat: 40.9, lon: 29.2 })).toBe(false);
    expect(sameCompany({ name: "İnnova Bilişim", lat: 41.1, lon: 29.0 }, { name: "INNOVA", lat: 41.1, lon: 29.0 })).toBe(true);
  });

  it("günü Pasifik saatine göre hesaplar", () => {
    // İstanbul'da 20 Kasım sabah 08:00 = Pasifik'te hâlâ 19 Kasım
    expect(pacificDay(new Date("2026-11-20T05:00:00Z"))).toBe("2026-11-19");
  });
});
