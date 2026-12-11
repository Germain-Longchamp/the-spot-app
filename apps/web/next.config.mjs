import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // The whole page of a photo is made with the print agent's code (SCRUM-79):
  // its sources, fonts and icon live in ../print-agent.
  experimental: {
    externalDir: true,
    // The background image of the prints (SCRUM-85), already brought to
    // 1200 x 1800 px by the admin's browser: well under this. Vercel takes 4.5 MB.
    serverActions: { bodySizeLimit: "4mb" },
    serverComponentsExternalPackages: ["sharp", "opentype.js"],
    outputFileTracingRoot: path.join(here, "..", ".."),
    outputFileTracingIncludes: { "/**": ["../print-agent/assets/**"] },
  },
  webpack(config) {
    // The agent's files ask for sharp and opentype.js: they come from here,
    // Vercel does not install the agent's packages.
    config.resolve.modules = [...(config.resolve.modules ?? ["node_modules"]), path.join(here, "node_modules")];
    return config;
  },
  // The app's files only: see tsconfig.build.json.
  typescript: { tsconfigPath: "tsconfig.build.json" },
  // The operator link is a secret: keep it out of Referer headers, search
  // engines and caches.
  async headers() {
    const secret = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Cache-Control", value: "no-store" },
    ];
    return [
      // The admin space shows guest and operator links: same treatment.
      { source: "/admin", headers: secret },
      { source: "/admin/:path*", headers: secret },
      {
        source: "/operateur/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
