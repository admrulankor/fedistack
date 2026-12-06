DROP INDEX "publications_slug_unique_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "publications_org_slug_unique_idx" ON "publications" USING btree ("organization_id","slug");