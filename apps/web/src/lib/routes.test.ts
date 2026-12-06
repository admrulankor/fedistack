import { describe, expect, it } from "vitest";
import { articlePath, organizationPath, publicationPath } from "./routes";

describe("apps/web public route helpers", () => {
  it("builds public organization paths", () => {
    expect(organizationPath("acme")).toBe("/acme");
  });

  it("builds public publication paths scoped under organization slug", () => {
    expect(publicationPath("acme", "morning-dispatch")).toBe(
      "/acme/morning-dispatch"
    );
  });

  it("builds public article paths under /<organization-slug>/<publication-slug>/p/<article-slug>", () => {
    expect(articlePath("acme", "morning-dispatch", "first-issue")).toBe(
      "/acme/morning-dispatch/p/first-issue"
    );
  });
});
