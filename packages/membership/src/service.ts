import {
  type AuthenticatedActor,
  authorizePublicationRole,
  createStructuredLogger,
  emailInputSchema,
  type StructuredLogger
} from "@fedistack/auth";
import {
  auditLogs,
  contentEntitlements,
  type Database,
  type MembershipTierRecord,
  membershipTiers,
  organizations,
  publications,
  readerMemberships,
  users
} from "@fedistack/database";
import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import {
  type ActiveEntitlementSummary,
  computeEffectiveMembershipStatus,
  isEntitlementActiveAt,
  type MembershipTierKind,
  type ReaderMembershipKind,
  type ReaderMembershipStatus,
  resolveActiveEntitlementSummary
} from "./entitlements.js";
import { MembershipError } from "./errors.js";

export interface MembershipServiceConfig {
  db: Database;
  logger?: StructuredLogger;
}

const uuidSchema = z.string().uuid("Invalid identifier format.");

export const TIER_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const tierSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Tier slug must be at least 2 characters long.")
  .max(60, "Tier slug must be at most 60 characters long.")
  .regex(
    TIER_SLUG_PATTERN,
    "Tier slug may contain only lowercase letters, numbers, and single internal hyphens."
  );

const isoDatetimeSchema = z
  .string()
  .datetime({ offset: true, message: "Must be a valid ISO-8601 datetime." });

export const createMembershipTierInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tier name must be at least 2 characters.")
    .max(100, "Tier name must be at most 100 characters."),
  slug: tierSlugSchema,
  description: z
    .string()
    .trim()
    .max(500, "Description must be at most 500 characters.")
    .nullable()
    .optional(),
  kind: z.enum(["free", "paid"]).default("free"),
  grantsPremiumAccess: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0)
});

export const updateMembershipTierInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Tier name must be at least 2 characters.")
      .max(100, "Tier name must be at most 100 characters.")
      .optional(),
    slug: tierSlugSchema.optional(),
    description: z
      .string()
      .trim()
      .max(500, "Description must be at most 500 characters.")
      .nullable()
      .optional(),
    kind: z.enum(["free", "paid"]).optional(),
    grantsPremiumAccess: z.boolean().optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional()
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.slug !== undefined ||
      data.description !== undefined ||
      data.kind !== undefined ||
      data.grantsPremiumAccess !== undefined ||
      data.isActive !== undefined ||
      data.sortOrder !== undefined,
    {
      message: "At least one field must be provided to update the tier."
    }
  );

export const grantComplimentaryMembershipInputSchema = z.object({
  email: emailInputSchema,
  tierId: uuidSchema.nullable().optional(),
  expiresAt: isoDatetimeSchema.nullable().optional(),
  notes: z
    .string()
    .trim()
    .max(500, "Notes must be at most 500 characters.")
    .nullable()
    .optional()
});

export const grantEntitlementInputSchema = z.object({
  email: emailInputSchema,
  startsAt: isoDatetimeSchema.nullable().optional(),
  expiresAt: isoDatetimeSchema.nullable().optional(),
  reason: z
    .string()
    .trim()
    .max(300, "Reason must be at most 300 characters.")
    .nullable()
    .optional()
});

export interface MembershipTierView {
  id: string;
  publicationId: string;
  slug: string;
  name: string;
  description: string | null;
  kind: MembershipTierKind;
  grantsPremiumAccess: boolean;
  isActive: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicationMemberRosterItem {
  id: string;
  publicationId: string;
  userId: string;
  email: string;
  displayName: string | null;
  tierId: string | null;
  tierName: string | null;
  tierSlug: string | null;
  kind: ReaderMembershipKind;
  status: ReaderMembershipStatus;
  effectiveStatus: ReaderMembershipStatus;
  startedAt: Date;
  currentPeriodEndsAt: Date | null;
  canceledAt: Date | null;
  notes: string | null;
  hasPremiumEntitlement: boolean;
  entitlementExpiresAt: Date | null;
  createdAt: Date;
}

export interface ContentEntitlementView {
  id: string;
  publicationId: string;
  userId: string;
  email: string;
  membershipId: string | null;
  scope: "premium_articles";
  source: "complimentary_grant" | "free_membership" | "verified_billing";
  startsAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  reason: string | null;
  createdAt: Date;
}

export interface ReaderMembershipStatusView {
  publicationId: string;
  membership: {
    id: string;
    tierId: string | null;
    tierName: string | null;
    kind: ReaderMembershipKind;
    status: ReaderMembershipStatus;
    effectiveStatus: ReaderMembershipStatus;
    startedAt: Date;
    currentPeriodEndsAt: Date | null;
    canceledAt: Date | null;
  } | null;
  hasPremiumEntitlement: boolean;
  activeEntitlementExpiresAt: Date | null;
}

export interface ReaderMembershipListItem {
  id: string;
  publicationId: string;
  organizationSlug: string;
  organizationName: string;
  publicationSlug: string;
  publicationName: string;
  tierId: string | null;
  tierName: string | null;
  kind: ReaderMembershipKind;
  status: ReaderMembershipStatus;
  effectiveStatus: ReaderMembershipStatus;
  startedAt: Date;
  currentPeriodEndsAt: Date | null;
  canceledAt: Date | null;
  hasPremiumEntitlement: boolean;
  activeEntitlementExpiresAt: Date | null;
}

function parseInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new MembershipError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Invalid request input.",
      400
    );
  }
  return parsed.data;
}

