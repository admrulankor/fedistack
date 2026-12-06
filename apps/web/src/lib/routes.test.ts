import { describe, expect, it } from "vitest";
import { articlePath, publicationPath } from "./routes";

describe("apps/web public route helpers", () => {
  it("builds public publication paths without /p prefix", () => {
    expect(publicationPath("morning-dispatch")).toBe("/morning-dispatch");
  });

  it("builds public article paths under /<publication-slug>/p/<article-slug>", () => {
    expect(articlePath("morning-dispatch", "first-issue")).toBe(
      "/morning-dispatch/p/first-issue"
    );
  });
});
