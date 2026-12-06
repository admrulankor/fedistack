"use client";

import {
  Alert,
  Badge,
  Button,
  buttonClasses,
  Card,
  Input,
  Select,
  Textarea
} from "@fedistack/ui";
import type { Editor } from "@tiptap/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import * as React from "react";
import {
  type ArticleVisibility,
  deleteEditorialArticleApi,
  type EditorialArticleDetail,
  fetchCurrentSessionApi,
  getEditorialArticleApi,
  getPublicationDetailApi,
  type PublicationDetail,
  publishEditorialArticleApi,
  type SessionPayload,
  unpublishEditorialArticleApi,
  updateEditorialArticleApi
} from "@/lib/api-client";
import {
  type ArticleBlockNode,
  type ArticleDocument,
  type ArticleInlineNode,
  countDocumentWords
} from "@/lib/article-document";
import { articlePath } from "@/lib/routes";

const ArticleEditor = dynamic(
  () => import("@/components/article-editor").then((mod) => mod.ArticleEditor),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-[440px] rounded-xl border border-slate-200 bg-slate-50/50 p-6 text-sm text-slate-500">
        Loading editor...
      </div>
    )
  }
);

function AutoResizeTextarea({
  value,
  onChange,
  onEnterNext,
  disabled,
  placeholder,
  className,
  ariaLabel,
  inputRef
}: {
  value: string;
  onChange: (next: string) => void;
  onEnterNext?: () => void;
  disabled?: boolean;
  placeholder: string;
  className: string;
  ariaLabel: string;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const internalRef = React.useRef<HTMLTextAreaElement | null>(null);
  const resolvedRef = inputRef ?? internalRef;

  React.useLayoutEffect(() => {
    const el = resolvedRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [value, resolvedRef]);

  return (
    <textarea
      ref={resolvedRef}
      rows={1}
      disabled={disabled}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          onEnterNext?.();
        }
      }}
      className={`block w-full resize-none overflow-hidden border-0 bg-transparent p-0 focus:outline-none focus:ring-0 disabled:cursor-default ${className}`}
    />
  );
}

function renderPreviewInlineNodes(
  nodes: ArticleInlineNode[] | undefined,
  keyPrefix: string
): React.ReactNode {
  if (!nodes || nodes.length === 0) {
    return null;
  }

  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.type === "hardBreak") {
      return <br key={key} />;
    }

    let content: React.ReactNode = node.text;
    if (node.marks) {
      for (const mark of node.marks) {
        switch (mark.type) {
          case "bold":
            content = <strong>{content}</strong>;
            break;
          case "italic":
            content = <em>{content}</em>;
            break;
          case "strike":
            content = <s>{content}</s>;
            break;
          case "code":
            content = <code>{content}</code>;
            break;
          case "link":
            content = (
              <a
                href={mark.attrs.href}
                target={mark.attrs.target ?? undefined}
                rel="noopener noreferrer"
              >
                {content}
              </a>
            );
            break;
        }
      }
    }

    return <React.Fragment key={key}>{content}</React.Fragment>;
  });
}

