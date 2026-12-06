"use client";

import { Alert, Badge, Button, Card } from "@fedistack/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import * as React from "react";
import {
  ApiClientError,
  fetchCurrentSessionApi,
  fetchPublicArticleApi,
  fetchPublicPublicationMembershipApi,
  joinPublicPublicationFreeApi,
  type PublicArticleDetail,
  type ReaderMembershipStatusView,
  type SessionPayload
} from "@/lib/api-client";
import { publicationPath } from "@/lib/routes";

export default function PublicArticlePage() {
  const params = useParams<{
    organizationSlug: string;
    publicationSlug: string;
    articleSlug: string;
  }>();
  const organizationSlug = params.organizationSlug;
  const publicationSlug = params.publicationSlug;
  const articleSlug = params.articleSlug;

  const [data, setData] = React.useState<PublicArticleDetail | null>(null);
  const [sessionData, setSessionData] = React.useState<SessionPayload | null>(
    null
  );
  const [membershipStatus, setMembershipStatus] =
    React.useState<ReaderMembershipStatusView | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [notFound, setNotFound] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [isJoining, setIsJoining] = React.useState(false);

  const loadArticleAndMembership = React.useCallback(async () => {
    const [articleData, session, memberStatus] = await Promise.all([
      fetchPublicArticleApi(organizationSlug, publicationSlug, articleSlug),
      fetchCurrentSessionApi().catch(() => null),
      fetchPublicPublicationMembershipApi(
        organizationSlug,
        publicationSlug
      ).catch(() => null)
    ]);
    setData(articleData);
    setSessionData(session);
    setMembershipStatus(memberStatus);
  }, [organizationSlug, publicationSlug, articleSlug]);

  React.useEffect(() => {
    let active = true;
    loadArticleAndMembership()
      .then(() => {
        if (!active) return;
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 404) {
          setNotFound(true);
        } else {
          setErrorMessage(
            err instanceof Error ? err.message : "Failed to load article."
          );
        }
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadArticleAndMembership]);

  async function handleJoinFree() {
    if (!sessionData) return;
    setErrorMessage(null);
    setIsJoining(true);
    try {
      await joinPublicPublicationFreeApi(
        sessionData.csrfToken,
        organizationSlug,
        publicationSlug
      );
      await loadArticleAndMembership();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to join publication."
      );
    } finally {
      setIsJoining(false);
    }
  }

  if (isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        <Card>
          <p className="text-sm text-slate-600">Loading article...</p>
        </Card>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="mx-auto max-w-3xl space-y-4 px-6 py-16">
        <Card className="space-y-4">
          <h1 className="text-2xl font-bold text-slate-900">
            Article not found
          </h1>
          <p className="text-sm text-slate-600">
            This post may have been unpublished or does not exist.
          </p>
          <Link
            href={publicationPath(organizationSlug, publicationSlug)}
            className="inline-flex items-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
          >
            Back to publication
          </Link>
        </Card>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        <Alert variant="error" title="Error loading article">
          {errorMessage ?? "An unexpected error occurred."}
        </Alert>
      </main>
    );
  }

  const { organization, publication, article } = data;
  const pubUrl = publicationPath(organization.slug, publication.slug);
  const currentMembership = membershipStatus?.membership ?? null;
  const hasActiveMembership =
    currentMembership !== null &&
    currentMembership.effectiveStatus === "active";

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-6 py-12">
      <nav className="flex items-center justify-between text-sm text-slate-600">
        <Link href={pubUrl} className="font-semibold text-slate-900 hover:underline">
          &larr; {publication.name}
        </Link>
        {sessionData ? (
          <Link href="/dashboard" className="text-xs hover:underline">
            Dashboard
          </Link>
        ) : (
          <Link href="/login" className="text-xs hover:underline">
            Member sign in
          </Link>
        )}
      </nav>

      {errorMessage ? (
        <Alert variant="error" title="Membership action failed">
          {errorMessage}
        </Alert>
      ) : null}

      <article className="space-y-6 rounded-xl border border-slate-200 bg-white p-8 shadow-xs">
        <header className="space-y-3 border-b border-slate-100 pb-6">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{article.authorName}</span>
            {article.publishedAt ? (
              <>
                <span>&middot;</span>
                <time dateTime={article.publishedAt}>
                  {new Date(article.publishedAt).toLocaleDateString()}
                </time>
              </>
            ) : null}
            {article.visibility === "members_only" ? (
              <Badge variant="admin">Members only</Badge>
            ) : null}
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            {article.title}
          </h1>

          {article.subtitle ? (
            <p className="text-lg text-slate-600">{article.subtitle}</p>
          ) : null}
        </header>

        {article.html ? (
          <div
            className="fedistack-article-content"
            dangerouslySetInnerHTML={{ __html: article.html }}
          />
        ) : null}

        {article.isPaywalled ? (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-6">
            <h2 className="text-base font-semibold text-amber-950">
              This post is for members of {publication.name}
            </h2>
            {!sessionData ? (
              <>
                <p className="text-sm text-amber-900">
                  Sign in with your member email to read the full article once
                  membership access is active.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    href="/login"
                    className="inline-flex items-center rounded-md border border-transparent bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
                  >
                    Sign in with Magic Link
                  </Link>
                  <Link
                    href={pubUrl}
                    className="inline-flex items-center rounded-md border border-amber-300 bg-white px-4 py-2.5 text-sm font-medium text-amber-950 hover:bg-amber-100"
                  >
                    Browse public posts
                  </Link>
                </div>
              </>
            ) : !hasActiveMembership ? (
              <>
                <p className="text-sm text-amber-900">
                  Signed in as <strong>{sessionData.user.email}</strong>. Join{" "}
                  {publication.name} for free or request a complimentary member
                  entitlement from the publisher.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    variant="primary"
                    isLoading={isJoining}
                    onClick={handleJoinFree}
                  >
                    {isJoining ? "Joining..." : "Join for free"}
                  </Button>
                  <Link
                    href={pubUrl}
                    className="inline-flex items-center rounded-md border border-amber-300 bg-white px-4 py-2.5 text-sm font-medium text-amber-950 hover:bg-amber-100"
                  >
                    Browse public posts
                  </Link>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-amber-900">
                  You hold an active <strong>{currentMembership?.kind}</strong>{" "}
                  membership, which does not currently include entitlement for
                  members-only articles. Ask the publisher for complimentary
                  member access.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    href={pubUrl}
                    className="inline-flex items-center rounded-md border border-amber-300 bg-white px-4 py-2.5 text-sm font-medium text-amber-950 hover:bg-amber-100"
                  >
                    Browse public posts
                  </Link>
                </div>
              </>
            )}
          </div>
        ) : null}
      </article>
    </main>
  );
}
