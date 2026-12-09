-- ============================================================
-- Almacenamiento para la sección "Indicadores" (PowerPoint).
-- Corre esto UNA vez en el SQL Editor de Supabase.
-- ============================================================

-- 1) Bucket público 'indicadores' (lectura pública para que el visor de Office lo abra).
insert into storage.buckets (id, name, public)
values ('indicadores', 'indicadores', true)
on conflict (id) do update set public = true;

-- 2) Permisos para el rol anon SOLO en este bucket (leer, subir y reemplazar).
--    (El botón de subir solo lo ve el súper admin en la app.)
drop policy if exists "ind_select" on storage.objects;
drop policy if exists "ind_insert" on storage.objects;
drop policy if exists "ind_update" on storage.objects;

create policy "ind_select" on storage.objects
  for select to anon using (bucket_id = 'indicadores');

create policy "ind_insert" on storage.objects
  for insert to anon with check (bucket_id = 'indicadores');

create policy "ind_update" on storage.objects
  for update to anon using (bucket_id = 'indicadores') with check (bucket_id = 'indicadores');
