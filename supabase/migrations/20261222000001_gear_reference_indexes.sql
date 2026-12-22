-- Deleting an inventory_items row cascades to every table that references it,
-- and Postgres scans a referencing table in full when its gear_id has no index.
-- ship_implants references gear by its primary key, so it needs none here.
CREATE INDEX IF NOT EXISTS ship_equipment_gear_id_idx
  ON public.ship_equipment (gear_id);
CREATE INDEX IF NOT EXISTS loadout_equipment_gear_id_idx
  ON public.loadout_equipment (gear_id);
CREATE INDEX IF NOT EXISTS team_loadout_equipment_gear_id_idx
  ON public.team_loadout_equipment (gear_id);
