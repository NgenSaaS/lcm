-- Restore the previous defaults. Rows still on the untouched Harbour default go back
-- to FreightDesk light; rows saved with other values are left alone.
ALTER TABLE appearance_settings ALTER COLUMN theme_id SET DEFAULT 'freightDesk';
ALTER TABLE appearance_settings ALTER COLUMN color_mode SET DEFAULT 'light';

UPDATE appearance_settings
SET theme_id = 'freightDesk', color_mode = 'light', updated_at = now()
WHERE theme_id = 'harbour'
  AND color_mode = 'dark'
  AND font_pair_id IS NULL
  AND primary_override IS NULL;
