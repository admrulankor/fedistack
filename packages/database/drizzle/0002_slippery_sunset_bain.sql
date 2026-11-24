CREATE TYPE "public"."entitlement_scope" AS ENUM('premium_articles');--> statement-breakpoint
CREATE TYPE "public"."entitlement_source" AS ENUM('complimentary_grant', 'free_membership', 'verified_billing');--> statement-breakpoint
CREATE TYPE "public"."membership_tier_kind" AS ENUM('free', 'paid');--> statement-breakpoint
CREATE TYPE "public"."reader_membership_kind" AS ENUM('free', 'complimentary', 'paid');--> statement-breakpoint
CREATE TYPE "public"."reader_membership_status" AS ENUM('active', 'canceled', 'expired');--> statement-breakpoint
CREATE TABLE "content_entitlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publication_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"membership_id" uuid,
	"scope" "entitlement_scope" DEFAULT 'premium_articles' NOT NULL,
	"source" "entitlement_source" NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"granted_by_user_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "membership_tiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publication_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"kind" "membership_tier_kind" DEFAULT 'free' NOT NULL,
	"grants_premium_access" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reader_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publication_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"tier_id" uuid,
	"kind" "reader_membership_kind" DEFAULT 'free' NOT NULL,
	"status" "reader_membership_status" DEFAULT 'active' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"current_period_ends_at" timestamp with time zone,
	"canceled_at" timestamp with time zone,
	"granted_by_user_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_entitlements" ADD CONSTRAINT "content_entitlements_publication_id_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_entitlements" ADD CONSTRAINT "content_entitlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_entitlements" ADD CONSTRAINT "content_entitlements_membership_id_reader_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."reader_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_entitlements" ADD CONSTRAINT "content_entitlements_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_tiers" ADD CONSTRAINT "membership_tiers_publication_id_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reader_memberships" ADD CONSTRAINT "reader_memberships_publication_id_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reader_memberships" ADD CONSTRAINT "reader_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reader_memberships" ADD CONSTRAINT "reader_memberships_tier_id_membership_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."membership_tiers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reader_memberships" ADD CONSTRAINT "reader_memberships_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_entitlements_pub_user_scope_idx" ON "content_entitlements" USING btree ("publication_id","user_id","scope");--> statement-breakpoint
CREATE INDEX "content_entitlements_user_id_idx" ON "content_entitlements" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "content_entitlements_membership_id_idx" ON "content_entitlements" USING btree ("membership_id");--> statement-breakpoint
CREATE UNIQUE INDEX "membership_tiers_pub_slug_unique_idx" ON "membership_tiers" USING btree ("publication_id","slug");--> statement-breakpoint
CREATE INDEX "membership_tiers_publication_id_idx" ON "membership_tiers" USING btree ("publication_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reader_memberships_pub_user_unique_idx" ON "reader_memberships" USING btree ("publication_id","user_id");--> statement-breakpoint
CREATE INDEX "reader_memberships_user_id_idx" ON "reader_memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "reader_memberships_pub_status_idx" ON "reader_memberships" USING btree ("publication_id","status");