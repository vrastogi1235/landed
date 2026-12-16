-- Run once in Supabase: SQL Editor > New query > paste > Run.
-- Row-level security means a signed-in user can only ever read and change their own rows,
-- even though the browser and our server both talk to the database with the public key.

create table if not exists public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  label text, name text not null, line1 text not null, line2 text,
  city text not null, region text, postal text not null, country text not null, phone text
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  title text not null, seller text, url text, currency text, landed_total numeric, dest text,
  order_ref text, carrier text, tracking_no text, notes text,
  status text not null default 'planned' check (status in ('planned','placed','shipped','out_for_delivery','delivered','problem','cancelled')),
  address_id uuid references public.addresses(id) on delete set null
);

create table if not exists public.order_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  created_at timestamptz not null default now(),
  status text not null, note text
);

create index if not exists orders_user_idx on public.orders (user_id, created_at desc);
create index if not exists events_order_idx on public.order_events (order_id, created_at);

alter table public.addresses enable row level security;
alter table public.orders enable row level security;
alter table public.order_events enable row level security;

do $$ declare t text; begin
  foreach t in array array['addresses','orders','order_events'] loop
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

create or replace function public.touch_updated() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated();
