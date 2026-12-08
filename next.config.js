const path = require("path");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pin the Turbopack root explicitly so it does not pick up a parent lockfile.
  // DB init at boot runs via instrumentation.ts (default in Next 16, no flag needed).
  turbopack: {
    root: path.join(__dirname),
  },
  // Never cache HTML on devices — otherwise installed iOS PWAs keep running
  // old versions even after a deploy.
  async headers() {
    return [
      {
        source: "/",
        headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }],
      },
      {
        source: "/manifest.json",
        headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }],
      },
    ];
  },
};

module.exports = nextConfig;

