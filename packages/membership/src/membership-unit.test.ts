import { describe, expect, it } from "vitest";
import {
  computeEffectiveMembershipStatus,
  createMembershipTierInputSchema,
  grantComplimentaryMembershipInputSchema,
  grantEntitlementInputSchema,
  isEntitlementActiveAt,
  resolveActiveEntitlementSummary,
  tierSlugSchema,
  updateMembershipTierInputSchema
} from "./index.js";

describe("packages/membership unit suite", () => {
  describe("tier slug and input validation", () => {
    it("accepts valid lowercase hyphenated tier slugs and normalizes case/whitespace", () => {
      expect(tierSlugSchema.parse("supporter")).toBe("supporter");
      expect(tierSlugSchema.parse("  Founding-Member-2026 ")).toBe(
        "founding-member-2026"
      );
    });

    it("rejects malformed tier slugs", () => {
      expect(() => tierSlugSchema.parse("a")).toThrow();
      expect(() => tierSlugSchema.parse("bad--slug")).toThrow();
      expect(() => tierSlugSchema.parse("-leading")).toThrow();
      expect(() => tierSlugSchema.parse("bad_slug!")).toThrow();
    });

    it("validates tier creation/update and complimentary/entitlement schemas", () => {
      const created = createMembershipTierInputSchema.parse({
        name: "Patron",
        slug: "patron",
        kind: "paid",
        grantsPremiumAccess: true
      });
      expect(created.isActive).toBe(true);
      expect(created.sortOrder).toBe(0);

      expect(() => updateMembershipTierInputSchema.parse({})).toThrow();

      const comp = grantComplimentaryMembershipInputSchema.parse({
        email: "  Reader@Example.ORG ",
        expiresAt: "2026-12-31T23:59:59Z",
        notes: "Press pass"
      });
      expect(comp.email).toBe("reader@example.org");

      const ent = grantEntitlementInputSchema.parse({
        email: "member@example.org",
        startsAt: "2026-11-24T00:00:00+07:00",
        expiresAt: null,
        reason: "Contributor access"
      });
      expect(ent.email).toBe("member@example.org");
    });
  });

  describe("entitlement window evaluation", () => {
    const now = new Date("2026-11-24T12:00:00Z");

    it("evaluates active, future-dated, expired, and revoked windows accurately", () => {
      // Active indefinite
      expect(
        isEntitlementActiveAt(
          {
            startsAt: new Date("2026-11-24T11:00:00Z"),
            expiresAt: null,
            revokedAt: null
          },
          now
        )
      ).toBe(true);

      // Active with future expiry
      expect(
        isEntitlementActiveAt(
          {
            startsAt: new Date("2026-11-24T11:00:00Z"),
            expiresAt: new Date("2026-11-24T12:00:01Z"),
            revokedAt: null
          },
          now
        )
      ).toBe(true);

      // Expired exact boundary (expiresAt <= now)
      expect(
        isEntitlementActiveAt(
          {
            startsAt: new Date("2026-11-24T11:00:00Z"),
            expiresAt: now,
            revokedAt: null
          },
          now
        )
      ).toBe(false);

      // Expired in past
      expect(
        isEntitlementActiveAt(
          {
            startsAt: new Date("2026-11-24T10:00:00Z"),
            expiresAt: new Date("2026-11-24T11:30:00Z"),
            revokedAt: null
          },
          now
        )
      ).toBe(false);

      // Not yet started (startsAt > now)
      expect(
        isEntitlementActiveAt(
          {
            startsAt: new Date("2026-11-24T12:05:00Z"),
            expiresAt: null,
            revokedAt: null
          },
          now
        )
      ).toBe(false);

      // Revoked
      expect(
        isEntitlementActiveAt(
          {
            startsAt: new Date("2026-11-24T11:00:00Z"),
            expiresAt: null,
            revokedAt: new Date("2026-11-24T11:30:00Z")
          },
          now
        )
      ).toBe(false);
    });
  });

  describe("effective membership status & active entitlement summary", () => {
    const now = new Date("2026-11-24T12:00:00Z");

    it("computes effective membership status including time-bounded expiration", () => {
      expect(
        computeEffectiveMembershipStatus(
          { status: "active", currentPeriodEndsAt: null },
          now
        )
      ).toBe("active");

      expect(
        computeEffectiveMembershipStatus(
          {
            status: "active",
            currentPeriodEndsAt: new Date("2026-11-25T00:00:00Z")
          },
          now
        )
      ).toBe("active");

      expect(
        computeEffectiveMembershipStatus(
          { status: "active", currentPeriodEndsAt: now },
          now
        )
      ).toBe("expired");

      expect(
        computeEffectiveMembershipStatus(
          {
            status: "canceled",
            currentPeriodEndsAt: new Date("2026-11-23T00:00:00Z")
          },
          now
        )
      ).toBe("canceled");
    });

    it("resolves active entitlement summaries across overlapping windows", () => {
      // Empty / expired only
      expect(
        resolveActiveEntitlementSummary(
          [
            {
              startsAt: new Date("2026-11-01T00:00:00Z"),
              expiresAt: new Date("2026-11-20T00:00:00Z"),
              revokedAt: null
            }
          ],
          now
        )
      ).toEqual({
        hasPremiumEntitlement: false,
        isIndefinite: false,
        expiresAt: null
      });

      // Multiple time-bounded entitlements -> furthest expiry wins
      const furthest = new Date("2026-12-15T00:00:00Z");
      expect(
        resolveActiveEntitlementSummary(
          [
            {
              startsAt: new Date("2026-11-01T00:00:00Z"),
              expiresAt: new Date("2026-12-01T00:00:00Z"),
              revokedAt: null
            },
            {
              startsAt: new Date("2026-11-10T00:00:00Z"),
              expiresAt: furthest,
              revokedAt: null
            }
          ],
          now
        )
      ).toEqual({
        hasPremiumEntitlement: true,
        isIndefinite: false,
        expiresAt: furthest
      });

      // Indefinite entitlement overrides finite ones
      expect(
        resolveActiveEntitlementSummary(
          [
            {
              startsAt: new Date("2026-11-01T00:00:00Z"),
              expiresAt: furthest,
              revokedAt: null
            },
            {
              startsAt: new Date("2026-11-10T00:00:00Z"),
              expiresAt: null,
              revokedAt: null
            }
          ],
          now
        )
      ).toEqual({
        hasPremiumEntitlement: true,
        isIndefinite: true,
        expiresAt: null
      });
    });
  });
});
