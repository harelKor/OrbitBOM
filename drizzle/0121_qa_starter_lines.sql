-- Starter QA checklist lines for every kind of part (Harel, 2026-12-19: "keep it simple"). Added
-- after the team's own lines; a line whose text is already on the list is left out, so lines the
-- team wrote or edited stay as they are. Edited on Settings → QA checklists like any other.
INSERT INTO "qa_checklist_items" ("text", "measure", "rule", "position")
SELECT v.text, v.measure, v.rule::jsonb, (SELECT coalesce(max("position"), -1) FROM "qa_checklist_items") + v.n
FROM (VALUES
  (1, 'Every feature from the CAD is there', false, '{"type":"made"}'),
  (2, 'No burrs or sharp edges', false, '{"type":"made"}'),
  (3, 'Holes in the right places and fit their screws / bearings', false, '{"type":"made","machines":["laser","cnc","hadasas","zivudim","beth-el","manual-mill"]}'),
  (4, 'Plate thickness', true, '{"type":"made","categories":["aluminum-plates","polycarbonate","wood-composites"]}'),
  (5, 'No cracks around the holes', false, '{"type":"made","categories":["polycarbonate"]}'),
  (6, 'Length', true, '{"type":"made","categories":["square-tubes","round-tubes","shafts"]}'),
  (7, 'Ends cut square', false, '{"type":"made","categories":["square-tubes","round-tubes","shafts"]}'),
  (8, 'Holes line up through both walls', false, '{"type":"made","categories":["square-tubes","round-tubes"]}'),
  (9, 'Slides into its bearings and gears', false, '{"type":"made","categories":["shafts"]}'),
  (10, 'Turned diameter', true, '{"type":"made","machines":["lathe"]}'),
  (11, 'Bend angles and flange lengths match the drawing', false, '{"type":"made","machines":["bending"]}'),
  (12, 'Screw heads sit flush in the countersinks', false, '{"type":"made","machines":["countersunk"]}'),
  (13, 'No warping or layer splits', false, '{"type":"made","machines":["3d-pcbway","3d-bambu","3d-markforged","3d-h2d","3d-aran"]}'),
  (14, 'Supports fully removed', false, '{"type":"made","machines":["3d-pcbway","3d-bambu","3d-markforged","3d-h2d","3d-aran"]}'),
  (15, 'Holes and slots fit their parts', false, '{"type":"made","machines":["3d-pcbway","3d-bambu","3d-markforged","3d-h2d","3d-aran"]}'),
  (16, 'Right item and amount arrived', false, '{"type":"cots"}'),
  (17, 'Not damaged', false, '{"type":"cots"}'),
  (18, 'Spins freely', false, '{"type":"cots","categories":["bearings","wheels","gearboxes"]}'),
  (19, 'Right tooth count and bore', false, '{"type":"cots","categories":["gears","pulleys","sprockets"]}'),
  (20, 'Right length and width', false, '{"type":"cots","categories":["belts"]}'),
  (21, 'Powers on and works', false, '{"type":"cots","groups":["electrical"]}')
) AS v(n, text, measure, rule)
WHERE NOT EXISTS (SELECT 1 FROM "qa_checklist_items" q WHERE q."text" = v.text)
ORDER BY v.n;
