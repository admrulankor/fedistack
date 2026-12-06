"use client";

import {
  Alert,
  Badge,
  Button,
  buttonClasses,
  Card,
  Input,
  Select
} from "@fedistack/ui";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import * as React from "react";
import {
  type ArticleStatus,
  type ArticleVisibility,
  createEditorialArticleApi,
  createMembershipTierApi,
  deleteEditorialArticleApi,
  deleteMembershipTierApi,
  type EditorialArticleSummary,
  fetchCurrentSessionApi,
  getPublicationDetailApi,
  grantComplimentaryMembershipApi,
  listEditorialArticlesApi,
  listPublicationMembershipsApi,
  listPublicationTiersApi,
  type MembershipTier,
  type MembershipTierKind,
  type PublicationDetail,
  type PublicationMemberRosterItem,
  type PublicationRole,
  publishEditorialArticleApi,
  removePublicationMemberApi,
  revokePublicationMembershipApi,
  type SessionPayload,
  unpublishEditorialArticleApi,
  updateMembershipTierApi,
  updatePublicationApi,
  upsertPublicationMemberApi
} from "@/lib/api-client";
import { articlePath, publicationPath } from "@/lib/routes";

export default function PublicationWorkspacePage() {
  const router = useRouter();
  const params = useParams<{ publicationId: string }>();
  const publicationId = params.publicationId;

  const [sessionData, setSessionData] = React.useState<SessionPayload | null>(
    null
  );
  const [detail, setDetail] = React.useState<PublicationDetail | null>(null);
  const [articles, setArticles] = React.useState<EditorialArticleSummary[]>([]);
  const [statusFilter, setStatusFilter] = React.useState<"all" | ArticleStatus>(
    "all"
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  // Create article form
  const [newTitle, setNewTitle] = React.useState("");
  const [newSlug, setNewSlug] = React.useState("");
  const [newVisibility, setNewVisibility] =
    React.useState<ArticleVisibility>("public");
  const [isCreatingArticle, setIsCreatingArticle] = React.useState(false);

  // Publication settings form
  const [pubName, setPubName] = React.useState("");
  const [pubSlug, setPubSlug] = React.useState("");
  const [pubDescription, setPubDescription] = React.useState("");
  const [isSavingPub, setIsSavingPub] = React.useState(false);

  // Publication team member form
  const [memberEmail, setMemberEmail] = React.useState("");
  const [memberRole, setMemberRole] =
    React.useState<PublicationRole>("author");
  const [isSavingMember, setIsSavingMember] = React.useState(false);

  // Membership tiers & reader roster state
  const [tiers, setTiers] = React.useState<MembershipTier[]>([]);
  const [readerMembers, setReaderMembers] = React.useState<
    PublicationMemberRosterItem[]
  >([]);
  const [tierName, setTierName] = React.useState("");
  const [tierSlug, setTierSlug] = React.useState("");
  const [tierKind, setTierKind] = React.useState<MembershipTierKind>("free");
  const [tierGrantsPremium, setTierGrantsPremium] = React.useState(false);
  const [tierDescription, setTierDescription] = React.useState("");
  const [isSavingTier, setIsSavingTier] = React.useState(false);

  const [compEmail, setCompEmail] = React.useState("");
  const [compTierId, setCompTierId] = React.useState("");
  const [compExpiresAt, setCompExpiresAt] = React.useState("");
  const [compNotes, setCompNotes] = React.useState("");
  const [isGrantingComp, setIsGrantingComp] = React.useState(false);

  const loadPublicationData = React.useCallback(
    async (filter: "all" | ArticleStatus) => {
      const [pubDetail, articleRows] = await Promise.all([
        getPublicationDetailApi(publicationId),
        listEditorialArticlesApi(
          publicationId,
          filter === "all" ? undefined : filter
        )
      ]);
      setDetail(pubDetail);
      setPubName(pubDetail.publication.name);
      setPubSlug(pubDetail.publication.slug);
      setPubDescription(pubDetail.publication.description ?? "");
      setArticles(articleRows);

      if (
        pubDetail.effectiveRole === "admin" ||
        pubDetail.effectiveRole === "editor"
      ) {
        const [tierRows, rosterRows] = await Promise.all([
          listPublicationTiersApi(publicationId),
          listPublicationMembershipsApi(publicationId)
        ]);
        setTiers(tierRows);
        setReaderMembers(rosterRows);
      }
    },
    [publicationId]
  );

  React.useEffect(() => {
    let active = true;
    fetchCurrentSessionApi()
      .then(async (session) => {
        if (!active) return;
        if (!session) {
          router.replace("/login");
          return;
        }
        setSessionData(session);
        await loadPublicationData(statusFilter);
        if (!active) return;
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Failed to load publication workspace."
        );
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [router, loadPublicationData, statusFilter]);

  async function handleCreateArticle(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsCreatingArticle(true);

    try {
      const created = await createEditorialArticleApi(
        sessionData.csrfToken,
        publicationId,
        {
          title: newTitle,
          ...(newSlug.trim() ? { slug: newSlug.trim() } : {}),
          visibility: newVisibility
        }
      );
      router.push(
        `/dashboard/publications/${publicationId}/articles/${created.id}`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to create article."
      );
      setIsCreatingArticle(false);
    }
  }

  async function handlePublish(articleId: string) {
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await publishEditorialArticleApi(
        sessionData.csrfToken,
        publicationId,
        articleId
      );
      await loadPublicationData(statusFilter);
      setStatusMessage("Article published.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to publish article."
      );
    }
  }

  async function handleUnpublish(articleId: string) {
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await unpublishEditorialArticleApi(
        sessionData.csrfToken,
        publicationId,
        articleId
      );
      await loadPublicationData(statusFilter);
      setStatusMessage("Article unpublished.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to unpublish article."
      );
    }
  }

  async function handleDeleteArticle(articleId: string) {
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await deleteEditorialArticleApi(
        sessionData.csrfToken,
        publicationId,
        articleId
      );
      await loadPublicationData(statusFilter);
      setStatusMessage("Article deleted.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to delete article."
      );
    }
  }

  async function handleSavePublication(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSavingPub(true);

    try {
      await updatePublicationApi(sessionData.csrfToken, publicationId, {
        name: pubName,
        slug: pubSlug,
        description: pubDescription.trim() || null
      });
      await loadPublicationData(statusFilter);
      setStatusMessage("Updated publication settings.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to update publication."
      );
    } finally {
      setIsSavingPub(false);
    }
  }

  async function handleUpsertMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSavingMember(true);

    try {
      await upsertPublicationMemberApi(
        sessionData.csrfToken,
        publicationId,
        {
          email: memberEmail,
          role: memberRole
        }
      );
      setMemberEmail("");
      await loadPublicationData(statusFilter);
      setStatusMessage("Saved publication team member.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Failed to save publication member."
      );
    } finally {
      setIsSavingMember(false);
    }
  }

  async function handleRemoveMember(userId: string) {
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await removePublicationMemberApi(
        sessionData.csrfToken,
        publicationId,
        userId
      );
      await loadPublicationData(statusFilter);
      setStatusMessage("Removed publication team member.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Failed to remove publication member."
      );
    }
  }

  async function handleCreateTier(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSavingTier(true);

    try {
      await createMembershipTierApi(sessionData.csrfToken, publicationId, {
        name: tierName,
        slug: tierSlug,
        description: tierDescription.trim() || null,
        kind: tierKind,
        grantsPremiumAccess: tierGrantsPremium
      });
      setTierName("");
      setTierSlug("");
      setTierDescription("");
      setTierKind("free");
      setTierGrantsPremium(false);
      await loadPublicationData(statusFilter);
      setStatusMessage("Created membership tier.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to create membership tier."
      );
    } finally {
      setIsSavingTier(false);
    }
  }

  async function handleToggleTierActive(tier: MembershipTier) {
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await updateMembershipTierApi(
        sessionData.csrfToken,
        publicationId,
        tier.id,
        { isActive: !tier.isActive }
      );
      await loadPublicationData(statusFilter);
      setStatusMessage(
        `Tier "${tier.name}" marked ${tier.isActive ? "inactive" : "active"}.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to update membership tier."
      );
    }
  }

  async function handleDeleteTier(tierId: string) {
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await deleteMembershipTierApi(
        sessionData.csrfToken,
        publicationId,
        tierId
      );
      await loadPublicationData(statusFilter);
      setStatusMessage("Deleted membership tier.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to delete membership tier."
      );
    }
  }

  async function handleGrantComplimentary(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsGrantingComp(true);

    try {
      const expiresAtIso = compExpiresAt.trim()
        ? new Date(compExpiresAt).toISOString()
        : null;
      await grantComplimentaryMembershipApi(
        sessionData.csrfToken,
        publicationId,
        {
          email: compEmail,
          tierId: compTierId || null,
          expiresAt: expiresAtIso,
          notes: compNotes.trim() || null
        }
      );
      setCompEmail("");
      setCompTierId("");
      setCompExpiresAt("");
      setCompNotes("");
      await loadPublicationData(statusFilter);
      setStatusMessage("Granted complimentary membership.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Failed to grant complimentary membership."
      );
    } finally {
      setIsGrantingComp(false);
    }
  }

  async function handleRevokeReaderMembership(membershipId: string) {
    if (!sessionData) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await revokePublicationMembershipApi(
        sessionData.csrfToken,
        publicationId,
        membershipId
      );
      await loadPublicationData(statusFilter);
      setStatusMessage("Revoked reader membership and active entitlements.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to revoke membership."
      );
    }
  }

  if (isLoading) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12">
        <Card>
          <p className="text-sm text-slate-600">
            Loading publication workspace...
          </p>
        </Card>
      </main>
    );
  }

  if (!sessionData || !detail) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-12 space-y-4">
        <Alert variant="error" title="Unable to open publication">
          {errorMessage ?? "Publication workspace could not be loaded."}
        </Alert>
        <Link
          href="/dashboard"
          className="inline-flex items-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
        >
          Back to dashboard
        </Link>
      </main>
    );
  }

  const canAdminister = detail.effectiveRole === "admin";
  const canPublish =
    detail.effectiveRole === "admin" || detail.effectiveRole === "editor";

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Link href="/dashboard" className="hover:underline">
              Dashboard
            </Link>
            <span>/</span>
            <span>{detail.organization.name}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {detail.publication.name}
            </h1>
            <Badge>{detail.effectiveRole}</Badge>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={publicationPath(
              detail.organization.slug,
              detail.publication.slug
            )}
            className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
          >
            View public publication
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex items-center rounded-md border border-transparent bg-slate-100 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-200"
          >
            All publications
          </Link>
        </div>
      </header>

      {errorMessage ? (
        <Alert variant="error" title="Action failed">
          {errorMessage}
        </Alert>
      ) : null}

      {statusMessage ? (
        <Alert variant="success" title="Updated">
          {statusMessage}
        </Alert>
      ) : null}

      <Card className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">New Article</h2>
        <form
          onSubmit={handleCreateArticle}
          className="grid grid-cols-1 gap-3 md:grid-cols-4 md:items-end"
        >
          <Input
            label="Title"
            name="articleTitle"
            required
            placeholder="Why Open Web Publishing Matters"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
          <Input
            label="Slug (optional)"
            name="articleSlug"
            placeholder="auto-generated-from-title"
            value={newSlug}
            onChange={(e) => setNewSlug(e.target.value)}
          />
          <Select
            label="Visibility"
            name="articleVisibility"
            value={newVisibility}
            onChange={(e) =>
              setNewVisibility(e.target.value as ArticleVisibility)
            }
            options={[
              { value: "public", label: "Public" },
              { value: "members_only", label: "Members only" }
            ]}
          />
          <Button type="submit" isLoading={isCreatingArticle}>
            {isCreatingArticle ? "Creating..." : "Create draft"}
          </Button>
        </form>
      </Card>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900">
            Articles ({articles.length})
          </h2>

          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "draft", "published", "unpublished"] as const).map(
              (filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setStatusFilter(filter)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                    statusFilter === filter
                      ? "bg-slate-900 text-white"
                      : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {filter}
                </button>
              )
            )}
          </div>
        </div>

        {articles.length === 0 ? (
          <p className="text-sm text-slate-500">
            No articles match this filter yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {articles.map((article) => {
              const canDelete =
                canPublish ||
                (article.authorUserId === sessionData.user.id &&
                  article.status === "draft");

              return (
                <div
                  key={article.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/dashboard/publications/${publicationId}/articles/${article.id}`}
                        className="font-semibold text-slate-900 hover:underline"
                      >
                        {article.title}
                      </Link>
                      <Badge
                        variant={
                          article.status === "published"
                            ? "success"
                            : article.status === "unpublished"
                              ? "warning"
                              : "default"
                        }
                      >
                        {article.status}
                      </Badge>
                      <Badge
                        variant={
                          article.visibility === "members_only"
                            ? "admin"
                            : "default"
                        }
                      >
                        {article.visibility === "members_only"
                          ? "members only"
                          : "public"}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-500">
                      <code>
                        {articlePath(
                          detail.organization.slug,
                          detail.publication.slug,
                          article.slug
                        )}
                      </code>{" "}
                      &middot; Author: {article.authorEmail} &middot; Updated{" "}
                      {new Date(article.updatedAt).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/dashboard/publications/${publicationId}/articles/${article.id}`}
                      className={buttonClasses({
                        variant: "secondary",
                        size: "xs"
                      })}
                    >
                      Edit
                    </Link>

                    {article.status === "published" ? (
                      <Link
                        href={articlePath(
                          detail.organization.slug,
                          detail.publication.slug,
                          article.slug
                        )}
                        className={buttonClasses({
                          variant: "secondary",
                          size: "xs"
                        })}
                      >
                        View
                      </Link>
                    ) : null}

                    {canPublish && article.status !== "published" ? (
                      <Button
                        variant="primary"
                        size="xs"
                        onClick={() => handlePublish(article.id)}
                      >
                        Publish
                      </Button>
                    ) : null}

                    {canPublish && article.status === "published" ? (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => handleUnpublish(article.id)}
                      >
                        Unpublish
                      </Button>
                    ) : null}

                    {canDelete ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-red-600 hover:bg-red-50"
                        onClick={() => handleDeleteArticle(article.id)}
                      >
                        Delete
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {canAdminister ? (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              Publication Settings
            </h2>
            <form onSubmit={handleSavePublication} className="space-y-3">
              <Input
                label="Publication name"
                value={pubName}
                onChange={(e) => setPubName(e.target.value)}
                required
              />
              <Input
                label="Slug"
                value={pubSlug}
                onChange={(e) => setPubSlug(e.target.value)}
                required
                helperText={`Public URL path: /${detail.organization.slug}/<slug>`}
              />
              <Input
                label="Description"
                value={pubDescription}
                onChange={(e) => setPubDescription(e.target.value)}
              />
              <Button type="submit" isLoading={isSavingPub}>
                {isSavingPub ? "Saving..." : "Save settings"}
              </Button>
            </form>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              Publication Team ({detail.members.length})
            </h2>

            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {detail.members.length === 0 ? (
                <p className="p-3 text-xs text-slate-500">
                  No direct publication members yet (organization owners/admins
                  inherit admin access).
                </p>
              ) : (
                detail.members.map((member) => (
                  <div
                    key={member.userId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <div>
                      <span className="font-medium text-slate-900">
                        {member.email}
                      </span>{" "}
                      <Badge>{member.role}</Badge>
                    </div>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="text-red-600 hover:bg-red-50"
                      onClick={() => handleRemoveMember(member.userId)}
                    >
                      Remove
                    </Button>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleUpsertMember} className="space-y-3 pt-2">
              <Input
                label="Team member email"
                type="email"
                required
                placeholder="writer@example.com"
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
              />
              <Select
                label="Role"
                value={memberRole}
                onChange={(e) =>
                  setMemberRole(e.target.value as PublicationRole)
                }
                options={[
                  { value: "author", label: "Author" },
                  { value: "editor", label: "Editor" },
                  { value: "admin", label: "Admin" }
                ]}
              />
              <Button type="submit" isLoading={isSavingMember}>
                {isSavingMember ? "Saving..." : "Add / Update member"}
              </Button>
            </form>
          </Card>
        </section>
      ) : null}

      {canPublish ? (
        <section className="space-y-6">
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Membership Tiers ({tiers.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Define free or paid tiers and whether free membership grants
                  access to members-only posts.
                </p>
              </div>
            </div>

            {tiers.length === 0 ? (
              <p className="text-sm text-slate-500">
                No tiers configured yet. Readers can still join for free by
                default.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {tiers.map((tier) => (
                  <div
                    key={tier.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {tier.name}
                        </span>
                        <Badge>{tier.kind}</Badge>
                        {tier.grantsPremiumAccess ? (
                          <Badge variant="admin">Grants members-only access</Badge>
                        ) : null}
                        <Badge variant={tier.isActive ? "success" : "warning"}>
                          {tier.isActive ? "active" : "inactive"}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-500">
                        Slug: <code>{tier.slug}</code>
                        {tier.description ? ` · ${tier.description}` : ""}
                      </p>
                    </div>

                    {canAdminister ? (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => handleToggleTierActive(tier)}
                        >
                          {tier.isActive ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-red-600 hover:bg-red-50"
                          onClick={() => handleDeleteTier(tier.id)}
                        >
                          Delete
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            {canAdminister ? (
              <form
                onSubmit={handleCreateTier}
                className="space-y-3 border-t border-slate-200 pt-4"
              >
                <h3 className="text-sm font-semibold text-slate-900">
                  Create Membership Tier
                </h3>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <Input
                    label="Tier name"
                    required
                    placeholder="Supporter"
                    value={tierName}
                    onChange={(e) => setTierName(e.target.value)}
                  />
                  <Input
                    label="Tier slug"
                    required
                    placeholder="supporter"
                    value={tierSlug}
                    onChange={(e) => setTierSlug(e.target.value)}
                  />
                  <Select
                    label="Kind"
                    value={tierKind}
                    onChange={(e) =>
                      setTierKind(e.target.value as MembershipTierKind)
                    }
                    options={[
                      { value: "free", label: "Free" },
                      { value: "paid", label: "Paid" }
                    ]}
                  />
                </div>
                <Input
                  label="Description (optional)"
                  placeholder="Access to subscriber-only dispatches and archives."
                  value={tierDescription}
                  onChange={(e) => setTierDescription(e.target.value)}
                />
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={tierGrantsPremium}
                    onChange={(e) => setTierGrantsPremium(e.target.checked)}
                    className="h-4 w-4 rounded-sm border-slate-300"
                  />
                  Grants access to members-only articles
                </label>
                <Button type="submit" isLoading={isSavingTier}>
                  {isSavingTier ? "Creating tier..." : "Create tier"}
                </Button>
              </form>
            ) : null}
          </Card>

          <Card className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Reader Memberships &amp; Complimentary Access (
                {readerMembers.length})
              </h2>
              <p className="text-xs text-slate-500">
                Private publication subscriber roster and complimentary access
                grants. Never exposed publicly.
              </p>
            </div>

            {canAdminister ? (
              <form
                onSubmit={handleGrantComplimentary}
                className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
              >
                <h3 className="text-sm font-semibold text-slate-900">
                  Grant Complimentary Access
                </h3>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <Input
                    label="Reader email"
                    type="email"
                    required
                    placeholder="reader@example.com"
                    value={compEmail}
                    onChange={(e) => setCompEmail(e.target.value)}
                  />
                  <Select
                    label="Tier (optional)"
                    value={compTierId}
                    onChange={(e) => setCompTierId(e.target.value)}
                    options={[
                      { value: "", label: "No specific tier" },
                      ...tiers.map((t) => ({
                        value: t.id,
                        label: `${t.name} (${t.kind})`
                      }))
                    ]}
                  />
                  <Input
                    label="Expires at (optional)"
                    type="datetime-local"
                    value={compExpiresAt}
                    onChange={(e) => setCompExpiresAt(e.target.value)}
                    helperText="Leave blank for indefinite complimentary access."
                  />
                </div>
                <Input
                  label="Internal notes (optional)"
                  placeholder="Press pass / contributor grant"
                  value={compNotes}
                  onChange={(e) => setCompNotes(e.target.value)}
                />
                <Button type="submit" isLoading={isGrantingComp}>
                  {isGrantingComp
                    ? "Granting..."
                    : "Grant complimentary access"}
                </Button>
              </form>
            ) : null}

            {readerMembers.length === 0 ? (
              <p className="text-sm text-slate-500">
                No reader memberships yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {readerMembers.map((member) => (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-sm"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-slate-900">
                          {member.email}
                        </span>
                        <Badge>{member.kind}</Badge>
                        <Badge
                          variant={
                            member.effectiveStatus === "active"
                              ? "success"
                              : member.effectiveStatus === "expired"
                                ? "warning"
                                : "default"
                          }
                        >
                          {member.effectiveStatus}
                        </Badge>
                        {member.hasPremiumEntitlement ? (
                          <Badge variant="admin">Premium entitled</Badge>
                        ) : null}
                      </div>
                      <p className="text-xs text-slate-500">
                        {member.tierName ? `Tier: ${member.tierName} · ` : ""}
                        Joined {new Date(member.startedAt).toLocaleDateString()}
                        {member.entitlementExpiresAt
                          ? ` · Entitlement expires ${new Date(member.entitlementExpiresAt).toLocaleString()}`
                          : ""}
                        {member.notes ? ` · Note: ${member.notes}` : ""}
                      </p>
                    </div>

                    {canAdminister &&
                    (member.effectiveStatus === "active" ||
                      member.hasPremiumEntitlement) ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-red-600 hover:bg-red-50"
                        onClick={() => handleRevokeReaderMembership(member.id)}
                      >
                        Revoke
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </section>
      ) : null}
    </main>
  );
}
