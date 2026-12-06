import {
  AuthService,
  createStructuredLogger,
  InMemoryMagicLinkTransport,
  SlidingWindowRateLimiter
} from "@fedistack/auth";
import {
  articles,
  auditLogs,
  authMagicLinkTokens,
  authSessions,
  contentEntitlements,
  createDatabaseConnection,
  type DatabaseConnection,
  membershipTiers,
  organizationMemberships,
  organizations,
  publicationMemberships,
  publications,
  readerMemberships,
  runMigrations,
  users
} from "@fedistack/database";
import { MembershipService } from "@fedistack/membership";
import {
  type ArticleDocument,
  PublishingService
} from "@fedistack/publishing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiApp } from "../apps/api/src/app.js";
import {
  type EphemeralPgCluster,
  startEphemeralPostgresCluster
} from "./pg-test-cluster.js";

function extractTokenFromMagicLinkUrl(magicLinkUrl: string): string {
  const url = new URL(magicLinkUrl);
  const token = url.searchParams.get("token");
  if (!token) {
    throw new Error(`Missing token param in URL: ${magicLinkUrl}`);
  }
  return token;
}

function extractSessionCookieValue(
  setCookieHeader: string | null,
  cookieName = "fedistack_session"
): string {
  if (!setCookieHeader) {
    throw new Error("Expected Set-Cookie header to be present");
  }
  const match = setCookieHeader.match(new RegExp(`${cookieName}=([^;]+)`));
  if (!match || !match[1]) {
    throw new Error(`Could not extract ${cookieName} from ${setCookieHeader}`);
  }
  return decodeURIComponent(match[1]);
}

async function signInUser(
  app: ReturnType<typeof createApiApp>,
  mailer: InMemoryMagicLinkTransport,
  email: string
): Promise<{ userId: string; sessionToken: string; csrfToken: string }> {
  const startIndex = mailer.deliveries.length;
  const reqRes = await app.request("/api/v1/auth/magic-link/request", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": `203.0.113.${20 + startIndex}`
    },
    body: JSON.stringify({ email })
  });
  expect(reqRes.status).toBe(202);

  const delivery = mailer.deliveries[startIndex];
  if (!delivery) {
    throw new Error(`Expected magic link delivery for ${email}`);
  }
  const rawMagicToken = extractTokenFromMagicLinkUrl(delivery.magicLinkUrl);

  const verifyRes = await app.request("/api/v1/auth/magic-link/verify", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": `203.0.113.${20 + startIndex}`
    },
    body: JSON.stringify({ token: rawMagicToken })
  });
  expect(verifyRes.status).toBe(200);

  const sessionToken = extractSessionCookieValue(
    verifyRes.headers.get("set-cookie")
  );
  const body = (await verifyRes.json()) as {
    user: { id: string };
    csrfToken: string;
  };

  return {
    userId: body.user.id,
    sessionToken,
    csrfToken: body.csrfToken
  };
}

async function createOrgAndPublication(
  app: ReturnType<typeof createApiApp>,
  owner: { sessionToken: string; csrfToken: string },
  orgSlug: string,
  pubSlug: string
): Promise<{
  orgId: string;
  orgSlug: string;
  pubId: string;
  pubSlug: string;
}> {
  const orgRes = await app.request("/api/v1/organizations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `fedistack_session=${owner.sessionToken}`,
      "X-CSRF-Token": owner.csrfToken
    },
    body: JSON.stringify({ name: `Org ${orgSlug}`, slug: orgSlug })
  });
  expect(orgRes.status).toBe(201);
  const { organization } = (await orgRes.json()) as {
    organization: { id: string; slug: string };
  };

  const pubRes = await app.request("/api/v1/publications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `fedistack_session=${owner.sessionToken}`,
      "X-CSRF-Token": owner.csrfToken
    },
    body: JSON.stringify({
      organizationId: organization.id,
      name: `Pub ${pubSlug}`,
      slug: pubSlug
    })
  });
  expect(pubRes.status).toBe(201);
  const { publication } = (await pubRes.json()) as {
    publication: { id: string; slug: string };
  };

  return {
    orgId: organization.id,
    orgSlug: organization.slug,
    pubId: publication.id,
    pubSlug: publication.slug
  };
}

