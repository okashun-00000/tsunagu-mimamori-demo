begin;

alter table public.family_conversation_context
  add column if not exists context_kind text not null default 'conversation_priority';

alter table public.family_conversation_context
  drop constraint if exists family_conversation_context_kind_check;

alter table public.family_conversation_context
  add constraint family_conversation_context_kind_check
  check (context_kind in ('conversation_priority', 'family_message'));

alter table public.family_conversation_context
  alter column context_kind set default 'family_message';

alter table public.family_conversation_context
  alter column priority set default 100;

create index if not exists family_conversation_context_family_message_idx
  on public.family_conversation_context (
    family_id,
    person_id,
    priority desc,
    created_at desc
  )
  where status = 'active' and context_kind = 'family_message';

create or replace function public.get_demo_priority_family_message(
  target_family_id uuid,
  target_person_id uuid
)
returns table (content text)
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
  select context.content
  from public.family_conversation_context context
  where context.family_id = target_family_id
    and context.person_id = target_person_id
    and context.status = 'active'
    and context.context_kind = 'family_message'
    and (context.expires_at is null or context.expires_at > now())
  order by context.priority desc, context.created_at desc
  limit 1;
end;
$$;

revoke execute on function public.get_demo_priority_family_message(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.get_demo_priority_family_message(uuid, uuid)
  to service_role;

comment on column public.family_conversation_context.context_kind is
  'Distinguishes family-authored messages from system-generated conversation priorities.';

insert into public.family_conversation_context (
  id,
  family_id,
  person_id,
  content,
  status,
  usage_mode,
  priority,
  context_kind,
  expires_at,
  last_discussed_at,
  created_at,
  updated_at
)
values (
  '44000000-0000-4000-8000-000000000102',
  '10000000-0000-4000-8000-000000000102',
  '30000000-0000-4000-8000-000000000102',
  '娘の由美さんから、明日の午後3時ごろ電話するねと伝えてください',
  'active',
  'one_time',
  100,
  'family_message',
  null,
  null,
  now(),
  now()
)
on conflict (id) do update set
  content = excluded.content,
  status = excluded.status,
  usage_mode = excluded.usage_mode,
  priority = excluded.priority,
  context_kind = excluded.context_kind,
  expires_at = excluded.expires_at,
  last_discussed_at = excluded.last_discussed_at,
  updated_at = now();

commit;
