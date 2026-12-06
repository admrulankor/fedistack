import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";

export const instanceRoleEnum = pgEnum("instance_role", [
  "instance_admin",
  "user"
]);

export const organizationRoleEnum = pgEnum("organization_role", [
  "owner",
  "admin",
  "editor"
]);

export const publicationRoleEnum = pgEnum("publication_role", [
  "admin",
  "editor",
  "author"
]);

export const auditScopeTypeEnum = pgEnum("audit_scope_type", [
  "instance",
  "organization",
  "publication"
]);

export const articleStatusEnum = pgEnum("article_status", [
  "draft",
  "published",
  "unpublished"
]);

export const articleVisibilityEnum = pgEnum("article_visibility", [
  "public",
  "members_only"
]);

export const membershipTierKindEnum = pgEnum("membership_tier_kind", [
  "free",
  "paid"
]);

export const readerMembershipKindEnum = pgEnum("reader_membership_kind", [
  "free",
  "complimentary",
  "paid"
]);

export const readerMembershipStatusEnum = pgEnum("reader_membership_status", [
  "active",
  "canceled",
  "expired"
]);

export const entitlementScopeEnum = pgEnum("entitlement_scope", [
  "premium_articles"
]);

export const entitlementSourceEnum = pgEnum("entitlement_source", [
  "complimentary_grant",
  "free_membership",
  "verified_billing"
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull(),
    displayName: text("display_name"),
    instanceRole: instanceRoleEnum("instance_role").notNull().default("user"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [uniqueIndex("users_email_unique_idx").on(table.email)]
);

export const authMagicLinkTokens = pgTable(
  "auth_magic_link_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    requestIp: text("request_ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    uniqueIndex("auth_magic_link_tokens_hash_unique_idx").on(table.tokenHash),
    index("auth_magic_link_tokens_email_idx").on(table.email)
  ]
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionTokenHash: text("session_token_hash").notNull(),
    csrfTokenHash: text("csrf_token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    uniqueIndex("auth_sessions_token_hash_unique_idx").on(
      table.sessionTokenHash
    ),
    index("auth_sessions_user_id_idx").on(table.userId)
  ]
);

export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [uniqueIndex("organizations_slug_unique_idx").on(table.slug)]
);

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: organizationRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    uniqueIndex("organization_memberships_org_user_unique_idx").on(
      table.organizationId,
      table.userId
    ),
    index("organization_memberships_user_id_idx").on(table.userId)
  ]
);

export const publications = pgTable(
  "publications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    uniqueIndex("publications_org_slug_unique_idx").on(
      table.organizationId,
      table.slug
    ),
    index("publications_organization_id_idx").on(table.organizationId)
  ]
);

export const publicationMemberships = pgTable(
  "publication_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicationId: uuid("publication_id")
      .notNull()
      .references(() => publications.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: publicationRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    uniqueIndex("publication_memberships_pub_user_unique_idx").on(
      table.publicationId,
      table.userId
    ),
    index("publication_memberships_user_id_idx").on(table.userId)
  ]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    scopeType: auditScopeTypeEnum("scope_type").notNull(),
    scopeId: uuid("scope_id"),
    action: text("action").notNull(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    index("audit_logs_scope_idx").on(table.scopeType, table.scopeId),
    index("audit_logs_actor_idx").on(table.actorUserId)
  ]
);

export const articles = pgTable(
  "articles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicationId: uuid("publication_id")
      .notNull()
      .references(() => publications.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    subtitle: text("subtitle"),
    excerpt: text("excerpt"),
    body: jsonb("body").$type<Record<string, unknown>>().notNull(),
    status: articleStatusEnum("status").notNull().default("draft"),
    visibility: articleVisibilityEnum("visibility")
      .notNull()
      .default("public"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    unpublishedAt: timestamp("unpublished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    uniqueIndex("articles_publication_slug_unique_idx").on(
      table.publicationId,
      table.slug
    ),
    index("articles_publication_status_published_idx").on(
      table.publicationId,
      table.status,
      table.publishedAt
    ),
    index("articles_author_user_id_idx").on(table.authorUserId)
  ]
);

export const membershipTiers = pgTable(
  "membership_tiers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicationId: uuid("publication_id")
      .notNull()
      .references(() => publications.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    kind: membershipTierKindEnum("kind").notNull().default("free"),
    grantsPremiumAccess: boolean("grants_premium_access")
      .notNull()
      .default(false),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    uniqueIndex("membership_tiers_pub_slug_unique_idx").on(
      table.publicationId,
      table.slug
    ),
    index("membership_tiers_publication_id_idx").on(table.publicationId)
  ]
);

export const readerMemberships = pgTable(
  "reader_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicationId: uuid("publication_id")
      .notNull()
      .references(() => publications.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tierId: uuid("tier_id").references(() => membershipTiers.id, {
      onDelete: "set null"
    }),
    kind: readerMembershipKindEnum("kind").notNull().default("free"),
    status: readerMembershipStatusEnum("status").notNull().default("active"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    currentPeriodEndsAt: timestamp("current_period_ends_at", {
      withTimezone: true
    }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    grantedByUserId: uuid("granted_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    uniqueIndex("reader_memberships_pub_user_unique_idx").on(
      table.publicationId,
      table.userId
    ),
    index("reader_memberships_user_id_idx").on(table.userId),
    index("reader_memberships_pub_status_idx").on(
      table.publicationId,
      table.status
    )
  ]
);

export const contentEntitlements = pgTable(
  "content_entitlements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicationId: uuid("publication_id")
      .notNull()
      .references(() => publications.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id").references(() => readerMemberships.id, {
      onDelete: "set null"
    }),
    scope: entitlementScopeEnum("scope")
      .notNull()
      .default("premium_articles"),
    source: entitlementSourceEnum("source").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    grantedByUserId: uuid("granted_by_user_id").references(() => users.id, {
      onDelete: "set null"
    }),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  (table) => [
    index("content_entitlements_pub_user_scope_idx").on(
      table.publicationId,
      table.userId,
      table.scope
    ),
    index("content_entitlements_user_id_idx").on(table.userId),
    index("content_entitlements_membership_id_idx").on(table.membershipId)
  ]
);

export type UserRecord = typeof users.$inferSelect;
export type NewUserRecord = typeof users.$inferInsert;
export type AuthMagicLinkTokenRecord = typeof authMagicLinkTokens.$inferSelect;
export type AuthSessionRecord = typeof authSessions.$inferSelect;
export type OrganizationRecord = typeof organizations.$inferSelect;
export type OrganizationMembershipRecord =
  typeof organizationMemberships.$inferSelect;
export type PublicationRecord = typeof publications.$inferSelect;
export type PublicationMembershipRecord =
  typeof publicationMemberships.$inferSelect;
export type AuditLogRecord = typeof auditLogs.$inferSelect;
export type ArticleRecord = typeof articles.$inferSelect;
export type NewArticleRecord = typeof articles.$inferInsert;
export type MembershipTierRecord = typeof membershipTiers.$inferSelect;
export type NewMembershipTierRecord = typeof membershipTiers.$inferInsert;
export type ReaderMembershipRecord = typeof readerMemberships.$inferSelect;
export type NewReaderMembershipRecord = typeof readerMemberships.$inferInsert;
export type ContentEntitlementRecord = typeof contentEntitlements.$inferSelect;
export type NewContentEntitlementRecord =
  typeof contentEntitlements.$inferInsert;
