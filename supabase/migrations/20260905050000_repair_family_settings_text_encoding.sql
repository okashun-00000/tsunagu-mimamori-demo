begin;

alter table public.family_care_settings
  drop constraint if exists family_care_settings_call_frequency_check,
  drop constraint if exists family_care_settings_call_time_window_check,
  drop constraint if exists family_care_settings_no_answer_action_check;

update public.family_care_settings
set
  call_frequency = '週3回',
  call_time_window = '9:00〜11:00',
  no_answer_action = '10分後に再発信'
where call_frequency not in ('毎日', '週5回', '週3回', '週1回')
   or call_time_window not in ('9:00〜11:00', '13:00〜15:00', '17:00〜19:00')
   or no_answer_action not in ('10分後に再発信', 'その日は再発信しない', '家族へ近況として通知');

alter table public.family_care_settings
  alter column call_frequency set default '週3回',
  alter column call_time_window set default '9:00〜11:00',
  alter column no_answer_action set default '10分後に再発信',
  add constraint family_care_settings_call_frequency_check
    check (call_frequency in ('毎日', '週5回', '週3回', '週1回')),
  add constraint family_care_settings_call_time_window_check
    check (call_time_window in ('9:00〜11:00', '13:00〜15:00', '17:00〜19:00')),
  add constraint family_care_settings_no_answer_action_check
    check (no_answer_action in ('10分後に再発信', 'その日は再発信しない', '家族へ近況として通知'));

create or replace function public.update_family_settings(
  target_auth_user_id uuid,
  target_call_frequency text default null,
  target_call_time_window text default null,
  target_call_duration_minutes smallint default null,
  target_no_answer_action text default null,
  target_speaking_speed text default null,
  target_personality text default null,
  target_voice_gender text default null,
  target_general_health_share_level text default null,
  target_daily_life_share_level text default null,
  target_personal_worries_share_level text default null,
  target_family_complaints_share_level text default null,
  target_money_share_level text default null,
  target_important_safety_share_level text default null
)
returns table (
  call_frequency text,
  call_time_window text,
  call_duration_minutes smallint,
  no_answer_action text,
  speaking_speed text,
  personality text,
  voice_gender text,
  general_health_share_level text,
  daily_life_share_level text,
  personal_worries_share_level text,
  family_complaints_share_level text,
  money_share_level text,
  important_safety_share_level text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  resolved_family_id uuid;
  resolved_person_id uuid;
begin
  if target_call_frequency is not null
    and target_call_frequency not in ('毎日', '週5回', '週3回', '週1回') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_call_time_window is not null
    and target_call_time_window not in ('9:00〜11:00', '13:00〜15:00', '17:00〜19:00') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_call_duration_minutes is not null
    and target_call_duration_minutes not in (3, 5, 10) then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_no_answer_action is not null
    and target_no_answer_action not in ('10分後に再発信', 'その日は再発信しない', '家族へ近況として通知') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_speaking_speed is not null
    and target_speaking_speed not in ('slow', 'normal', 'fast') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_personality is not null
    and target_personality not in ('family_supporter', 'good_listener', 'calm_male', 'friendly_female') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_voice_gender is not null
    and target_voice_gender not in ('female', 'male') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_general_health_share_level is not null
    and target_general_health_share_level not in ('family_share', 'ai_only', 'confirm_before_share') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_daily_life_share_level is not null
    and target_daily_life_share_level not in ('family_share', 'ai_only', 'confirm_before_share') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_personal_worries_share_level is not null
    and target_personal_worries_share_level not in ('family_share', 'ai_only', 'confirm_before_share') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_family_complaints_share_level is not null
    and target_family_complaints_share_level not in ('family_share', 'ai_only', 'confirm_before_share') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_money_share_level is not null
    and target_money_share_level not in ('family_share', 'ai_only', 'confirm_before_share') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;
  if target_important_safety_share_level is not null
    and target_important_safety_share_level not in ('family_share', 'ai_only', 'confirm_before_share') then
    raise exception using errcode = 'P0001', message = 'invalid_family_settings';
  end if;

  select account.family_id, account.person_id
  into resolved_family_id, resolved_person_id
  from public.family_account account
  join public.person person
    on person.id = account.person_id
    and person.family_id = account.family_id
  where account.auth_user_id = target_auth_user_id
  for update of account;

  if resolved_family_id is null or resolved_person_id is null then
    raise exception using errcode = 'P0001', message = 'family_account_not_found';
  end if;

  insert into public.family_care_settings (person_id, family_id)
  values (resolved_person_id, resolved_family_id)
  on conflict (person_id) do nothing;

  update public.family_care_settings settings
  set
    call_frequency = coalesce(target_call_frequency, settings.call_frequency),
    call_time_window = coalesce(target_call_time_window, settings.call_time_window),
    call_duration_minutes = coalesce(target_call_duration_minutes, settings.call_duration_minutes),
    no_answer_action = coalesce(target_no_answer_action, settings.no_answer_action),
    speaking_speed = coalesce(target_speaking_speed, settings.speaking_speed),
    personality = coalesce(target_personality, settings.personality),
    voice_gender = coalesce(target_voice_gender, settings.voice_gender),
    general_health_share_level = coalesce(target_general_health_share_level, settings.general_health_share_level),
    daily_life_share_level = coalesce(target_daily_life_share_level, settings.daily_life_share_level),
    personal_worries_share_level = coalesce(target_personal_worries_share_level, settings.personal_worries_share_level),
    family_complaints_share_level = coalesce(target_family_complaints_share_level, settings.family_complaints_share_level),
    money_share_level = coalesce(target_money_share_level, settings.money_share_level),
    important_safety_share_level = coalesce(target_important_safety_share_level, settings.important_safety_share_level),
    updated_at = now()
  where settings.family_id = resolved_family_id
    and settings.person_id = resolved_person_id;

  return query
  select
    settings.call_frequency,
    settings.call_time_window,
    settings.call_duration_minutes,
    settings.no_answer_action,
    settings.speaking_speed,
    settings.personality,
    settings.voice_gender,
    settings.general_health_share_level,
    settings.daily_life_share_level,
    settings.personal_worries_share_level,
    settings.family_complaints_share_level,
    settings.money_share_level,
    settings.important_safety_share_level
  from public.family_care_settings settings
  where settings.family_id = resolved_family_id
    and settings.person_id = resolved_person_id;
end;
$$;

revoke execute on function public.update_family_settings(
  uuid, text, text, smallint, text, text, text, text,
  text, text, text, text, text, text
) from public, anon, authenticated;

grant execute on function public.update_family_settings(
  uuid, text, text, smallint, text, text, text, text,
  text, text, text, text, text, text
) to service_role;

commit;
