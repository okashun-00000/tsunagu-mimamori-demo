begin;

alter table public.family_conversation_context
  add column if not exists priority smallint not null default 50;

alter table public.family_conversation_context
  drop constraint if exists family_conversation_context_priority_check;

alter table public.family_conversation_context
  add constraint family_conversation_context_priority_check
  check (priority between 0 and 100);

create index if not exists family_conversation_context_priority_idx
  on public.family_conversation_context (
    family_id,
    person_id,
    priority desc,
    last_discussed_at asc nulls first,
    created_at desc
  )
  where status = 'active';

create or replace function public.list_active_family_conversation_context(
  target_auth_user_id uuid
)
returns table (
  id uuid,
  content text,
  status text,
  usage_mode text,
  expires_at timestamptz,
  last_discussed_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  latest_response_summary text,
  latest_response_conversation_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  resolved_family_id uuid;
  resolved_person_id uuid;
begin
  select target.family_id, target.person_id
  into resolved_family_id, resolved_person_id
  from public.resolve_family_home_target(target_auth_user_id) target;

  if resolved_family_id is null or resolved_person_id is null then
    raise exception using errcode = 'P0001', message = 'family_account_not_found';
  end if;

  return query
  select
    context.id,
    context.content,
    context.status,
    context.usage_mode,
    context.expires_at,
    context.last_discussed_at,
    context.created_at,
    context.updated_at,
    latest_interaction.summary,
    latest_interaction.conversation_at
  from public.family_conversation_context context
  left join lateral (
    select interaction.summary, interaction.conversation_at
    from public.family_context_interactions interaction
    where interaction.family_id = resolved_family_id
      and interaction.person_id = resolved_person_id
      and interaction.context_id = context.id
      and interaction.discussed
      and interaction.user_response_observed
      and interaction.family_shareable
    order by interaction.conversation_at desc, interaction.created_at desc
    limit 1
  ) latest_interaction on true
  where context.family_id = resolved_family_id
    and context.person_id = resolved_person_id
    and context.status = 'active'
    and (context.expires_at is null or context.expires_at > now())
  order by context.priority desc,
    context.last_discussed_at asc nulls first,
    context.created_at desc
  limit 5;
end;
$$;

create or replace function public.list_active_family_conversation_context_for_subject(
  target_family_id uuid,
  target_person_id uuid
)
returns table (
  id uuid,
  content text,
  status text,
  usage_mode text,
  expires_at timestamptz,
  last_discussed_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.person
    where person.id = target_person_id
      and person.family_id = target_family_id
  ) then
    raise exception using errcode = 'P0001', message = 'family_person_not_found';
  end if;

  return query
  select
    context.id,
    context.content,
    context.status,
    context.usage_mode,
    context.expires_at,
    context.last_discussed_at
  from public.family_conversation_context context
  where context.family_id = target_family_id
    and context.person_id = target_person_id
    and context.status = 'active'
    and (context.expires_at is null or context.expires_at > now())
  order by context.priority desc,
    context.last_discussed_at asc nulls first,
    context.created_at desc
  limit 5;
end;
$$;

insert into public.family_conversation_context (
  id,
  family_id,
  person_id,
  content,
  status,
  usage_mode,
  priority,
  expires_at,
  last_discussed_at,
  created_at,
  updated_at
)
values
  ('41000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000101', '週末に公園へ行けたかを聞き、膝の違和感が残っていないか自然に確認する', 'active', 'ongoing', 100, null, null, '2026-09-05 01:00:00+00', now()),
  ('42000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000101', '娘から届いた写真について、どんな写真だったか聞く', 'active', 'one_time', 60, null, null, '2026-09-05 00:59:00+00', now()),
  ('43000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000101', '庭の花と水やりの様子を聞く', 'active', 'ongoing', 20, null, null, '2026-09-05 00:58:00+00', now()),
  ('41000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000102', '食欲低下とだるさが今日も続いているか、まず負担なく確認する', 'active', 'ongoing', 100, null, null, '2026-09-05 01:00:00+00', now()),
  ('42000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000102', '昨夜の眠りと今朝の食事について聞く', 'active', 'ongoing', 60, null, null, '2026-09-05 00:59:00+00', now()),
  ('43000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000102', '最近見た将棋番組について話す', 'active', 'one_time', 20, null, null, '2026-09-05 00:58:00+00', now()),
  ('41000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000103', '頭の重さがぶり返していないか、体調が普段通りか自然に確認する', 'active', 'ongoing', 100, null, null, '2026-09-05 01:00:00+00', now()),
  ('42000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000103', '来週の友人との約束で楽しみにしていることを聞く', 'active', 'one_time', 60, null, null, '2026-09-05 00:59:00+00', now()),
  ('43000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000103', '最近作った魚料理について話す', 'active', 'one_time', 20, null, null, '2026-09-05 00:58:00+00', now())
on conflict (id) do update set
  family_id = excluded.family_id,
  person_id = excluded.person_id,
  content = excluded.content,
  status = excluded.status,
  usage_mode = excluded.usage_mode,
  priority = excluded.priority,
  expires_at = excluded.expires_at,
  last_discussed_at = excluded.last_discussed_at,
  updated_at = now();

commit;
