import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite yalnızca yerelde (DATABASE_URL yokken) kullanılır; paketlenmeden bırakılır.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;
