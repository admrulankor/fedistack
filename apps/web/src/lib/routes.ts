export function publicationPath(publicationSlug: string): string {
  return `/${publicationSlug}`;
}

export function articlePath(
  publicationSlug: string,
  articleSlug: string
): string {
  return `/${publicationSlug}/p/${articleSlug}`;
}
