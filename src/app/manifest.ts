import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "İş Haritası",
    short_name: "İş Haritası",
    description: "İstanbul'daki şirketleri tara, incelediklerini gizle, kariyer sayfalarını otomatik kontrol et.",
    start_url: "/",
    scope: "/",
    // Ayrı pencere yerine normal tarayıcı sekmesinde açılsın; siteler de aynı pencerede yeni sekmede açılır.
    display: "browser",
    background_color: "#f6f7f9",
    theme_color: "#0f766e",
    lang: "tr",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