function renderPreviewBlock(block: ArticleBlockNode, key: string): React.ReactNode {
  switch (block.type) {
    case "paragraph":
      return <p key={key}>{renderPreviewInlineNodes(block.content, key)}</p>;
    case "heading": {
      const inner = renderPreviewInlineNodes(block.content, key);
      if (block.attrs.level === 1) return <h1 key={key}>{inner}</h1>;
      if (block.attrs.level === 2) return <h2 key={key}>{inner}</h2>;
      if (block.attrs.level === 3) return <h3 key={key}>{inner}</h3>;
      return <h4 key={key}>{inner}</h4>;
    }
    case "blockquote":
      return (
        <blockquote key={key}>
          {block.content.map((p, idx) => (
            <p key={`${key}-p-${idx}`}>
              {renderPreviewInlineNodes(p.content, `${key}-p-${idx}`)}
            </p>
          ))}
        </blockquote>
      );
    case "bulletList":
      return (
        <ul key={key}>
          {block.content.map((item, idx) => (
            <li key={`${key}-li-${idx}`}>
              {item.content.map((p, pIdx) => (
                <p key={`${key}-li-${idx}-p-${pIdx}`}>
                  {renderPreviewInlineNodes(
                    p.content,
                    `${key}-li-${idx}-p-${pIdx}`
                  )}
                </p>
              ))}
            </li>
          ))}
        </ul>
      );
    case "orderedList":
      return (
        <ol key={key} start={block.attrs?.start ?? 1}>
          {block.content.map((item, idx) => (
            <li key={`${key}-li-${idx}`}>
              {item.content.map((p, pIdx) => (
                <p key={`${key}-li-${idx}-p-${pIdx}`}>
                  {renderPreviewInlineNodes(
                    p.content,
                    `${key}-li-${idx}-p-${pIdx}`
                  )}
                </p>
              ))}
            </li>
          ))}
        </ol>
      );
    case "codeBlock": {
      const codeText = (block.content ?? []).map((n) => n.text).join("");
      return (
        <pre key={key}>
          <code>{codeText}</code>
        </pre>
      );
    }
    case "horizontalRule":
      return <hr key={key} />;
    case "paywallBoundary":
      return null;
  }
}

