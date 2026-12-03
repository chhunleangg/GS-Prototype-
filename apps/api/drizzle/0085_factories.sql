CREATE TABLE IF NOT EXISTS "factories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "quotation_rates" ADD COLUMN "factory_id" uuid;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "factories" ADD CONSTRAINT "factories_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "factories_client_idx" ON "factories" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "factories_name_unique" ON "factories" USING btree (lower("name"));--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "quotation_rates" ADD CONSTRAINT "quotation_rates_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- The first factories: Sportline's own (Bati, Takeo) and VFL's (Porsenchey, Phnom Penh), which
-- Sportline shipments are also trucked to. Skipped where the client isn't there.
INSERT INTO "factories" ("client_id", "name", "address", "sort_order")
SELECT c.id, f.name, c.address, f.sort_order
  FROM (VALUES ('SAK', 'SPORTLINE – Bati, Takeo', 1),
               ('VFL', 'VFL – Porsenchey, Phnom Penh', 1)) AS f(code, name, sort_order)
  JOIN "clients" c ON c.code = f.code
ON CONFLICT DO NOTHING;
