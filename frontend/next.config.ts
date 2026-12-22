import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Cache Components (PPR) hangs requests on the Cloudflare Workers runtime,
  // so the deployed build renders routes dynamically instead. See
  // https://github.com/opennextjs/opennextjs-cloudflare/pull/1318
  // Next 16 blocks dev assets from a different host than the one the server
  // was started on. Allow both loopback spellings so `localhost` and
  // `127.0.0.1` both hydrate during development.
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

import('@opennextjs/cloudflare').then(m => m.initOpenNextCloudflareForDev());