export default function EditorialArticlePage() {
  const router = useRouter();
  const params = useParams<{ publicationId: string; articleId: string }>();
  const publicationId = params.publicationId;
  const articleId = params.articleId;

  const titleInputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const subtitleInputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const editorRef = React.useRef<Editor | null>(null);

  const [sessionData, setSessionData] = React.useState<SessionPayload | null>(
    null
  );
  const [pubDetail, setPubDetail] = React.useState<PublicationDetail | null>(
    null
  );
  const [article, setArticle] = React.useState<EditorialArticleDetail | null>(
    null
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  const [title, setTitle] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [subtitle, setSubtitle] = React.useState("");
  const [excerpt, setExcerpt] = React.useState("");
  const [visibility, setVisibility] =
    React.useState<ArticleVisibility>("public");
  const [body, setBody] = React.useState<ArticleDocument>({
    type: "doc",
    content: []
  });

  const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
  const [isPreviewMode, setIsPreviewMode] = React.useState(false);
  const [previewAsVisitor, setPreviewAsVisitor] = React.useState(false);
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);

  const [isSaving, setIsSaving] = React.useState(false);
  const [isTransitioning, setIsTransitioning] = React.useState(false);

  const applyArticleState = React.useCallback(
    (loaded: EditorialArticleDetail) => {
      setArticle(loaded);
      setTitle(loaded.title);
      setSlug(loaded.slug);
      setSubtitle(loaded.subtitle ?? "");
      setExcerpt(loaded.excerpt ?? "");
      setVisibility(loaded.visibility);
      setBody(loaded.body);
    },
    []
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
        const [publication, editorialArticle] = await Promise.all([
          getPublicationDetailApi(publicationId),
          getEditorialArticleApi(publicationId, articleId)
        ]);
        if (!active) return;
        setPubDetail(publication);
        applyArticleState(editorialArticle);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to load article editor."
        );
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [router, publicationId, articleId, applyArticleState]);

  const isDirty = React.useMemo(() => {
    if (!article) return false;
    return (
      title !== article.title ||
      slug !== article.slug ||
      subtitle !== (article.subtitle ?? "") ||
      excerpt !== (article.excerpt ?? "") ||
      visibility !== article.visibility ||
      JSON.stringify(body) !== JSON.stringify(article.body)
    );
  }, [article, title, slug, subtitle, excerpt, visibility, body]);

  const saveChanges = React.useCallback(async (): Promise<EditorialArticleDetail | null> => {
    if (!sessionData) return null;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSaving(true);
    try {
      const updated = await updateEditorialArticleApi(
        sessionData.csrfToken,
        publicationId,
        articleId,
        {
          title: title.trim() || "Untitled",
          slug,
          subtitle: subtitle.trim() || null,
          excerpt: excerpt.trim() || null,
          visibility,
          body
        }
      );
      applyArticleState(updated);
      setStatusMessage("Draft saved.");
      return updated;
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to save article."
      );
      return null;
    } finally {
      setIsSaving(false);
    }
  }, [
    sessionData,
    publicationId,
    articleId,
    title,
    slug,
    subtitle,
    excerpt,
    visibility,
    body,
    applyArticleState
  ]);

  const canPublish =
    pubDetail !== null &&
    (pubDetail.effectiveRole === "admin" ||
      pubDetail.effectiveRole === "editor");
  const canEdit =
    pubDetail !== null &&
    article !== null &&
    sessionData !== null &&
    (canPublish || article.authorUserId === sessionData.user.id);
  const canDelete =
    pubDetail !== null &&
    article !== null &&
    sessionData !== null &&
    (canPublish ||
      (article.authorUserId === sessionData.user.id &&
        article.status === "draft"));

  React.useEffect(() => {
    if (!canEdit) return;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveChanges();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canEdit, saveChanges]);

  async function handlePublish() {
    if (!sessionData) return;
    setIsTransitioning(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const saved = await updateEditorialArticleApi(
        sessionData.csrfToken,
        publicationId,
        articleId,
        {
          title: title.trim() || "Untitled",
          slug,
          subtitle: subtitle.trim() || null,
          excerpt: excerpt.trim() || null,
          visibility,
          body
        }
      );
      applyArticleState(saved);
      const published = await publishEditorialArticleApi(
        sessionData.csrfToken,
        publicationId,
        articleId
      );
      applyArticleState(published);
      setStatusMessage("Article saved and published.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to publish article."
      );
    } finally {
      setIsTransitioning(false);
    }
  }

  async function handleUnpublish() {
    if (!sessionData) return;
    setIsTransitioning(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const unpublished = await unpublishEditorialArticleApi(
        sessionData.csrfToken,
        publicationId,
        articleId
      );
      applyArticleState(unpublished);
      setStatusMessage("Article unpublished.");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to unpublish article."
      );
    } finally {
      setIsTransitioning(false);
    }
  }

  async function handleDelete() {
    if (!sessionData) return;
    setIsTransitioning(true);
    setErrorMessage(null);
    try {
      await deleteEditorialArticleApi(
        sessionData.csrfToken,
        publicationId,
        articleId
      );
      router.push(`/dashboard/publications/${publicationId}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to delete article."
      );
      setIsTransitioning(false);
    }
  }

  if (isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        <Card>
          <p className="text-sm text-slate-600">Loading article editor...</p>
        </Card>
      </main>
    );
  }

  if (!sessionData || !pubDetail || !article) {
    return (
      <main className="mx-auto max-w-3xl space-y-4 px-6 py-12">
        <Alert variant="error" title="Unable to load article">
          {errorMessage ?? "The requested article could not be loaded."}
        </Alert>
        <Link
          href={`/dashboard/publications/${publicationId}`}
          className="inline-flex items-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
        >
          Back to publication
        </Link>
      </main>
    );
  }

  const stats = countDocumentWords(body);
  const authorLabel =
    article.authorDisplayName?.trim() || article.authorEmail;

  const previewBlocks = (() => {
    if (visibility === "members_only" && previewAsVisitor) {
      const boundaryIdx = body.content.findIndex(
        (node) => node.type === "paywallBoundary"
      );
      return boundaryIdx >= 0 ? body.content.slice(0, boundaryIdx) : [];
    }
    return body.content.filter((node) => node.type !== "paywallBoundary");
  })();

  return (
    <div className="min-h-screen bg-white">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={`/dashboard/publications/${publicationId}`}
              className="truncate text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              &larr; {pubDetail.publication.name}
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

            <span className="hidden text-xs text-slate-500 sm:inline">
              {isSaving
                ? "Saving..."
                : isDirty
                  ? "Unsaved changes"
                  : "Saved"}{" "}
              &middot; {stats.words} {stats.words === 1 ? "word" : "words"}
              {stats.readingMinutes > 0
                ? ` · ${stats.readingMinutes} min read`
                : ""}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant={isPreviewMode ? "primary" : "ghost"}
              size="sm"
              className="whitespace-nowrap"
              onClick={() => setIsPreviewMode((prev) => !prev)}
            >
              {isPreviewMode ? "Back to editor" : "Preview"}
            </Button>

            <Button
              variant={isSettingsOpen ? "secondary" : "ghost"}
              size="sm"
              className="whitespace-nowrap"
              onClick={() => setIsSettingsOpen((prev) => !prev)}
            >
              Settings
            </Button>

            {canEdit ? (
              <Button
                variant="secondary"
                size="sm"
                isLoading={isSaving}
                className="whitespace-nowrap"
                onClick={() => void saveChanges()}
              >
                {isSaving ? "Saving..." : "Save"}
              </Button>
            ) : null}

            {article.status === "published" ? (
              <Link
                href={articlePath(
                  pubDetail.organization.slug,
                  pubDetail.publication.slug,
                  article.slug
                )}
                className={buttonClasses({
                  variant: "secondary",
                  size: "sm",
                  className: "hidden whitespace-nowrap sm:inline-flex"
                })}
              >
                View live
              </Link>
            ) : null}

            {canPublish && article.status !== "published" ? (
              <Button
                variant="primary"
                size="sm"
                isLoading={isTransitioning}
                className="whitespace-nowrap"
                onClick={handlePublish}
              >
                Publish
              </Button>
            ) : null}

            {canPublish && article.status === "published" ? (
              <Button
                variant="secondary"
                size="sm"
                isLoading={isTransitioning}
                className="whitespace-nowrap"
                onClick={handleUnpublish}
              >
                Unpublish
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[760px] space-y-6 px-6 py-8">
        {!canEdit ? (
          <Alert variant="info">
            You have read-only access because this article belongs to another
            author.
          </Alert>
        ) : null}

        {errorMessage ? (
          <Alert variant="error" title="Action failed">
            {errorMessage}
          </Alert>
        ) : null}

        {statusMessage ? (
          <Alert variant="success" title="Saved">
            {statusMessage}
          </Alert>
        ) : null}

        {isSettingsOpen ? (
          <Card className="space-y-4 border-slate-200 bg-slate-50/70">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Post Settings
              </h2>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="URL Slug"
                name="slug"
                required
                disabled={!canEdit}
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                helperText={articlePath(
                  pubDetail.organization.slug,
                  pubDetail.publication.slug,
                  slug || "..."
                )}
              />

              <Select
                label="Audience"
                name="visibility"
                disabled={!canEdit}
                value={visibility}
                onChange={(e) =>
                  setVisibility(e.target.value as ArticleVisibility)
                }
                options={[
                  { value: "public", label: "Public — Anyone can read" },
                  {
                    value: "members_only",
                    label: "Members only — Paywalled for non-members"
                  }
                ]}
              />
            </div>

            <Textarea
              label="Excerpt"
              name="excerpt"
              rows={2}
              disabled={!canEdit}
              placeholder="Short summary shown on the publication homepage."
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
            />

            {canDelete ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
                <p className="text-xs text-slate-500">
                  Deleting removes this post permanently.
                </p>
                {confirmingDelete ? (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="danger"
                      size="sm"
                      isLoading={isTransitioning}
                      onClick={handleDelete}
                    >
                      Confirm delete
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmingDelete(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-red-600 hover:bg-red-50"
                    onClick={() => setConfirmingDelete(true)}
                  >
                    Delete post
                  </Button>
                )}
              </div>
            ) : null}
          </Card>
        ) : null}

        {isPreviewMode ? (
          <div className="space-y-6">
            {visibility === "members_only" ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                <span className="font-medium text-slate-700">
                  Previewing members-only article as:
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewAsVisitor(false)}
                    className={`rounded-md px-2.5 py-1 font-medium ${
                      !previewAsVisitor
                        ? "bg-slate-900 text-white"
                        : "bg-white text-slate-700 border border-slate-300"
                    }`}
                  >
                    Entitled member (full post)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewAsVisitor(true)}
                    className={`rounded-md px-2.5 py-1 font-medium ${
                      previewAsVisitor
                        ? "bg-slate-900 text-white"
                        : "bg-white text-slate-700 border border-slate-300"
                    }`}
                  >
                    Public visitor (paywalled)
                  </button>
                </div>
              </div>
            ) : null}

            <article className="space-y-6 rounded-xl border border-slate-200 bg-white p-8 shadow-xs">
              <header className="space-y-3 border-b border-slate-100 pb-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>{authorLabel}</span>
                  <span>&middot;</span>
                  <span>{pubDetail.publication.name}</span>
                  {visibility === "members_only" ? (
                    <Badge variant="admin">Members only</Badge>
                  ) : null}
                </div>

                <h1 className="text-3xl font-bold tracking-tight text-slate-900">
                  {title.trim() || "Untitled"}
                </h1>

                {subtitle.trim() ? (
                  <p className="text-lg text-slate-600">{subtitle}</p>
                ) : null}
              </header>

              {previewBlocks.length > 0 ? (
                <div className="fedistack-article-content">
                  {previewBlocks.map((block, index) =>
                    renderPreviewBlock(block, `reader-preview-${index}`)
                  )}
                </div>
              ) : null}

              {visibility === "members_only" && previewAsVisitor ? (
                <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-6">
                  <p className="text-base font-semibold text-amber-950">
                    This post is for members of {pubDetail.publication.name}
                  </p>
                  <p className="text-sm text-amber-900">
                    Content below your paywall divider is stripped on the server
                    for unentitled visitors.
                  </p>
                </div>
              ) : null}
            </article>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-3 border-b border-slate-100 pb-5">
              <AutoResizeTextarea
                inputRef={titleInputRef}
                value={title}
                onChange={setTitle}
                onEnterNext={() => subtitleInputRef.current?.focus()}
                disabled={!canEdit}
                placeholder="Title"
                ariaLabel="Article title"
                className="text-3xl font-bold leading-tight tracking-tight text-slate-900 placeholder:text-slate-300 sm:text-4xl"
              />

              <AutoResizeTextarea
                inputRef={subtitleInputRef}
                value={subtitle}
                onChange={setSubtitle}
                onEnterNext={() => editorRef.current?.commands.focus("start")}
                disabled={!canEdit}
                placeholder="Add a subtitle..."
                ariaLabel="Article subtitle"
                className="text-lg text-slate-600 placeholder:text-slate-300 sm:text-xl"
              />

              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500">
                <span>By {authorLabel}</span>
                <span>&middot;</span>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
                >
                  {visibility === "members_only" ? "Members only" : "Public"}
                </button>
                <span className="text-slate-400">
                  &middot;{" "}
                  {articlePath(
                    pubDetail.organization.slug,
                    pubDetail.publication.slug,
                    slug || "..."
                  )}
                </span>
              </div>
            </div>

            <ArticleEditor
              key={article.id}
              value={body}
              onChange={setBody}
              disabled={!canEdit}
              visibility={visibility}
              onSwitchToMembersOnly={() => setVisibility("members_only")}
              editorRef={editorRef}
            />
          </div>
        )}
      </main>
    </div>
  );
}
