"use client";

import { Alert, Card } from "@fedistack/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import * as React from "react";
import {
  ApiClientError,
  fetchPublicOrganizationApi,
  type PublicOrganizationDetail
} from "@/lib/api-client";
import { organizationPath, publicationPath } from "@/lib/routes";

export default function PublicOrganizationPage() {
  const params = useParams<{ organizationSlug: string }>();
  const organizationSlug = params.organizationSlug;

  const [data, setData] = React.useState<PublicOrganizationDetail | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [notFound, setNotFound] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    fetchPublicOrganizationApi(organizationSlug)
      .then((orgData) => {
        if (!active) return;
        setData(orgData);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 404) {
          setNotFound(true);
        } else {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Failed to load organization."
          );
        }
        setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [organizationSlug]);

  if (isLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12">
        <Card>
          <p className="text-sm text-slate-600">Loading organization...</p>
        </Card>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="mx-auto max-w-3xl space-y-4 px-6 py-16">
        <Card className="space-y-4">
          <h1 className="text-2xl font-bold text-slate-900">
            Organization not found
          </h1>
          <p className="text-sm text-slate-600">
            No organization exists at{" "}
            <code>{organizationPath(organizationSlug)}</code>.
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
        <Alert variant="error" title="Error loading organization">
          {errorMessage ?? "An unexpected error occurred."}
        </Alert>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl space-y-8 px-6 py-12">
      <header className="space-y-3 border-b border-slate-200 pb-6">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <Link href="/" className="hover:underline">
            Fedistack
          </Link>
          <Link href="/dashboard" className="hover:underline">
            Publisher workspace
          </Link>
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">
          {data.organization.name}
        </h1>
        <p className="text-xs text-slate-500">
          <code>{organizationPath(data.organization.slug)}</code> &middot;{" "}
          {data.publications.length} publication(s)
        </p>
      </header>

      {data.publications.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            This organization has no publications yet.
          </p>
        </Card>
      ) : (
        <section className="space-y-4">
          {data.publications.map((pub) => (
            <Card
              key={pub.id}
              className="space-y-2 transition hover:border-slate-300"
            >
              <h2 className="text-xl font-bold text-slate-900">
                <Link
                  href={publicationPath(data.organization.slug, pub.slug)}
                  className="hover:underline"
                >
                  {pub.name}
                </Link>
              </h2>
              <p className="text-xs text-slate-500">
                <code>{publicationPath(data.organization.slug, pub.slug)}</code>
              </p>
              {pub.description ? (
                <p className="text-sm text-slate-600">{pub.description}</p>
              ) : null}
            </Card>
          ))}
        </section>
      )}
    </main>
  );
}
