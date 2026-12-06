"use client";

import { Alert, Badge, Button, Card } from "@fedistack/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import * as React from "react";
import {
  ApiClientError,
  cancelPublicPublicationMembershipApi,
  fetchCurrentSessionApi,
  fetchPublicPublicationApi,
  fetchPublicPublicationMembershipApi,
  fetchPublicPublicationTiersApi,
  joinPublicPublicationFreeApi,
  type MembershipTier,
  type PublicPublicationDetail,
  type ReaderMembershipStatusView,
  type SessionPayload
} from "@/lib/api-client";
import { articlePath, organizationPath, publicationPath } from "@/lib/routes";

export default function PublicPublicationPage() {
  const params = useParams<{
    organizationSlug: string;
    publicationSlug: string;
  }>();
  const organizationSlug = params.organizationSlug;
  const publicationSlug = params.publicationSlug;

  const [data, setData] = React.useState<PublicPublicationDetail | null>(null);
  const [tiers, setTiers] = React.useState<MembershipTier[]>([]);
  const [membershipStatus, setMembershipStatus] =
    React.useState<ReaderMembershipStatusView | null>(null);
  const [sessionData, setSessionData] = React.useState<SessionPayload | null>(
    null
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [notFound, setNotFound] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [membershipMessage, setMembershipMessage] = React.useState<
    string | null
  >(null);
  const [isUpdatingMembership, setIsUpdatingMembership] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    Promise.all([
      fetchPublicPublicationApi(organizationSlug, publicationSlug),
      fetchPublicPublicationTiersApi(organizationSlug, publicationSlug).catch(
        () => []
      ),
      fetchPublicPublicationMembershipApi(
        organizationSlug,
        publicationSlug
      ).catch(() => null),
      fetchCurrentSessionApi().catch(() => null)
    ])
      .then(([pubData, tierRows, memberStatus, session]) => {
        if (!active) return;
        setData(pubData);
        setTiers(tierRows);
        setMembershipStatus(memberStatus);
        setSessionData(session);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 404) {
          setNotFound(true);
        } else {
          setErrorMessage(
            err instanceof Error ? err.message : "Failed to load publication."
          );
        }
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [organizationSlug, publicationSlug]);

  async function handleJoinFree() {
    if (!sessionData) return;
    setErrorMessage(null);
    setMembershipMessage(null);
    setIsUpdatingMembership(true);
    try {
      const updated = await joinPublicPublicationFreeApi(
        sessionData.csrfToken,
        organizationSlug,
        publicationSlug
      );
      setMembershipStatus(updated);
      setMembershipMessage("You are now a member of this publication.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to join publication."
      );
    } finally {
      setIsUpdatingMembership(false);
    }
  }

  async function handleCancelMembership() {
    if (!sessionData) return;
    setErrorMessage(null);
    setMembershipMessage(null);
    setIsUpdatingMembership(true);
    try {
      const updated = await cancelPublicPublicationMembershipApi(
        sessionData.csrfToken,
        organizationSlug,
        publicationSlug
      );
      setMembershipStatus(updated);
      setMembershipMessage("Your membership has been canceled.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to cancel membership."
      );
    } finally {
      setIsUpdatingMembership(false);
    }
  }

  if (isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        <Card>
          <p className="text-sm text-slate-600">Loading publication...</p>
        </Card>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="mx-auto max-w-3xl space-y-4 px-6 py-16">
        <Card className="space-y-4">
          <h1 className="text-2xl font-bold text-slate-900">
            Publication not found
          </h1>
          <p className="text-sm text-slate-600">
            No publication exists at{" "}
            <code>{publicationPath(organizationSlug, publicationSlug)}</code>.
          </p>
          <Link
            href="/"
            className="inline-flex items-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
          >
            Back to Fedistack
          </Link>
        </Card>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        <Alert variant="error" title="Error loading publication">
          {errorMessage ?? "An unexpected error occurred."}
        </Alert>
      </main>
    );
  }

  const currentMembership = membershipStatus?.membership ?? null;
  const hasActiveMembership =
    currentMembership !== null &&
    currentMembership.effectiveStatus === "active";

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-6 py-12">
      <header className="space-y-3 border-b border-slate-200 pb-6">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <Link href="/" className="hover:underline">
              Fedistack
            </Link>
            <span>/</span>
            <Link
              href={organizationPath(data.organization.slug)}
              className="hover:underline"
            >
              {data.organization.name}
            </Link>
          </div>
          <Link href="/dashboard" className="hover:underline">
            Publisher workspace
          </Link>
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">
          {data.publication.name}
        </h1>
        {data.publication.description ? (
          <p className="text-base text-slate-600">
            {data.publication.description}
          </p>
        ) : null}
      </header>

      {errorMessage ? (
        <Alert variant="error" title="Action failed">
          {errorMessage}
        </Alert>
      ) : null}

      {membershipMessage ? (
        <Alert variant="success" title="Membership updated">
          {membershipMessage}
        </Alert>
      ) : null}

      <Card className="space-y-4 bg-slate-50/70">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              Reader Membership
            </h2>
            {hasActiveMembership && currentMembership ? (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <Badge variant="success">Active member</Badge>
                <Badge>{currentMembership.kind}</Badge>
                {currentMembership.tierName ? (
                  <span>Tier: {currentMembership.tierName}</span>
                ) : null}
                {membershipStatus?.hasPremiumEntitlement ? (
                  <Badge variant="admin">Members-only access</Badge>
                ) : null}
                {membershipStatus?.activeEntitlementExpiresAt ? (
                  <span>
                    Until{" "}
                    {new Date(
                      membershipStatus.activeEntitlementExpiresAt
                    ).toLocaleDateString()}
                  </span>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-slate-600">
                Join {data.publication.name} to follow new dispatches.
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!sessionData ? (
              <Link
                href="/login"
                className="inline-flex items-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Sign in to join
              </Link>
            ) : hasActiveMembership ? (
              <Button
                variant="secondary"
                isLoading={isUpdatingMembership}
                onClick={handleCancelMembership}
              >
                Cancel membership
              </Button>
            ) : (
              <Button
                variant="primary"
                isLoading={isUpdatingMembership}
                onClick={handleJoinFree}
              >
                Join for free
              </Button>
            )}
          </div>
        </div>

        {tiers.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
            {tiers.map((tier) => (
              <div
                key={tier.id}
                className="rounded-lg border border-slate-200 bg-white p-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">
                    {tier.name}
                  </span>
                  <Badge>{tier.kind}</Badge>
                  {tier.grantsPremiumAccess ? (
                    <Badge variant="admin">Members-only access</Badge>
                  ) : null}
                </div>
                {tier.description ? (
                  <p className="mt-1 text-xs text-slate-600">
                    {tier.description}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      {data.articles.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            No articles have been published yet.
          </p>
        </Card>
      ) : (
        <section className="space-y-4">
          {data.articles.map((article) => (
            <Card
              key={article.id}
              className="space-y-2 transition hover:border-slate-300"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  {article.authorName}
                  {article.publishedAt
                    ? ` · ${new Date(article.publishedAt).toLocaleDateString()}`
                    : ""}
                </span>
                {article.visibility === "members_only" ? (
                  <Badge variant="admin">Members only</Badge>
                ) : null}
              </div>

              <h2 className="text-xl font-bold text-slate-900">
                <Link
                  href={articlePath(
                    data.organization.slug,
                    data.publication.slug,
                    article.slug
                  )}
                  className="hover:underline"
                >
                  {article.title}
                </Link>
              </h2>

              {article.subtitle ? (
                <p className="text-sm font-medium text-slate-700">
                  {article.subtitle}
                </p>
              ) : null}

              {article.excerpt ? (
                <p className="text-sm text-slate-600">{article.excerpt}</p>
              ) : null}
            </Card>
          ))}
        </section>
      )}
    </main>
  );
}
