export type MembershipTierKind = "free" | "paid";
export type ReaderMembershipKind = "free" | "complimentary" | "paid";
export type ReaderMembershipStatus = "active" | "canceled" | "expired";
export type EntitlementScope = "premium_articles";
export type EntitlementSource =
  | "complimentary_grant"
  | "free_membership"
  | "verified_billing";

export interface EntitlementWindow {
  startsAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

export interface ActiveEntitlementSummary {
  hasPremiumEntitlement: boolean;
  isIndefinite: boolean;
  expiresAt: Date | null;
}

/**
 * Evaluates whether a single entitlement window is currently active at `now`.
 * Expired entitlements (`expiresAt <= now`), future-dated entitlements
 * (`startsAt > now`), and revoked entitlements (`revokedAt !== null`) are inactive.
 */
export function isEntitlementActiveAt(
  entitlement: EntitlementWindow,
  now: Date = new Date()
): boolean {
  if (entitlement.revokedAt !== null) {
    return false;
  }
  const nowMs = now.getTime();
  if (entitlement.startsAt.getTime() > nowMs) {
    return false;
  }
  if (
    entitlement.expiresAt !== null &&
    entitlement.expiresAt.getTime() <= nowMs
  ) {
    return false;
  }
  return true;
}

/**
 * Resolves the effective status of a reader membership at `now`, treating any
 * `active` membership whose `currentPeriodEndsAt` has elapsed as `expired`.
 */
export function computeEffectiveMembershipStatus(
  membership: {
    status: ReaderMembershipStatus;
    currentPeriodEndsAt: Date | null;
  },
  now: Date = new Date()
): ReaderMembershipStatus {
  if (
    membership.status === "active" &&
    membership.currentPeriodEndsAt !== null &&
    membership.currentPeriodEndsAt.getTime() <= now.getTime()
  ) {
    return "expired";
  }
  return membership.status;
}

/**
 * Summarizes a user's active entitlements for a publication at `now`.
 */
export function resolveActiveEntitlementSummary(
  entitlements: EntitlementWindow[],
  now: Date = new Date()
): ActiveEntitlementSummary {
  const active = entitlements.filter((item) => isEntitlementActiveAt(item, now));
  if (active.length === 0) {
    return {
      hasPremiumEntitlement: false,
      isIndefinite: false,
      expiresAt: null
    };
  }

  let maxExpiryMs = -Infinity;
  for (const item of active) {
    if (item.expiresAt === null) {
      return {
        hasPremiumEntitlement: true,
        isIndefinite: true,
        expiresAt: null
      };
    }
    const expiryMs = item.expiresAt.getTime();
    if (expiryMs > maxExpiryMs) {
      maxExpiryMs = expiryMs;
    }
  }

  return {
    hasPremiumEntitlement: true,
    isIndefinite: false,
    expiresAt: new Date(maxExpiryMs)
  };
}
