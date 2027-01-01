-- Silicone tubing is bought by the length and cut to pieces like a tube, so it gets a Raw Stock
-- category of its own, counted in pieces (a Spread with four quick lengths), right after Round
-- tubes (Harel, 2026-12-30). Only where the categories are already seeded: a fresh database gets
-- them all from src/config/inventory.ts. Items stay where they are; new ones are guessed into it.
UPDATE "inventory_categories" SET "position" = "position" + 1
WHERE "position" > (SELECT "position" FROM "inventory_categories" WHERE "id" = 'round-tubes')
  AND NOT EXISTS (SELECT 1 FROM "inventory_categories" WHERE "id" = 'silicone-tubing');--> statement-breakpoint
INSERT INTO "inventory_categories" ("id", "label", "noun", "group", "sheet", "position", "image", "fields")
SELECT 'silicone-tubing', 'Silicone tubing', 'Silicone tubing', 'consumables', true, c."position" + 1, '/categories/round-tubes.png',
  '[{"id":"id","label":"ID","kind":"text","name":" {} ID"},{"id":"od","label":"OD","kind":"text","name":" {} OD"},{"id":"durometer","label":"Durometer","kind":"text"},{"id":"length","label":"Length (mm)","kind":"number","name":""}]'::jsonb
FROM "inventory_categories" c WHERE c."id" = 'round-tubes'
ON CONFLICT ("id") DO NOTHING;