describe("Reader memberships, tiers, entitlements, privacy & paywall integration", () => {
  let cluster: EphemeralPgCluster | null = null;
  let dbConn: DatabaseConnection;
  let mailer: InMemoryMagicLinkTransport;
  let rateLimiter: SlidingWindowRateLimiter;
  let authService: AuthService;
  let membershipService: MembershipService;
  let publishingService: PublishingService;
  let app: ReturnType<typeof createApiApp>;

  beforeAll(async () => {
    const externalDbUrl = process.env.TEST_DATABASE_URL;
    let connectionString: string;

    if (externalDbUrl) {
      connectionString = externalDbUrl;
    } else {
      cluster = startEphemeralPostgresCluster();
      connectionString = cluster.connectionString;
    }

    dbConn = createDatabaseConnection({
      connectionString,
      maxConnections: 5
    });

    await runMigrations(dbConn.db);

    mailer = new InMemoryMagicLinkTransport();
    rateLimiter = new SlidingWindowRateLimiter({
      windowMs: 60_000,
      maxRequests: 100
    });
    const logger = createStructuredLogger(() => {
      // Silence test log stdout
    });

    authService = new AuthService({
      db: dbConn.db,
      mailer,
      appBaseUrl: "http://localhost:3000",
      initialAdminEmail: "admin@fedistack.org",
      magicLinkTtlMinutes: 15,
      sessionTtlDays: 30,
      csrfSigningSecret: "membership-integration-csrf-secret-key-0123456789",
      logger
    });

    membershipService = new MembershipService({
      db: dbConn.db,
      logger
    });

    publishingService = new PublishingService({
      db: dbConn.db,
      entitlementChecker: membershipService,
      logger
    });

    app = createApiApp({
      authService,
      rateLimiter,
      publishingService,
      membershipService,
      cookieName: "fedistack_session",
      cookieSecure: false,
      logger
    });
  });

  beforeEach(async () => {
    mailer.clear();
    rateLimiter.reset();

    await dbConn.db.delete(auditLogs);
    await dbConn.db.delete(contentEntitlements);
    await dbConn.db.delete(readerMemberships);
    await dbConn.db.delete(membershipTiers);
    await dbConn.db.delete(articles);
    await dbConn.db.delete(publicationMemberships);
    await dbConn.db.delete(publications);
    await dbConn.db.delete(organizationMemberships);
    await dbConn.db.delete(organizations);
    await dbConn.db.delete(authSessions);
    await dbConn.db.delete(authMagicLinkTokens);
    await dbConn.db.delete(users);
  });

  afterAll(async () => {
    if (dbConn) {
      await dbConn.close();
    }
    if (cluster) {
      cluster.stop();
    }
  });

  it("manages membership tiers with tenant isolation and cross-publication tier guard", async () => {
    const ownerA = await signInUser(app, mailer, "owner-a@tiers.test");
    const ownerB = await signInUser(app, mailer, "owner-b@tiers.test");

    const pubA = await createOrgAndPublication(app, ownerA, "org-tiers-a", "pub-tiers-a");
    const pubB = await createOrgAndPublication(app, ownerB, "org-tiers-b", "pub-tiers-b");

    // Create tier in Pub A
    const createTierRes = await app.request(
      `/api/v1/publications/${pubA.pubId}/tiers`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `fedistack_session=${ownerA.sessionToken}`,
          "X-CSRF-Token": ownerA.csrfToken
        },
        body: JSON.stringify({
          name: "Supporter",
          slug: "supporter",
          kind: "paid",
          grantsPremiumAccess: true,
          description: "Full archive access"
        })
      }
    );
    expect(createTierRes.status).toBe(201);
    const { tier: tierA } = (await createTierRes.json()) as {
      tier: { id: string; slug: string; grantsPremiumAccess: boolean };
    };
    expect(tierA.slug).toBe("supporter");
    expect(tierA.grantsPremiumAccess).toBe(true);

    // Duplicate tier slug in same publication rejected with 409
    const dupTierRes = await app.request(
      `/api/v1/publications/${pubA.pubId}/tiers`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `fedistack_session=${ownerA.sessionToken}`,
          "X-CSRF-Token": ownerA.csrfToken
        },
        body: JSON.stringify({
          name: "Duplicate Supporter",
          slug: "supporter",
          kind: "paid"
        })
      }
    );
    expect(dupTierRes.status).toBe(409);

    // Update tier
    const patchTierRes = await app.request(
      `/api/v1/publications/${pubA.pubId}/tiers/${tierA.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: `fedistack_session=${ownerA.sessionToken}`,
          "X-CSRF-Token": ownerA.csrfToken
        },
        body: JSON.stringify({ name: "Founding Supporter" })
      }
    );
    expect(patchTierRes.status).toBe(200);

    // Tenant isolation: Owner B blocked from reading or mutating Pub A's tiers
    expect(
      (
        await app.request(`/api/v1/publications/${pubA.pubId}/tiers`, {
          method: "GET",
          headers: { Cookie: `fedistack_session=${ownerB.sessionToken}` }
        })
      ).status
    ).toBe(403);

    expect(
      (
        await app.request(`/api/v1/publications/${pubA.pubId}/tiers`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: `fedistack_session=${ownerB.sessionToken}`,
            "X-CSRF-Token": ownerB.csrfToken
          },
          body: JSON.stringify({ name: "Hijack", slug: "hijack", kind: "free" })
        })
      ).status
    ).toBe(403);

    // Cross-publication tier guard: passing Pub A's tierId to Pub B's complimentary grant -> 404
    const crossPubGrantRes = await app.request(
      `/api/v1/publications/${pubB.pubId}/memberships/complimentary`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `fedistack_session=${ownerB.sessionToken}`,
          "X-CSRF-Token": ownerB.csrfToken
        },
        body: JSON.stringify({
          email: "reader@example.test",
          tierId: tierA.id
        })
      }
    );
    expect(crossPubGrantRes.status).toBe(404);

    // Delete tier
    const deleteTierRes = await app.request(
      `/api/v1/publications/${pubA.pubId}/tiers/${tierA.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: `fedistack_session=${ownerA.sessionToken}`,
          "X-CSRF-Token": ownerA.csrfToken
        }
      }
    );
    expect(deleteTierRes.status).toBe(200);
  });

  it("supports free reader join/cancel, unlocks free-tier premium access when configured, and protects member privacy", async () => {
    const ownerA = await signInUser(app, mailer, "owner@privacy.test");
    const authorA = await signInUser(app, mailer, "author@privacy.test");
    const editorA = await signInUser(app, mailer, "editor@privacy.test");
    const ownerB = await signInUser(app, mailer, "outsider@other-org.test");
    const reader = await signInUser(app, mailer, "reader@privacy.test");

    const pubA = await createOrgAndPublication(app, ownerA, "org-priv-a", "pub-priv-a");
    await createOrgAndPublication(app, ownerB, "org-priv-b", "pub-priv-b");

    // Assign authorA and editorA to Pub A
    await app.request(`/api/v1/publications/${pubA.pubId}/members`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `fedistack_session=${ownerA.sessionToken}`,
        "X-CSRF-Token": ownerA.csrfToken
      },
      body: JSON.stringify({ email: "author@privacy.test", role: "author" })
    });
    await app.request(`/api/v1/publications/${pubA.pubId}/members`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `fedistack_session=${ownerA.sessionToken}`,
        "X-CSRF-Token": ownerA.csrfToken
      },
      body: JSON.stringify({ email: "editor@privacy.test", role: "editor" })
    });

    // Create a free tier that grants premium access
    await app.request(`/api/v1/publications/${pubA.pubId}/tiers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `fedistack_session=${ownerA.sessionToken}`,
        "X-CSRF-Token": ownerA.csrfToken
      },
      body: JSON.stringify({
        name: "Free Community",
        slug: "free-community",
        kind: "free",
        grantsPremiumAccess: true
      })
    });

    // Publish a members-only article
    const doc: ArticleDocument = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Teaser paragraph." }]
        },
        { type: "paywallBoundary" },
        {
          type: "paragraph",
          content: [{ type: "text", text: "COMMUNITY_FREE_TIER_BODY" }]
        }
      ]
    };
    const artRes = await app.request(
      `/api/v1/publications/${pubA.pubId}/articles`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `fedistack_session=${ownerA.sessionToken}`,
          "X-CSRF-Token": ownerA.csrfToken
        },
        body: JSON.stringify({
          title: "Community Post",
          slug: "community-post",
          visibility: "members_only",
          body: doc
        })
      }
    );
    const { article } = (await artRes.json()) as { article: { id: string } };
    await app.request(
      `/api/v1/publications/${pubA.pubId}/articles/${article.id}/publish`,
      {
        method: "POST",
        headers: {
          Cookie: `fedistack_session=${ownerA.sessionToken}`,
          "X-CSRF-Token": ownerA.csrfToken
        }
      }
    );

    // Before joining: locked
    const beforeJoinArticleRes = await app.request(
      `/api/v1/public/organizations/${pubA.orgSlug}/publications/${pubA.pubSlug}/articles/community-post`,
      {
        method: "GET",
        headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
      }
    );
    const beforeJoinJson = (await beforeJoinArticleRes.json()) as {
      article: { isPaywalled: boolean; isEntitled: boolean; html: string };
    };
    expect(beforeJoinJson.article.isPaywalled).toBe(true);
    expect(beforeJoinJson.article.isEntitled).toBe(false);
    expect(beforeJoinJson.article.html).not.toContain(
      "COMMUNITY_FREE_TIER_BODY"
    );

    // CSRF required for join
    expect(
      (
        await app.request(
          `/api/v1/public/organizations/${pubA.orgSlug}/publications/${pubA.pubSlug}/membership/join`,
          {
            method: "POST",
            headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
          }
        )
      ).status
    ).toBe(403);

    // Reader joins Pub A for free
    const joinRes = await app.request(
      `/api/v1/public/organizations/${pubA.orgSlug}/publications/${pubA.pubSlug}/membership/join`,
      {
        method: "POST",
        headers: {
          Cookie: `fedistack_session=${reader.sessionToken}`,
          "X-CSRF-Token": reader.csrfToken
        }
      }
    );
    expect(joinRes.status).toBe(200);
    const joinJson = (await joinRes.json()) as {
      membership: { kind: string; effectiveStatus: string } | null;
      hasPremiumEntitlement: boolean;
    };
    expect(joinJson.membership?.kind).toBe("free");
    expect(joinJson.membership?.effectiveStatus).toBe("active");
    expect(joinJson.hasPremiumEntitlement).toBe(true);

    // After joining: unlocks article!
    const afterJoinArticleRes = await app.request(
      `/api/v1/public/organizations/${pubA.orgSlug}/publications/${pubA.pubSlug}/articles/community-post`,
      {
        method: "GET",
        headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
      }
    );
    const afterJoinJson = (await afterJoinArticleRes.json()) as {
      article: { isPaywalled: boolean; isEntitled: boolean; html: string };
    };
    expect(afterJoinJson.article.isPaywalled).toBe(false);
    expect(afterJoinJson.article.isEntitled).toBe(true);
    expect(afterJoinJson.article.html).toContain("COMMUNITY_FREE_TIER_BODY");

    // Reader lists their own memberships
    const mySubsRes = await app.request("/api/v1/reader/memberships", {
      method: "GET",
      headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
    });
    expect(mySubsRes.status).toBe(200);
    const mySubsJson = (await mySubsRes.json()) as {
      memberships: Array<{
        organizationSlug: string;
        publicationSlug: string;
        hasPremiumEntitlement: boolean;
      }>;
    };
    expect(mySubsJson.memberships).toHaveLength(1);
    expect(mySubsJson.memberships[0]?.organizationSlug).toBe(pubA.orgSlug);
    expect(mySubsJson.memberships[0]?.publicationSlug).toBe(pubA.pubSlug);
    expect(mySubsJson.memberships[0]?.hasPremiumEntitlement).toBe(true);

    // Roster privacy & RBAC:
    // - editorA and ownerA can read roster
    const editorRosterRes = await app.request(
      `/api/v1/publications/${pubA.pubId}/memberships`,
      {
        method: "GET",
        headers: { Cookie: `fedistack_session=${editorA.sessionToken}` }
      }
    );
    expect(editorRosterRes.status).toBe(200);
    const rosterBody = (await editorRosterRes.json()) as {
      memberships: Array<{ email: string }>;
    };
    expect(rosterBody.memberships).toHaveLength(1);
    expect(rosterBody.memberships[0]?.email).toBe("reader@privacy.test");

    // - authorA is denied (403)
    expect(
      (
        await app.request(`/api/v1/publications/${pubA.pubId}/memberships`, {
          method: "GET",
          headers: { Cookie: `fedistack_session=${authorA.sessionToken}` }
        })
      ).status
    ).toBe(403);

    // - Org B owner is denied (403)
    expect(
      (
        await app.request(`/api/v1/publications/${pubA.pubId}/memberships`, {
          method: "GET",
          headers: { Cookie: `fedistack_session=${ownerB.sessionToken}` }
        })
      ).status
    ).toBe(403);

    // - Public routes never leak reader email
    const publicPubRes = await app.request(
      `/api/v1/public/organizations/${pubA.orgSlug}/publications/${pubA.pubSlug}`,
      { method: "GET" }
    );
    expect(await publicPubRes.text()).not.toContain("reader@privacy.test");

    // Reader cancels free membership -> access revoked immediately
    const cancelRes = await app.request(
      `/api/v1/public/organizations/${pubA.orgSlug}/publications/${pubA.pubSlug}/membership/cancel`,
      {
        method: "POST",
        headers: {
          Cookie: `fedistack_session=${reader.sessionToken}`,
          "X-CSRF-Token": reader.csrfToken
        }
      }
    );
    expect(cancelRes.status).toBe(200);
    const cancelJson = (await cancelRes.json()) as {
      membership: { effectiveStatus: string } | null;
      hasPremiumEntitlement: boolean;
    };
    expect(cancelJson.membership?.effectiveStatus).toBe("canceled");
    expect(cancelJson.hasPremiumEntitlement).toBe(false);

    const afterCancelArticleRes = await app.request(
      `/api/v1/public/organizations/${pubA.orgSlug}/publications/${pubA.pubSlug}/articles/community-post`,
      {
        method: "GET",
        headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
      }
    );
    const afterCancelJson = (await afterCancelArticleRes.json()) as {
      article: { isPaywalled: boolean; html: string };
    };
    expect(afterCancelJson.article.isPaywalled).toBe(true);
    expect(afterCancelJson.article.html).not.toContain(
      "COMMUNITY_FREE_TIER_BODY"
    );
  });

  it("enforces complimentary grants, time-bounded expiration, paywall unlocking, revocation, and audit logging", async () => {
    const owner = await signInUser(app, mailer, "owner@comp.test");
    const reader = await signInUser(app, mailer, "vip@comp.test");

    const pub = await createOrgAndPublication(app, owner, "org-comp", "pub-comp");

    // Publish members-only article with paywallBoundary
    const doc: ArticleDocument = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Public preview opener." }]
        },
        { type: "paywallBoundary" },
        {
          type: "paragraph",
          content: [{ type: "text", text: "VIP_MEMBERS_ONLY_BODY_SECRET" }]
        }
      ]
    };
    const artRes = await app.request(
      `/api/v1/publications/${pub.pubId}/articles`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `fedistack_session=${owner.sessionToken}`,
          "X-CSRF-Token": owner.csrfToken
        },
        body: JSON.stringify({
          title: "Deep Dive",
          slug: "deep-dive",
          visibility: "members_only",
          body: doc
        })
      }
    );
    const { article } = (await artRes.json()) as { article: { id: string } };
    await app.request(
      `/api/v1/publications/${pub.pubId}/articles/${article.id}/publish`,
      {
        method: "POST",
        headers: {
          Cookie: `fedistack_session=${owner.sessionToken}`,
          "X-CSRF-Token": owner.csrfToken
        }
      }
    );

    // Unentitled reader sees teaser only
    const lockedRes = await app.request(
      `/api/v1/public/organizations/${pub.orgSlug}/publications/${pub.pubSlug}/articles/deep-dive`,
      {
        method: "GET",
        headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
      }
    );
    const lockedJson = (await lockedRes.json()) as {
      article: { isPaywalled: boolean; isEntitled: boolean; html: string };
    };
    expect(lockedJson.article.isPaywalled).toBe(true);
    expect(lockedJson.article.isEntitled).toBe(false);
    expect(lockedJson.article.html).toContain("Public preview opener.");
    expect(lockedJson.article.html).not.toContain("VIP_MEMBERS_ONLY_BODY_SECRET");

    // Publisher grants complimentary membership with future expiresAt
    const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const grantRes = await app.request(
      `/api/v1/publications/${pub.pubId}/memberships/complimentary`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `fedistack_session=${owner.sessionToken}`,
          "X-CSRF-Token": owner.csrfToken
        },
        body: JSON.stringify({
          email: "vip@comp.test",
          expiresAt: futureExpiry,
          notes: "Editorial VIP pass"
        })
      }
    );
    expect(grantRes.status).toBe(201);
    const { membership: compMembership } = (await grantRes.json()) as {
      membership: { id: string; kind: string; hasPremiumEntitlement: boolean };
    };
    expect(compMembership.kind).toBe("complimentary");
    expect(compMembership.hasPremiumEntitlement).toBe(true);

    // Public membership status endpoint never leaks internal notes
    const readerStatusRes = await app.request(
      `/api/v1/public/organizations/${pub.orgSlug}/publications/${pub.pubSlug}/membership`,
      {
        method: "GET",
        headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
      }
    );
    expect(readerStatusRes.status).toBe(200);
    const readerStatusRaw = await readerStatusRes.text();
    expect(readerStatusRaw).not.toContain("Editorial VIP pass");

    // Reader immediately unlocks full article HTML
    const unlockedRes = await app.request(
      `/api/v1/public/organizations/${pub.orgSlug}/publications/${pub.pubSlug}/articles/deep-dive`,
      {
        method: "GET",
        headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
      }
    );
    const unlockedJson = (await unlockedRes.json()) as {
      article: { isPaywalled: boolean; isEntitled: boolean; html: string };
    };
    expect(unlockedJson.article.isPaywalled).toBe(false);
    expect(unlockedJson.article.isEntitled).toBe(true);
    expect(unlockedJson.article.html).toContain("VIP_MEMBERS_ONLY_BODY_SECRET");

    // Self-joining free while holding active complimentary access -> 409 CONFLICT
    const downgradeAttemptRes = await app.request(
      `/api/v1/public/organizations/${pub.orgSlug}/publications/${pub.pubSlug}/membership/join`,
      {
        method: "POST",
        headers: {
          Cookie: `fedistack_session=${reader.sessionToken}`,
          "X-CSRF-Token": reader.csrfToken
        }
      }
    );
    expect(downgradeAttemptRes.status).toBe(409);

    // Reader self-canceling complimentary membership keeps time-bounded entitlement until expiresAt
    const selfCancelRes = await app.request(
      `/api/v1/public/organizations/${pub.orgSlug}/publications/${pub.pubSlug}/membership/cancel`,
      {
        method: "POST",
        headers: {
          Cookie: `fedistack_session=${reader.sessionToken}`,
          "X-CSRF-Token": reader.csrfToken
        }
      }
    );
    expect(selfCancelRes.status).toBe(200);
    const stillEntitledRes = await app.request(
      `/api/v1/public/organizations/${pub.orgSlug}/publications/${pub.pubSlug}/articles/deep-dive`,
      {
        method: "GET",
        headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
      }
    );
    expect(
      ((await stillEntitledRes.json()) as { article: { isEntitled: boolean } })
        .article.isEntitled
    ).toBe(true);

    // Admin revoking membership immediately revokes active entitlements -> article re-locks
    const revokeRes = await app.request(
      `/api/v1/publications/${pub.pubId}/memberships/${compMembership.id}/revoke`,
      {
        method: "POST",
        headers: {
          Cookie: `fedistack_session=${owner.sessionToken}`,
          "X-CSRF-Token": owner.csrfToken
        }
      }
    );
    expect(revokeRes.status).toBe(200);

    const relockedRes = await app.request(
      `/api/v1/public/organizations/${pub.orgSlug}/publications/${pub.pubSlug}/articles/deep-dive`,
      {
        method: "GET",
        headers: { Cookie: `fedistack_session=${reader.sessionToken}` }
      }
    );
    const relockedJson = (await relockedRes.json()) as {
      article: { isPaywalled: boolean; isEntitled: boolean; html: string };
    };
    expect(relockedJson.article.isPaywalled).toBe(true);
    expect(relockedJson.article.isEntitled).toBe(false);
    expect(relockedJson.article.html).not.toContain(
      "VIP_MEMBERS_ONLY_BODY_SECRET"
    );

    // Time-bounded expiration: expired entitlement denies access
    await dbConn.db.insert(contentEntitlements).values({
      publicationId: pub.pubId,
      userId: reader.userId,
      scope: "premium_articles",
      source: "complimentary_grant",
      startsAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
      expiresAt: new Date(Date.now() - 60 * 1000),
      reason: "Expired entitlement"
    });
    expect(
      await membershipService.hasPublicationEntitlement({
        userId: reader.userId,
        publicationId: pub.pubId
      })
    ).toBe(false);

    // Verify audit logs recorded lifecycle events
    const logs = await dbConn.db.select().from(auditLogs);
    const actions = logs.map((l) => l.action);
    expect(actions).toContain("membership.complimentary.granted");
    expect(actions).toContain("membership.reader.canceled");
    expect(actions).toContain("membership.revoked");
  });
});
