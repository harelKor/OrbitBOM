ALTER TABLE "members" ADD COLUMN "push_choices" jsonb;--> statement-breakpoint
-- What each member switched themselves, from the old list of kinds that were on. Kinds they could pick and
-- didn't stay off; the ones added on 30 Dec follow the defaults unless the list shows they were seen.
UPDATE "members" m SET "push_choices" = (
  SELECT coalesce(jsonb_object_agg(k.kind, k.kind = ANY(m.push_kinds)), '{}'::jsonb)
  FROM (VALUES
    ('qa', m.is_admin OR m.team IS NOT DISTINCT FROM 'cad'),
    ('order', m.is_admin OR m.team IS NOT DISTINCT FROM 'cad'),
    ('late', m.is_admin OR m.team IS NOT DISTINCT FROM 'cad'),
    ('comments', m.is_mentor),
    ('arrived', m.system_id IS NOT NULL),
    ('failed', true), ('changed', true), ('lends', true), ('issues', true),
    ('onshape', m.is_admin), ('join', m.is_admin)
  ) AS k(kind, can)
  WHERE k.kind = ANY(m.push_kinds)
     OR (k.can AND (k.kind NOT IN ('changed','order','late')
                    OR cardinality(m.push_kinds) = 0
                    OR m.push_kinds && ARRAY['changed','order','late']))
) WHERE m.push_kinds IS NOT NULL;
