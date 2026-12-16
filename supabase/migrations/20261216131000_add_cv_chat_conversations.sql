-- Conversaciones persistentes y aisladas por CV.
-- Las escrituras pasan exclusivamente por la Edge Function cv-chat.
-- Al reemplazar un documento se conserva la conversación histórica; al eliminar
-- explícitamente un CV, cv-delete purga también su conversación y turnos.

create table if not exists public.cv_conversations (
  id uuid primary key default gen_random_uuid(),
  document_id uuid unique references public.cv_documents(id) on delete set null,
  candidate_id uuid references public.hr_candidates(id) on delete set null,
  source_document_name text not null,
  created_by uuid references public.profiles(id) on delete set null,
  last_turn integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cv_conversations_source_name_check
    check (char_length(btrim(source_document_name)) between 1 and 255),
  constraint cv_conversations_last_turn_check
    check (last_turn >= 0)
);

create unique index if not exists cv_conversations_document_unique_idx
  on public.cv_conversations(document_id)
  where document_id is not null;

create index if not exists cv_conversations_candidate_idx
  on public.cv_conversations(candidate_id, created_at desc);

drop trigger if exists cv_conversations_updated_at on public.cv_conversations;
create trigger cv_conversations_updated_at
  before update on public.cv_conversations
  for each row execute function public.set_updated_at();

create table if not exists public.cv_chat_turns (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.cv_conversations(id) on delete cascade,
  turn_number integer not null,
  user_message text not null,
  assistant_message text not null,
  model text not null,
  tokens_in integer not null default 0,
  tokens_out integer not null default 0,
  created_at timestamptz not null default now(),
  constraint cv_chat_turns_number_check check (turn_number > 0),
  constraint cv_chat_turns_user_message_check
    check (char_length(btrim(user_message)) between 1 and 4000),
  constraint cv_chat_turns_assistant_message_check
    check (char_length(btrim(assistant_message)) between 1 and 20000),
  constraint cv_chat_turns_model_check
    check (char_length(btrim(model)) between 1 and 120),
  constraint cv_chat_turns_tokens_check
    check (tokens_in >= 0 and tokens_out >= 0),
  constraint cv_chat_turns_conversation_turn_unique
    unique (conversation_id, turn_number)
);

create index if not exists cv_chat_turns_conversation_idx
  on public.cv_chat_turns(conversation_id, turn_number);

alter table public.cv_conversations enable row level security;
alter table public.cv_chat_turns enable row level security;

drop policy if exists "cv_conversations_select_hr" on public.cv_conversations;
create policy "cv_conversations_select_hr"
  on public.cv_conversations
  for select
  to authenticated
  using (public.is_cv_hr_viewer());

drop policy if exists "cv_chat_turns_select_hr" on public.cv_chat_turns;
create policy "cv_chat_turns_select_hr"
  on public.cv_chat_turns
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.cv_conversations c
      where c.id = cv_chat_turns.conversation_id
        and public.is_cv_hr_viewer()
    )
  );

revoke all on public.cv_conversations from public, anon, authenticated;
revoke all on public.cv_chat_turns from public, anon, authenticated;
grant select on public.cv_conversations to authenticated;
grant select on public.cv_chat_turns to authenticated;
grant select, insert, update, delete on public.cv_conversations to service_role;
grant select, insert, update, delete on public.cv_chat_turns to service_role;

comment on table public.cv_conversations is
  'Una conversación persistente por CV. Al reemplazar el documento conserva el historial y document_id pasa a NULL.';
comment on table public.cv_chat_turns is
  'Turnos inmutables de conversación CV; cada fila contiene el mensaje de RH y la respuesta del asistente.';
comment on column public.cv_chat_turns.user_message is
  'Mensaje enviado por RH. El primer turno contiene el prompt fijo y el CV se adjunta desde Storage en la Edge Function.';
comment on column public.cv_chat_turns.assistant_message is
  'Respuesta del asistente restringido al CV asociado. Contiene información personal y solo es visible para RH.';
