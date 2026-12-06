import crypto from "node:crypto";
import type { NextConfig } from "next";

const BUN_OR_PNPM_MODULE_PATTERN =
  /node_modules(?:\/|\\)\.?(?:(?:pnpm|bun)(?:\/|\\))?([^/\\]+)/;

const nextConfig: NextConfig = {
  transpilePackages: ["@fedistack/ui"],
  reactStrictMode: true,
  async redirects() {
    return [
      {
        source: "/p/:publicationSlug/:articleSlug",
        destination: "/:publicationSlug/p/:articleSlug",
        permanent: true
      },
      {
        source: "/p/:publicationSlug",
        destination: "/:publicationSlug",
        permanent: true
      }
    ];
  },
  webpack(config, { dev, isServer }) {
    if (
      dev &&
      isServer &&
      config.optimization?.splitChunks &&
      typeof config.optimization.splitChunks === "object"
    ) {
      const vendorGroup = config.optimization.splitChunks.cacheGroups?.vendor;
      if (vendorGroup && typeof vendorGroup === "object") {
        // Next.js 15's built-in regex only skips `.pnpm`, which lumps all Bun
        // `.bun/<pkg>` packages into one mutable `vendor-chunks/bun.js` file.
        vendorGroup.name = (module: {
          nameForCondition?: () => string | null;
        }) => {
          const moduleId = module.nameForCondition?.() ?? "";
          const match = moduleId.match(BUN_OR_PNPM_MODULE_PATTERN);
          if (match?.[1]) {
            const safeName = match[1].replace(/[^a-zA-Z0-9@+._-]/g, "_");
            return `vendor-chunks/${safeName}`;
          }
          const hash = crypto
            .createHash("sha1")
            .update(moduleId)
            .update(moduleId);
          return `vendor-chunks/${hash.digest("hex")}`;
        };
      }
    }
    return config;
  }
};

export default nextConfig;
