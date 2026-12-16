import type { NextConfig } from "next";

// The phone version is plain files, served by the backend over HTTPS. See phone.sh.
const forPhone = process.env.PHONE_BUILD === "1";

const nextConfig: NextConfig = {
  // Neither of these works with a static export.
  cacheComponents: !forPhone,
  partialPrefetching: !forPhone,
  ...(forPhone && { output: "export", trailingSlash: true }),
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