function parseUuid(value: string, label = "identifier"): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new MembershipError("VALIDATION_ERROR", `Invalid ${label}.`, 400);
  }
  return parsed.data;
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "23505"
  );
}

function normalizeOptionalText(
  value: string | null | undefined
): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function formatTier(row: MembershipTierRecord): MembershipTierView {
  return {
    id: row.id,
    publicationId: row.publicationId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    kind: row.kind,
    grantsPremiumAccess: row.grantsPremiumAccess,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export class MembershipService {
  private readonly db: Database;
  private readonly logger: StructuredLogger;

  constructor(config: MembershipServiceConfig) {
    this.db = config.db;
    this.logger = config.logger ?? createStructuredLogger();
  }

  /**
   * Implements `PublishingService`'s `EntitlementChecker` contract so
   * `publishing` enforces paywall access purely from active entitlements.
   */
  public async hasPublicationEntitlement(params: {
    userId: string;
    publicationId: string;
    now?: Date;
  }): Promise<boolean> {
    const now = params.now ?? new Date();
    const rows = await this.db
      .select({
        startsAt: contentEntitlements.startsAt,
        expiresAt: contentEntitlements.expiresAt,
        revokedAt: contentEntitlements.revokedAt
      })
      .from(contentEntitlements)
      .where(
        and(
          eq(contentEntitlements.publicationId, params.publicationId),
          eq(contentEntitlements.userId, params.userId),
          eq(contentEntitlements.scope, "premium_articles"),
          isNull(contentEntitlements.revokedAt)
        )
      );

    return rows.some((row) => isEntitlementActiveAt(row, now));
  }

  public async getEntitlementSummaryForUser(
    publicationId: string,
    userId: string,
    now: Date = new Date()
  ): Promise<ActiveEntitlementSummary> {
    const rows = await this.db
      .select({
        startsAt: contentEntitlements.startsAt,
        expiresAt: contentEntitlements.expiresAt,
        revokedAt: contentEntitlements.revokedAt
      })
      .from(contentEntitlements)
      .where(
        and(
          eq(contentEntitlements.publicationId, publicationId),
          eq(contentEntitlements.userId, userId),
          eq(contentEntitlements.scope, "premium_articles"),
          isNull(contentEntitlements.revokedAt)
        )
      );

    return resolveActiveEntitlementSummary(rows, now);
  }

  public async listPublicationTiers(
    actor: AuthenticatedActor,
    publicationId: string
  ): Promise<MembershipTierView[]> {
    const pubId = parseUuid(publicationId, "publication ID");
    await authorizePublicationRole(this.db, actor, pubId, "author");

    const rows = await this.db
      .select()
      .from(membershipTiers)
      .where(eq(membershipTiers.publicationId, pubId))
      .orderBy(asc(membershipTiers.sortOrder), asc(membershipTiers.createdAt));

    return rows.map(formatTier);
  }

  public async createMembershipTier(
    actor: AuthenticatedActor,
    publicationId: string,
    rawInput: {
      name: string;
      slug: string;
      description?: string | null;
      kind?: MembershipTierKind;
      grantsPremiumAccess?: boolean;
      isActive?: boolean;
      sortOrder?: number;
      ipAddress?: string;
    }
  ): Promise<MembershipTierView> {
    const pubId = parseUuid(publicationId, "publication ID");
    await authorizePublicationRole(this.db, actor, pubId, "admin");
    const input = parseInput(createMembershipTierInputSchema, rawInput);

    const [conflict] = await this.db
      .select({ id: membershipTiers.id })
      .from(membershipTiers)
      .where(
        and(
          eq(membershipTiers.publicationId, pubId),
          eq(membershipTiers.slug, input.slug)
        )
      )
      .limit(1);

    if (conflict) {
      throw new MembershipError(
        "CONFLICT",
        "A membership tier with this slug already exists in this publication.",
        409
      );
    }

    const description = normalizeOptionalText(input.description) ?? null;

    try {
      const created = await this.db.transaction(async (tx) => {
        const [tier] = await tx
          .insert(membershipTiers)
          .values({
            publicationId: pubId,
            name: input.name,
            slug: input.slug,
            description,
            kind: input.kind,
            grantsPremiumAccess: input.grantsPremiumAccess,
            isActive: input.isActive,
            sortOrder: input.sortOrder
          })
          .returning();

        if (!tier) {
          throw new Error("Failed to create membership tier.");
        }

        await tx.insert(auditLogs).values({
          actorUserId: actor.id,
          scopeType: "publication",
          scopeId: pubId,
          action: "membership.tier.created",
          metadata: {
            tierId: tier.id,
            slug: tier.slug,
            kind: tier.kind,
            grantsPremiumAccess: tier.grantsPremiumAccess
          },
          ipAddress: rawInput.ipAddress ?? null
        });

        return tier;
      });

      this.logger.info("membership.tier.created", {
        publicationId: pubId,
        tierId: created.id,
        actorUserId: actor.id
      });

      return formatTier(created);
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new MembershipError(
          "CONFLICT",
          "A membership tier with this slug already exists in this publication.",
          409
        );
      }
      throw err;
    }
  }

  public async updateMembershipTier(
    actor: AuthenticatedActor,
    publicationId: string,
    tierId: string,
    rawInput: {
      name?: string;
      slug?: string;
      description?: string | null;
      kind?: MembershipTierKind;
      grantsPremiumAccess?: boolean;
      isActive?: boolean;
      sortOrder?: number;
      ipAddress?: string;
    }
  ): Promise<MembershipTierView> {
    const pubId = parseUuid(publicationId, "publication ID");
    const tId = parseUuid(tierId, "tier ID");
    await authorizePublicationRole(this.db, actor, pubId, "admin");
    const input = parseInput(updateMembershipTierInputSchema, rawInput);

    const [existing] = await this.db
      .select()
      .from(membershipTiers)
      .where(
        and(
          eq(membershipTiers.id, tId),
          eq(membershipTiers.publicationId, pubId)
        )
      )
      .limit(1);

    if (!existing) {
      throw new MembershipError(
        "NOT_FOUND",
        "Membership tier not found.",
        404
      );
    }

    if (input.slug !== undefined && input.slug !== existing.slug) {
      const [conflict] = await this.db
        .select({ id: membershipTiers.id })
        .from(membershipTiers)
        .where(
          and(
            eq(membershipTiers.publicationId, pubId),
            eq(membershipTiers.slug, input.slug),
            ne(membershipTiers.id, tId)
          )
        )
        .limit(1);

      if (conflict) {
        throw new MembershipError(
          "CONFLICT",
          "A membership tier with this slug already exists in this publication.",
          409
        );
      }
    }

    const description = normalizeOptionalText(input.description);
    const now = new Date();

    try {
      const updated = await this.db.transaction(async (tx) => {
        const [tier] = await tx
          .update(membershipTiers)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(description !== undefined ? { description } : {}),
            ...(input.kind !== undefined ? { kind: input.kind } : {}),
            ...(input.grantsPremiumAccess !== undefined
              ? { grantsPremiumAccess: input.grantsPremiumAccess }
              : {}),
            ...(input.isActive !== undefined
              ? { isActive: input.isActive }
              : {}),
            ...(input.sortOrder !== undefined
              ? { sortOrder: input.sortOrder }
              : {}),
            updatedAt: now
          })
          .where(
            and(
              eq(membershipTiers.id, tId),
              eq(membershipTiers.publicationId, pubId)
            )
          )
          .returning();

        if (!tier) {
          throw new MembershipError(
            "NOT_FOUND",
            "Membership tier not found.",
            404
          );
        }

        await tx.insert(auditLogs).values({
          actorUserId: actor.id,
          scopeType: "publication",
          scopeId: pubId,
          action: "membership.tier.updated",
          metadata: {
            tierId: tier.id,
            slug: tier.slug
          },
          ipAddress: rawInput.ipAddress ?? null
        });

        return tier;
      });

      this.logger.info("membership.tier.updated", {
        publicationId: pubId,
        tierId: updated.id,
        actorUserId: actor.id
      });

      return formatTier(updated);
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new MembershipError(
          "CONFLICT",
          "A membership tier with this slug already exists in this publication.",
          409
        );
      }
      throw err;
    }
  }

  public async deleteMembershipTier(
    actor: AuthenticatedActor,
    publicationId: string,
    tierId: string,
    ipAddress?: string
  ): Promise<void> {
    const pubId = parseUuid(publicationId, "publication ID");
    const tId = parseUuid(tierId, "tier ID");
    await authorizePublicationRole(this.db, actor, pubId, "admin");

    await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(membershipTiers)
        .where(
          and(
            eq(membershipTiers.id, tId),
            eq(membershipTiers.publicationId, pubId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new MembershipError(
          "NOT_FOUND",
          "Membership tier not found.",
          404
        );
      }

      await tx
        .delete(membershipTiers)
        .where(
          and(
            eq(membershipTiers.id, tId),
            eq(membershipTiers.publicationId, pubId)
          )
        );

      await tx.insert(auditLogs).values({
        actorUserId: actor.id,
        scopeType: "publication",
        scopeId: pubId,
        action: "membership.tier.deleted",
        metadata: {
          tierId: existing.id,
          slug: existing.slug
        },
        ipAddress: ipAddress ?? null
      });
    });

    this.logger.info("membership.tier.deleted", {
      publicationId: pubId,
      tierId: tId,
      actorUserId: actor.id
    });
  }

  private async resolvePublicPublicationBySlugs(
    organizationSlug: string,
    publicationSlug: string
  ): Promise<{ id: string; slug: string; organizationSlug: string }> {
    const normalizedOrgSlug = organizationSlug.trim().toLowerCase();
    const normalizedPubSlug = publicationSlug.trim().toLowerCase();
    if (
      !normalizedOrgSlug ||
      normalizedOrgSlug.length > 120 ||
      !normalizedPubSlug ||
      normalizedPubSlug.length > 120
    ) {
      throw new MembershipError("NOT_FOUND", "Publication not found.", 404);
    }

    const [match] = await this.db
      .select({
        id: publications.id,
        slug: publications.slug,
        organizationSlug: organizations.slug
      })
      .from(publications)
      .innerJoin(
        organizations,
        eq(publications.organizationId, organizations.id)
      )
      .where(
        and(
          eq(organizations.slug, normalizedOrgSlug),
          eq(publications.slug, normalizedPubSlug)
        )
      )
      .limit(1);

    if (!match) {
      throw new MembershipError("NOT_FOUND", "Publication not found.", 404);
    }

    return match;
  }

  public async listPublicPublicationTiers(
    organizationSlug: string,
    publicationSlug: string
  ): Promise<MembershipTierView[]> {
    const pub = await this.resolvePublicPublicationBySlugs(
      organizationSlug,
      publicationSlug
    );

    const rows = await this.db
      .select()
      .from(membershipTiers)
      .where(
        and(
          eq(membershipTiers.publicationId, pub.id),
          eq(membershipTiers.isActive, true)
        )
      )
      .orderBy(asc(membershipTiers.sortOrder), asc(membershipTiers.createdAt));

    return rows.map(formatTier);
  }

  public async listPublicationMemberships(
    actor: AuthenticatedActor,
    publicationId: string,
    filters?: {
      status?: ReaderMembershipStatus;
      kind?: ReaderMembershipKind;
    }
  ): Promise<PublicationMemberRosterItem[]> {
    const pubId = parseUuid(publicationId, "publication ID");
    await authorizePublicationRole(this.db, actor, pubId, "editor");

    const now = new Date();
    const rows = await this.db
      .select({
        membership: readerMemberships,
        email: users.email,
        displayName: users.displayName,
        tierName: membershipTiers.name,
        tierSlug: membershipTiers.slug
      })
      .from(readerMemberships)
      .innerJoin(users, eq(readerMemberships.userId, users.id))
      .leftJoin(
        membershipTiers,
        eq(readerMemberships.tierId, membershipTiers.id)
      )
      .where(eq(readerMemberships.publicationId, pubId))
      .orderBy(desc(readerMemberships.createdAt));

    const entitlementRows = await this.db
      .select({
        userId: contentEntitlements.userId,
        startsAt: contentEntitlements.startsAt,
        expiresAt: contentEntitlements.expiresAt,
        revokedAt: contentEntitlements.revokedAt
      })
      .from(contentEntitlements)
      .where(
        and(
          eq(contentEntitlements.publicationId, pubId),
          eq(contentEntitlements.scope, "premium_articles"),
          isNull(contentEntitlements.revokedAt)
        )
      );

    const entitlementsByUser = new Map<
      string,
      Array<{ startsAt: Date; expiresAt: Date | null; revokedAt: Date | null }>
    >();
    for (const ent of entitlementRows) {
      const list = entitlementsByUser.get(ent.userId) ?? [];
      list.push({
        startsAt: ent.startsAt,
        expiresAt: ent.expiresAt,
        revokedAt: ent.revokedAt
      });
      entitlementsByUser.set(ent.userId, list);
    }

    const items: PublicationMemberRosterItem[] = [];
    for (const row of rows) {
      const effectiveStatus = computeEffectiveMembershipStatus(
        {
          status: row.membership.status,
          currentPeriodEndsAt: row.membership.currentPeriodEndsAt
        },
        now
      );

      if (filters?.status !== undefined && effectiveStatus !== filters.status) {
        continue;
      }
      if (filters?.kind !== undefined && row.membership.kind !== filters.kind) {
        continue;
      }

      const entSummary = resolveActiveEntitlementSummary(
        entitlementsByUser.get(row.membership.userId) ?? [],
        now
      );

      items.push({
        id: row.membership.id,
        publicationId: row.membership.publicationId,
        userId: row.membership.userId,
        email: row.email,
        displayName: row.displayName,
        tierId: row.membership.tierId,
        tierName: row.tierName,
        tierSlug: row.tierSlug,
        kind: row.membership.kind,
        status: row.membership.status,
        effectiveStatus,
        startedAt: row.membership.startedAt,
        currentPeriodEndsAt: row.membership.currentPeriodEndsAt,
        canceledAt: row.membership.canceledAt,
        notes: row.membership.notes,
        hasPremiumEntitlement: entSummary.hasPremiumEntitlement,
        entitlementExpiresAt: entSummary.expiresAt,
        createdAt: row.membership.createdAt
      });
    }

    return items;
  }

  public async grantComplimentaryMembership(
    actor: AuthenticatedActor,
    publicationId: string,
    rawInput: {
      email: string;
      tierId?: string | null;
      expiresAt?: string | null;
      notes?: string | null;
      ipAddress?: string;
    }
  ): Promise<PublicationMemberRosterItem> {
    const pubId = parseUuid(publicationId, "publication ID");
    await authorizePublicationRole(this.db, actor, pubId, "admin");
    const input = parseInput(grantComplimentaryMembershipInputSchema, rawInput);
    const now = new Date();

    let expiresAtDate: Date | null = null;
    if (input.expiresAt !== undefined && input.expiresAt !== null) {
      expiresAtDate = new Date(input.expiresAt);
      if (
        Number.isNaN(expiresAtDate.getTime()) ||
        expiresAtDate.getTime() <= now.getTime()
      ) {
        throw new MembershipError(
          "VALIDATION_ERROR",
          "Expiration date must be a valid future timestamp.",
          400
        );
      }
    }

    let tierRecord: MembershipTierRecord | null = null;
    if (input.tierId !== undefined && input.tierId !== null) {
      const [tier] = await this.db
        .select()
        .from(membershipTiers)
        .where(
          and(
            eq(membershipTiers.id, input.tierId),
            eq(membershipTiers.publicationId, pubId)
          )
        )
        .limit(1);

      if (!tier) {
        throw new MembershipError(
          "NOT_FOUND",
          "Membership tier not found in this publication.",
          404
        );
      }
      tierRecord = tier;
    }

    const notes = normalizeOptionalText(input.notes) ?? null;

    const result = await this.db.transaction(async (tx) => {
      let [targetUser] = await tx
        .select()
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);

      if (!targetUser) {
        const [createdUser] = await tx
          .insert(users)
          .values({
            email: input.email,
            instanceRole: "user"
          })
          .returning();

        if (!createdUser) {
          throw new Error("Failed to provision reader user record.");
        }
        targetUser = createdUser;
      }

      const [existingMembership] = await tx
        .select()
        .from(readerMemberships)
        .where(
          and(
            eq(readerMemberships.publicationId, pubId),
            eq(readerMemberships.userId, targetUser.id)
          )
        )
        .limit(1);

      let membershipRow;
      if (existingMembership) {
        const [updated] = await tx
          .update(readerMemberships)
          .set({
            tierId: tierRecord?.id ?? null,
            kind: "complimentary",
            status: "active",
            startedAt: now,
            currentPeriodEndsAt: expiresAtDate,
            canceledAt: null,
            grantedByUserId: actor.id,
            notes,
            updatedAt: now
          })
          .where(eq(readerMemberships.id, existingMembership.id))
          .returning();
        membershipRow = updated;
      } else {
        const [inserted] = await tx
          .insert(readerMemberships)
          .values({
            publicationId: pubId,
            userId: targetUser.id,
            tierId: tierRecord?.id ?? null,
            kind: "complimentary",
            status: "active",
            startedAt: now,
            currentPeriodEndsAt: expiresAtDate,
            canceledAt: null,
            grantedByUserId: actor.id,
            notes
          })
          .returning();
        membershipRow = inserted;
      }

      if (!membershipRow) {
        throw new Error("Failed to persist complimentary membership.");
      }

      // Revoke prior active complimentary grants for this publication so the
      // new grant cleanly defines the reader's updated entitlement window.
      await tx
        .update(contentEntitlements)
        .set({
          revokedAt: now,
          updatedAt: now
        })
        .where(
          and(
            eq(contentEntitlements.publicationId, pubId),
            eq(contentEntitlements.userId, targetUser.id),
            eq(contentEntitlements.source, "complimentary_grant"),
            isNull(contentEntitlements.revokedAt)
          )
        );

      await tx.insert(contentEntitlements).values({
        publicationId: pubId,
        userId: targetUser.id,
        membershipId: membershipRow.id,
        scope: "premium_articles",
        source: "complimentary_grant",
        startsAt: now,
        expiresAt: expiresAtDate,
        grantedByUserId: actor.id,
        reason: notes
      });

      await tx.insert(auditLogs).values({
        actorUserId: actor.id,
        scopeType: "publication",
        scopeId: pubId,
        action: "membership.complimentary.granted",
        metadata: {
          membershipId: membershipRow.id,
          targetUserId: targetUser.id,
          tierId: tierRecord?.id ?? null,
          expiresAt: expiresAtDate?.toISOString() ?? null
        },
        ipAddress: rawInput.ipAddress ?? null
      });

      return {
        membership: membershipRow,
        user: targetUser
      };
    });

    this.logger.info("membership.complimentary.granted", {
      publicationId: pubId,
      membershipId: result.membership.id,
      targetUserId: result.user.id,
      actorUserId: actor.id
    });

    const summary = await this.getEntitlementSummaryForUser(
      pubId,
      result.user.id,
      now
    );

    return {
      id: result.membership.id,
      publicationId: result.membership.publicationId,
      userId: result.user.id,
      email: result.user.email,
      displayName: result.user.displayName,
      tierId: result.membership.tierId,
      tierName: tierRecord?.name ?? null,
      tierSlug: tierRecord?.slug ?? null,
      kind: result.membership.kind,
      status: result.membership.status,
      effectiveStatus: computeEffectiveMembershipStatus(result.membership, now),
      startedAt: result.membership.startedAt,
      currentPeriodEndsAt: result.membership.currentPeriodEndsAt,
      canceledAt: result.membership.canceledAt,
      notes: result.membership.notes,
      hasPremiumEntitlement: summary.hasPremiumEntitlement,
      entitlementExpiresAt: summary.expiresAt,
      createdAt: result.membership.createdAt
    };
  }

  public async revokePublicationMembership(
    actor: AuthenticatedActor,
    publicationId: string,
    membershipId: string,
    ipAddress?: string
  ): Promise<void> {
    const pubId = parseUuid(publicationId, "publication ID");
    const mId = parseUuid(membershipId, "membership ID");
    await authorizePublicationRole(this.db, actor, pubId, "admin");
    const now = new Date();

    await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(readerMemberships)
        .where(
          and(
            eq(readerMemberships.id, mId),
            eq(readerMemberships.publicationId, pubId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new MembershipError(
          "NOT_FOUND",
          "Reader membership not found.",
          404
        );
      }

      await tx
        .update(readerMemberships)
        .set({
          status: "canceled",
          canceledAt: now,
          updatedAt: now
        })
        .where(eq(readerMemberships.id, existing.id));

      await tx
        .update(contentEntitlements)
        .set({
          revokedAt: now,
          updatedAt: now
        })
        .where(
          and(
            eq(contentEntitlements.publicationId, pubId),
            eq(contentEntitlements.userId, existing.userId),
            isNull(contentEntitlements.revokedAt)
          )
        );

      await tx.insert(auditLogs).values({
        actorUserId: actor.id,
        scopeType: "publication",
        scopeId: pubId,
        action: "membership.revoked",
        metadata: {
          membershipId: existing.id,
          targetUserId: existing.userId
        },
        ipAddress: ipAddress ?? null
      });
    });

    this.logger.info("membership.revoked", {
      publicationId: pubId,
      membershipId: mId,
      actorUserId: actor.id
    });
  }

  public async grantPublicationEntitlement(
    actor: AuthenticatedActor,
    publicationId: string,
    rawInput: {
      email: string;
      startsAt?: string | null;
      expiresAt?: string | null;
      reason?: string | null;
      ipAddress?: string;
    }
  ): Promise<ContentEntitlementView> {
    const pubId = parseUuid(publicationId, "publication ID");
    await authorizePublicationRole(this.db, actor, pubId, "admin");
    const input = parseInput(grantEntitlementInputSchema, rawInput);
    const now = new Date();

    const startsAtDate =
      input.startsAt !== undefined && input.startsAt !== null
        ? new Date(input.startsAt)
        : now;

    if (Number.isNaN(startsAtDate.getTime())) {
      throw new MembershipError(
        "VALIDATION_ERROR",
        "Invalid entitlement start date.",
        400
      );
    }

    let expiresAtDate: Date | null = null;
    if (input.expiresAt !== undefined && input.expiresAt !== null) {
      expiresAtDate = new Date(input.expiresAt);
      if (
        Number.isNaN(expiresAtDate.getTime()) ||
        expiresAtDate.getTime() <= startsAtDate.getTime() ||
        expiresAtDate.getTime() <= now.getTime()
      ) {
        throw new MembershipError(
          "VALIDATION_ERROR",
          "Entitlement expiration date must be in the future and after startsAt.",
          400
        );
      }
    }

    const reason = normalizeOptionalText(input.reason) ?? null;

    const created = await this.db.transaction(async (tx) => {
      let [targetUser] = await tx
        .select()
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);

      if (!targetUser) {
        const [createdUser] = await tx
          .insert(users)
          .values({
            email: input.email,
            instanceRole: "user"
          })
          .returning();

        if (!createdUser) {
          throw new Error("Failed to provision user record.");
        }
        targetUser = createdUser;
      }

      const [existingMembership] = await tx
        .select({ id: readerMemberships.id })
        .from(readerMemberships)
        .where(
          and(
            eq(readerMemberships.publicationId, pubId),
            eq(readerMemberships.userId, targetUser.id)
          )
        )
        .limit(1);

      const [entitlement] = await tx
        .insert(contentEntitlements)
        .values({
          publicationId: pubId,
          userId: targetUser.id,
          membershipId: existingMembership?.id ?? null,
          scope: "premium_articles",
          source: "complimentary_grant",
          startsAt: startsAtDate,
          expiresAt: expiresAtDate,
          grantedByUserId: actor.id,
          reason
        })
        .returning();

      if (!entitlement) {
        throw new Error("Failed to create content entitlement.");
      }

      await tx.insert(auditLogs).values({
        actorUserId: actor.id,
        scopeType: "publication",
        scopeId: pubId,
        action: "membership.entitlement.granted",
        metadata: {
          entitlementId: entitlement.id,
          targetUserId: targetUser.id,
          expiresAt: expiresAtDate?.toISOString() ?? null
        },
        ipAddress: rawInput.ipAddress ?? null
      });

      return { entitlement, user: targetUser };
    });

    this.logger.info("membership.entitlement.granted", {
      publicationId: pubId,
      entitlementId: created.entitlement.id,
      targetUserId: created.user.id,
      actorUserId: actor.id
    });

    return {
      id: created.entitlement.id,
      publicationId: created.entitlement.publicationId,
      userId: created.entitlement.userId,
      email: created.user.email,
      membershipId: created.entitlement.membershipId,
      scope: created.entitlement.scope,
      source: created.entitlement.source,
      startsAt: created.entitlement.startsAt,
      expiresAt: created.entitlement.expiresAt,
      revokedAt: created.entitlement.revokedAt,
      reason: created.entitlement.reason,
      createdAt: created.entitlement.createdAt
    };
  }

  public async revokePublicationEntitlement(
    actor: AuthenticatedActor,
    publicationId: string,
    entitlementId: string,
    ipAddress?: string
  ): Promise<void> {
    const pubId = parseUuid(publicationId, "publication ID");
    const entId = parseUuid(entitlementId, "entitlement ID");
    await authorizePublicationRole(this.db, actor, pubId, "admin");
    const now = new Date();

    await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(contentEntitlements)
        .where(
          and(
            eq(contentEntitlements.id, entId),
            eq(contentEntitlements.publicationId, pubId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new MembershipError(
          "NOT_FOUND",
          "Content entitlement not found.",
          404
        );
      }

      await tx
        .update(contentEntitlements)
        .set({
          revokedAt: existing.revokedAt ?? now,
          updatedAt: now
        })
        .where(eq(contentEntitlements.id, existing.id));

      await tx.insert(auditLogs).values({
        actorUserId: actor.id,
        scopeType: "publication",
        scopeId: pubId,
        action: "membership.entitlement.revoked",
        metadata: {
          entitlementId: existing.id,
          targetUserId: existing.userId
        },
        ipAddress: ipAddress ?? null
      });
    });

    this.logger.info("membership.entitlement.revoked", {
      publicationId: pubId,
      entitlementId: entId,
      actorUserId: actor.id
    });
  }

  public async joinPublicationFree(
    actor: AuthenticatedActor,
    organizationSlug: string,
    publicationSlug: string,
    ipAddress?: string
  ): Promise<ReaderMembershipStatusView> {
    const pub = await this.resolvePublicPublicationBySlugs(
      organizationSlug,
      publicationSlug
    );

    const now = new Date();

    await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(readerMemberships)
        .where(
          and(
            eq(readerMemberships.publicationId, pub.id),
            eq(readerMemberships.userId, actor.id)
          )
        )
        .limit(1);

      if (existing) {
        const effStatus = computeEffectiveMembershipStatus(existing, now);
        if (
          (existing.kind === "complimentary" || existing.kind === "paid") &&
          effStatus === "active"
        ) {
          throw new MembershipError(
            "CONFLICT",
            "You already hold an active complimentary or paid membership for this publication.",
            409
          );
        }
      }

      const [freeTier] = await tx
        .select()
        .from(membershipTiers)
        .where(
          and(
            eq(membershipTiers.publicationId, pub.id),
            eq(membershipTiers.kind, "free"),
            eq(membershipTiers.isActive, true)
          )
        )
        .orderBy(asc(membershipTiers.sortOrder), asc(membershipTiers.createdAt))
        .limit(1);

      let membershipRow;
      if (existing) {
        const [updated] = await tx
          .update(readerMemberships)
          .set({
            tierId: freeTier?.id ?? null,
            kind: "free",
            status: "active",
            startedAt: now,
            currentPeriodEndsAt: null,
            canceledAt: null,
            grantedByUserId: null,
            updatedAt: now
          })
          .where(eq(readerMemberships.id, existing.id))
          .returning();
        membershipRow = updated;
      } else {
        const [inserted] = await tx
          .insert(readerMemberships)
          .values({
            publicationId: pub.id,
            userId: actor.id,
            tierId: freeTier?.id ?? null,
            kind: "free",
            status: "active",
            startedAt: now,
            currentPeriodEndsAt: null,
            canceledAt: null,
            grantedByUserId: null
          })
          .returning();
        membershipRow = inserted;
      }

      if (!membershipRow) {
        throw new Error("Failed to join publication membership.");
      }

      if (freeTier?.grantsPremiumAccess) {
        const existingEnts = await tx
          .select({
            startsAt: contentEntitlements.startsAt,
            expiresAt: contentEntitlements.expiresAt,
            revokedAt: contentEntitlements.revokedAt
          })
          .from(contentEntitlements)
          .where(
            and(
              eq(contentEntitlements.publicationId, pub.id),
              eq(contentEntitlements.userId, actor.id),
              eq(contentEntitlements.source, "free_membership"),
              isNull(contentEntitlements.revokedAt)
            )
          );

        const hasActiveFreeEnt = existingEnts.some((e) =>
          isEntitlementActiveAt(e, now)
        );
        if (!hasActiveFreeEnt) {
          await tx.insert(contentEntitlements).values({
            publicationId: pub.id,
            userId: actor.id,
            membershipId: membershipRow.id,
            scope: "premium_articles",
            source: "free_membership",
            startsAt: now,
            expiresAt: null
          });
        }
      }

      await tx.insert(auditLogs).values({
        actorUserId: actor.id,
        scopeType: "publication",
        scopeId: pub.id,
        action: "membership.free.joined",
        metadata: {
          membershipId: membershipRow.id,
          tierId: freeTier?.id ?? null
        },
        ipAddress: ipAddress ?? null
      });
    });

    this.logger.info("membership.free.joined", {
      publicationId: pub.id,
      userId: actor.id
    });

    return this.getReaderMembershipForPublication(
      pub.organizationSlug,
      pub.slug,
      actor.id
    );
  }

  public async cancelReaderMembership(
    actor: AuthenticatedActor,
    organizationSlug: string,
    publicationSlug: string,
    ipAddress?: string
  ): Promise<ReaderMembershipStatusView> {
    const pub = await this.resolvePublicPublicationBySlugs(
      organizationSlug,
      publicationSlug
    );

    const now = new Date();

    await this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(readerMemberships)
        .where(
          and(
            eq(readerMemberships.publicationId, pub.id),
            eq(readerMemberships.userId, actor.id)
          )
        )
        .limit(1);

      if (!existing) {
        throw new MembershipError(
          "NOT_FOUND",
          "You do not have a membership for this publication.",
          404
        );
      }

      if (existing.status === "canceled") {
        throw new MembershipError(
          "INVALID_STATE_TRANSITION",
          "Your membership is already canceled.",
          422
        );
      }

      await tx
        .update(readerMemberships)
        .set({
          status: "canceled",
          canceledAt: now,
          updatedAt: now
        })
        .where(eq(readerMemberships.id, existing.id));

      // Free memberships lose free-tier access immediately upon cancellation,
      // while complimentary or paid memberships retain time-bounded entitlements
      // through their granted/paid period end.
      if (existing.kind === "free") {
        await tx
          .update(contentEntitlements)
          .set({
            revokedAt: now,
            updatedAt: now
          })
          .where(
            and(
              eq(contentEntitlements.publicationId, pub.id),
              eq(contentEntitlements.userId, actor.id),
              eq(contentEntitlements.source, "free_membership"),
              isNull(contentEntitlements.revokedAt)
            )
          );
      }

      await tx.insert(auditLogs).values({
        actorUserId: actor.id,
        scopeType: "publication",
        scopeId: pub.id,
        action: "membership.reader.canceled",
        metadata: {
          membershipId: existing.id,
          kind: existing.kind
        },
        ipAddress: ipAddress ?? null
      });
    });

    this.logger.info("membership.reader.canceled", {
      publicationId: pub.id,
      userId: actor.id
    });

    return this.getReaderMembershipForPublication(
      pub.organizationSlug,
      pub.slug,
      actor.id
    );
  }

  public async getReaderMembershipForPublication(
    organizationSlug: string,
    publicationSlug: string,
    viewerUserId?: string | null
  ): Promise<ReaderMembershipStatusView> {
    const pub = await this.resolvePublicPublicationBySlugs(
      organizationSlug,
      publicationSlug
    );

    if (!viewerUserId) {
      return {
        publicationId: pub.id,
        membership: null,
        hasPremiumEntitlement: false,
        activeEntitlementExpiresAt: null
      };
    }

    const now = new Date();
    const [row] = await this.db
      .select({
        membership: readerMemberships,
        tierName: membershipTiers.name
      })
      .from(readerMemberships)
      .leftJoin(
        membershipTiers,
        eq(readerMemberships.tierId, membershipTiers.id)
      )
      .where(
        and(
          eq(readerMemberships.publicationId, pub.id),
          eq(readerMemberships.userId, viewerUserId)
        )
      )
      .limit(1);

    const summary = await this.getEntitlementSummaryForUser(
      pub.id,
      viewerUserId,
      now
    );

    return {
      publicationId: pub.id,
      membership: row
        ? {
            id: row.membership.id,
            tierId: row.membership.tierId,
            tierName: row.tierName,
            kind: row.membership.kind,
            status: row.membership.status,
            effectiveStatus: computeEffectiveMembershipStatus(
              row.membership,
              now
            ),
            startedAt: row.membership.startedAt,
            currentPeriodEndsAt: row.membership.currentPeriodEndsAt,
            canceledAt: row.membership.canceledAt
          }
        : null,
      hasPremiumEntitlement: summary.hasPremiumEntitlement,
      activeEntitlementExpiresAt: summary.expiresAt
    };
  }

  public async listReaderMemberships(
    actor: AuthenticatedActor
  ): Promise<ReaderMembershipListItem[]> {
    const now = new Date();
    const rows = await this.db
      .select({
        membership: readerMemberships,
        organizationSlug: organizations.slug,
        organizationName: organizations.name,
        publicationSlug: publications.slug,
        publicationName: publications.name,
        tierName: membershipTiers.name
      })
      .from(readerMemberships)
      .innerJoin(
        publications,
        eq(readerMemberships.publicationId, publications.id)
      )
      .innerJoin(
        organizations,
        eq(publications.organizationId, organizations.id)
      )
      .leftJoin(
        membershipTiers,
        eq(readerMemberships.tierId, membershipTiers.id)
      )
      .where(eq(readerMemberships.userId, actor.id))
      .orderBy(desc(readerMemberships.createdAt));

    if (rows.length === 0) {
      return [];
    }

    const entRows = await this.db
      .select({
        publicationId: contentEntitlements.publicationId,
        startsAt: contentEntitlements.startsAt,
        expiresAt: contentEntitlements.expiresAt,
        revokedAt: contentEntitlements.revokedAt
      })
      .from(contentEntitlements)
      .where(
        and(
          eq(contentEntitlements.userId, actor.id),
          eq(contentEntitlements.scope, "premium_articles"),
          isNull(contentEntitlements.revokedAt)
        )
      );

    const entByPub = new Map<
      string,
      Array<{ startsAt: Date; expiresAt: Date | null; revokedAt: Date | null }>
    >();
    for (const ent of entRows) {
      const list = entByPub.get(ent.publicationId) ?? [];
      list.push({
        startsAt: ent.startsAt,
        expiresAt: ent.expiresAt,
        revokedAt: ent.revokedAt
      });
      entByPub.set(ent.publicationId, list);
    }

    return rows.map((row) => {
      const summary = resolveActiveEntitlementSummary(
        entByPub.get(row.membership.publicationId) ?? [],
        now
      );

      return {
        id: row.membership.id,
        publicationId: row.membership.publicationId,
        organizationSlug: row.organizationSlug,
        organizationName: row.organizationName,
        publicationSlug: row.publicationSlug,
        publicationName: row.publicationName,
        tierId: row.membership.tierId,
        tierName: row.tierName,
        kind: row.membership.kind,
        status: row.membership.status,
        effectiveStatus: computeEffectiveMembershipStatus(row.membership, now),
        startedAt: row.membership.startedAt,
        currentPeriodEndsAt: row.membership.currentPeriodEndsAt,
        canceledAt: row.membership.canceledAt,
        hasPremiumEntitlement: summary.hasPremiumEntitlement,
        activeEntitlementExpiresAt: summary.expiresAt
      };
    });
  }
}
