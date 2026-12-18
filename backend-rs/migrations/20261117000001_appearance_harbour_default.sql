-- Harbour (navy) becomes the default workspace look (owner decision, 2026-11-17).
--
-- Until this release PUT /api/settings/appearance did not store the submitted values
-- (it only created a row with the column defaults), so every existing row still holds
-- the old defaults. Rows that are exactly the untouched old default are moved to
-- Harbour navy; any row that differs in any field is left alone.
ALTER TABLE appearance_settings ALTER COLUMN theme_id SET DEFAULT 'harbour';
ALTER TABLE appearance_settings ALTER COLUMN color_mode SET DEFAULT 'dark';

UPDATE appearance_settings
SET theme_id = 'harbour', color_mode = 'dark', updated_at = now()
WHERE theme_id = 'freightDesk'
  AND color_mode = 'light'
  AND font_pair_id IS NULL
  AND primary_override IS NULL;
