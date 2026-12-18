-- One-time install in a NEW isolated PostgreSQL database. Never run on the company reader.
begin;
create role outreach_preview_app nologin;
create schema outreach_preview;
revoke all on schema outreach_preview from public;
grant usage on schema outreach_preview to outreach_preview_app;
create table outreach_preview.preferences(
  principal text primary key check(length(principal) between 1 and 256),
  revision integer not null check (revision > 0),
  settings jsonb not null
);
revoke all on outreach_preview.preferences from public, outreach_preview_app;
create function outreach_preview.read_profile(who text) returns jsonb
 language sql stable security definer set search_path=pg_catalog as $$
  select coalesce((select jsonb_build_object('revision',revision,'settings',settings)
    from outreach_preview.preferences where principal=who),
    '{"revision":0,"settings":{}}'::jsonb)
$$;
create function outreach_preview.save_profile(who text, expected integer, prefs jsonb)
 returns integer language plpgsql security definer set search_path=pg_catalog as $$
declare next_revision integer;
begin
  if jsonb_typeof(prefs) is distinct from 'object' or
     (prefs - array['config','versions','campaigns','onboarded']) <> '{}'::jsonb
     or octet_length(prefs::text)>262144
     or (prefs ? 'campaigns' and jsonb_typeof(prefs->'campaigns') <> 'array')
     or (prefs ? 'versions' and jsonb_typeof(prefs->'versions') <> 'array')
     or (prefs ? 'config' and jsonb_typeof(prefs->'config') <> 'object')
  then raise exception 'invalid profile'; end if;
  if expected=0 then
    insert into outreach_preview.preferences values(who,1,prefs)
      on conflict do nothing returning revision into next_revision;
  else
    update outreach_preview.preferences set revision=revision+1, settings=prefs
      where principal=who and revision=expected returning revision into next_revision;
  end if;
  return next_revision;
end $$;
create table outreach_preview.daily_usage(
  principal text not null, usage_day date not null, calls integer not null,
  primary key (principal,usage_day)
);
revoke all on outreach_preview.daily_usage from public, outreach_preview_app;
create function outreach_preview.claim_ai(who text, ceiling integer) returns boolean
 language sql security definer set search_path=pg_catalog as $$
  with reservation as (
    insert into outreach_preview.daily_usage as usage
    select who,(now() at time zone 'UTC')::date,1 where ceiling>0
    on conflict (principal,usage_day) do update set calls=usage.calls+1
      where usage.calls<ceiling
    returning 1
  ) select exists(select from reservation)
$$;
revoke all on all functions in schema outreach_preview from public;
grant execute on all functions in schema outreach_preview to outreach_preview_app;
commit;
