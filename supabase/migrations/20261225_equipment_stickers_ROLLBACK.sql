-- undo 20261225_equipment_stickers.sql (put the previous Equipment.jsx back first)
drop function if exists public.equipment_card(text);
alter table public.equipment drop column if exists name_en, drop column if exists sticker_name, drop column if exists sticker_note, drop column if exists has_sticker;
