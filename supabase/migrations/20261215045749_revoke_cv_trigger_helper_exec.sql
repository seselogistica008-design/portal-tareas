-- Revoca la ejecución directa de funciones auxiliares usadas exclusivamente como triggers.
-- Las llamadas de triggers siguen funcionando; no deben exponerse como RPC públicas.
revoke all on function public.cv_guard_hr_candidate_merge() from public, anon, authenticated, service_role;
revoke all on function public.cv_guard_document_candidate_state() from public, anon, authenticated, service_role;
revoke all on function public.cv_guard_hr_candidate_delete() from public, anon, authenticated, service_role;
revoke all on function public.cv_guard_merge_event_delete() from public, anon, authenticated, service_role;
revoke all on function public.cv_assert_candidate_merge_consistency() from public, anon, authenticated, service_role;
