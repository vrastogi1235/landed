-- Landed: shared key-value store in your own Supabase project (lib/store.js, supabaseStore).
-- Run once in the Supabase SQL editor. Then set SUPABASE_SERVICE_KEY (the server-only secret key) in Vercel or Netlify.
-- Only the service role may touch this table: RLS is on with NO policies, and the functions are not executable by anon or
-- authenticated users (the publishable key ships in every page, so this matters).
-- What is stored: counters and small values under hashed keys (salted hashes, never a raw IP or email address).

create table if not exists public.kv (
  key text primary key,
  value text,
  n bigint,
  expires_at timestamptz not null
);
create index if not exists kv_expires_at on public.kv (expires_at);
alter table public.kv enable row level security;
-- No policies on purpose.

-- Deletes up to 200 expired rows. Called from kv_incr and kv_set, so expired data really goes away without a cron job.
create or replace function public.kv_purge() returns integer language sql as $$
  with gone as (
    delete from public.kv where key in (select key from public.kv where expires_at < now() limit 200) returning 1
  ) select count(*)::integer from gone;
$$;

-- Atomic increment. p_ttl (seconds) applies when the row is new or has expired; a null p_ttl keeps the current expiry
-- (new rows then live 400 days). p_by may be negative (a refunded reservation).
create or replace function public.kv_incr(p_key text, p_by bigint, p_ttl integer) returns bigint language plpgsql as $$
declare v bigint;
begin
  perform public.kv_purge();
  insert into public.kv as t (key, n, value, expires_at)
    values (p_key, p_by, null, now() + make_interval(secs => coalesce(p_ttl, 400 * 86400)))
  on conflict (key) do update set
    n = case when t.expires_at <= now() then excluded.n else coalesce(t.n, 0) + excluded.n end,
    value = null,
    expires_at = case when t.expires_at <= now() then excluded.expires_at else t.expires_at end
  returning t.n into v;
  return v;
end $$;

-- Returns the value, or the counter as text, or null when missing or expired.
create or replace function public.kv_get(p_key text) returns text language sql stable as $$
  select coalesce(value, n::text) from public.kv where key = p_key and expires_at > now();
$$;

create or replace function public.kv_set(p_key text, p_value text, p_ttl integer) returns boolean language plpgsql as $$
begin
  perform public.kv_purge();
  insert into public.kv (key, value, n, expires_at) values (p_key, p_value, null, now() + make_interval(secs => p_ttl))
  on conflict (key) do update set value = excluded.value, n = null, expires_at = excluded.expires_at;
  return true;
end $$;

-- A set is stored as a JSON array of strings in value. Adding refreshes the expiry (like Upstash SADD then EXPIRE).
create or replace function public.kv_sadd(p_key text, p_member text, p_ttl integer) returns boolean language plpgsql as $$
begin
  insert into public.kv as t (key, value, n, expires_at)
    values (p_key, jsonb_build_array(p_member)::text, null, now() + make_interval(secs => p_ttl))
  on conflict (key) do update set
    value = case
      when t.expires_at <= now() or t.value is null then jsonb_build_array(p_member)::text
      when t.value::jsonb ? p_member then t.value
      else (t.value::jsonb || jsonb_build_array(p_member))::text end,
    n = null,
    expires_at = excluded.expires_at;
  return true;
end $$;

revoke all on table public.kv from public, anon, authenticated;
revoke execute on function public.kv_purge(), public.kv_incr(text, bigint, integer), public.kv_get(text),
  public.kv_set(text, text, integer), public.kv_sadd(text, text, integer) from public, anon, authenticated;
grant execute on function public.kv_purge(), public.kv_incr(text, bigint, integer), public.kv_get(text),
  public.kv_set(text, text, integer), public.kv_sadd(text, text, integer) to service_role;

-- Ask PostgREST to pick up the new functions now (Supabase usually does this by itself).
notify pgrst, 'reload schema';

-- Manual smoke test (run in the SQL editor, then delete the row):
--   select public.kv_incr('smoke', 1, 60);   -- 1
--   select public.kv_incr('smoke', 1, 60);   -- 2
--   select public.kv_get('smoke');           -- '2'
--   delete from public.kv where key = 'smoke';
-- Optional nightly sweep if traffic is very low (needs the pg_cron extension):
--   select cron.schedule('kv-purge', '17 3 * * *', $$select public.kv_purge()$$);
