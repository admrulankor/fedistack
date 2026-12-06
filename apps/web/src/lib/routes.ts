export function organizationPath(organizationSlug: string): string {
  return `/${organizationSlug}`;
}

export function publicationPath(
  organizationSlug: string,
  publicationSlug: string
): string {
  return `/${organizationSlug}/${publicationSlug}`;
}

export function articlePath(
  organizationSlug: string,
  publicationSlug: string,
  articleSlug: string
): string {
  return `/${organizationSlug}/${publicationSlug}/p/${articleSlug}`;
}
