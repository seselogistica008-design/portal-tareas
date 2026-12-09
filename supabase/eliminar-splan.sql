-- Elimina todo lo que Splan guardaba en la base de datos.
-- Ejecutar una vez en el SQL Editor de Supabase.
--
-- Después, en Supabase:
--   1. Borra la Edge Function splan-intake.
--   2. Borra el secreto SPLAN_INTAKE_SECRET de Edge Functions → Secrets.
--   3. Si tienes un flujo de Power Automate para Splan, desactívalo o bórralo.

begin;

drop table if exists public.splan_visits cascade;

-- Quita también los enlaces al portal de visitantes de Splan.
delete from public.resources
where lower(url) like '%splan%'
   or lower(title) like '%splan%';

notify pgrst, 'reload schema';

commit;
