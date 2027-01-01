-- The app sends the same id when it saves again. Rows without an id never clash.
alter table public.meals add column if not exists request_id uuid;
create unique index if not exists meals_request_id_key on public.meals (request_id);
alter table public.meal_plans add column if not exists request_id uuid;
create unique index if not exists meal_plans_request_id_key on public.meal_plans (request_id);

-- Saves a meal and its foods together: both are saved, or nothing is. The same request_id replaces the first try.
create or replace function public.save_meal(p_meal jsonb, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_meal_id public.meals.id%type;
begin
  insert into public.meals (name, meal_slot, eaten_at, photo_path, price, request_id)
  select m.name, m.meal_slot, m.eaten_at, m.photo_path, m.price, m.request_id
  from jsonb_populate_record(null::public.meals, p_meal) as m
  on conflict (request_id) do update set
    name = excluded.name,
    meal_slot = excluded.meal_slot,
    eaten_at = excluded.eaten_at,
    photo_path = excluded.photo_path,
    price = excluded.price
  returning id into v_meal_id;

  delete from public.food_items where meal_id = v_meal_id;

  insert into public.food_items (meal_id, name, grams, calories, protein, carbs, fats)
  select v_meal_id, f.name, f.grams, f.calories, f.protein, f.carbs, f.fats
  from jsonb_populate_recordset(null::public.food_items, p_items) as f;

  return to_jsonb(v_meal_id);
end;
$$;

-- Only the backend may call it.
revoke execute on function public.save_meal(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_meal(jsonb, jsonb) to service_role;

-- Meal plans.
alter table public.plan_items add column if not exists dish text not null default '';

alter table public.foods enable row level security;
alter table public.meal_plans enable row level security;
alter table public.plan_items enable row level security;

-- Saves a plan and its foods together: both are saved, or nothing is. The same request_id replaces the first try.
create or replace function public.save_plan(p_plan jsonb, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_plan_id public.meal_plans.id%type;
begin
  insert into public.meal_plans (weekly_budget, meal_slots, variety, daily_calories, daily_protein, daily_carbs, daily_fats, request_id)
  select p.weekly_budget, p.meal_slots, p.variety, p.daily_calories, p.daily_protein, p.daily_carbs, p.daily_fats, p.request_id
  from jsonb_populate_record(null::public.meal_plans, p_plan) as p
  on conflict (request_id) do update set
    weekly_budget = excluded.weekly_budget,
    meal_slots = excluded.meal_slots,
    variety = excluded.variety,
    daily_calories = excluded.daily_calories,
    daily_protein = excluded.daily_protein,
    daily_carbs = excluded.daily_carbs,
    daily_fats = excluded.daily_fats
  returning id into v_plan_id;

  delete from public.plan_items where plan_id = v_plan_id;

  insert into public.plan_items (plan_id, day, meal_slot, dish, name, grams, calories, protein, carbs, fats, price)
  select v_plan_id, i.day, i.meal_slot, i.dish, i.name, i.grams, i.calories, i.protein, i.carbs, i.fats, i.price
  from jsonb_populate_recordset(null::public.plan_items, p_items) as i;

  return to_jsonb(v_plan_id);
end;
$$;

-- Only the backend may call it.
revoke execute on function public.save_plan(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_plan(jsonb, jsonb) to service_role;

-- Wrong passcode tries. digest is a keyed hash, never the passcode.
create table if not exists public.wrong_tries (
  address text,
  digest text,
  tried_at timestamptz not null default now(),
  primary key (address, digest)
);
alter table public.wrong_tries enable row level security;
grant select, insert, delete on public.wrong_tries to service_role;

-- Returns false if the address has too many wrong tries. Otherwise saves a wrong one and returns true.
create or replace function public.count_try(p_address text, p_digest text, p_wrong boolean, p_max int, p_seconds int)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_wrong then
    -- one at a time per address, so tries at the same moment cannot pass the limit
    perform pg_advisory_xact_lock(hashtextextended(p_address, 0));
  end if;

  delete from public.wrong_tries where tried_at <= now() - make_interval(secs => p_seconds);

  if (select count(*) from public.wrong_tries where address = p_address) >= p_max then
    return false;
  end if;

  if p_wrong then
    insert into public.wrong_tries (address, digest) values (p_address, p_digest) on conflict do nothing;
  end if;
  return true;
end;
$$;

-- Only the backend may call it.
revoke execute on function public.count_try(text, text, boolean, int, int) from public, anon, authenticated;
grant execute on function public.count_try(text, text, boolean, int, int) to service_role;

-- The user's own daily calories. Empty means use the calculated number.
alter table public.settings add column if not exists custom_calories integer;

notify pgrst, 'reload schema';

-- Accounts, part 1. Run before the deploy. The app with the passcode keeps working.
-- Part 2 is claim_data.sql. After part 2, do not run this file again from the top.

-- Deleting a user deletes their rows. food_items and plan_items go with their meal or plan.
-- Empty until part 2: a row from before the accounts has no user yet, and no user can see it.
alter table public.meals add column if not exists user_id uuid references auth.users (id) on delete cascade;
alter table public.foods add column if not exists user_id uuid references auth.users (id) on delete cascade;
alter table public.settings add column if not exists user_id uuid references auth.users (id) on delete cascade;
alter table public.weight_logs add column if not exists user_id uuid references auth.users (id) on delete cascade;
alter table public.meal_plans add column if not exists user_id uuid references auth.users (id) on delete cascade;

alter table public.meals enable row level security;
alter table public.food_items enable row level security;
alter table public.settings enable row level security;
alter table public.weight_logs enable row level security;

-- Two users may send the same request_id or have a food with the same name.
create unique index if not exists meals_user_request_key on public.meals (user_id, request_id);
create unique index if not exists meal_plans_user_request_key on public.meal_plans (user_id, request_id);
create unique index if not exists foods_user_name_key on public.foods (user_id, name);
alter table public.foods drop constraint if exists foods_name_key;
create index if not exists weight_logs_user_id_idx on public.weight_logs (user_id);

-- One settings row per user. Before, the only row had id 1.
create unique index if not exists settings_user_id_key on public.settings (user_id);
alter table public.settings drop constraint if exists settings_id_check;
create sequence if not exists public.settings_id_seq as integer start 2 owned by public.settings.id;
alter table public.settings alter column id set default nextval('public.settings_id_seq');

-- The same as before, but for one user. The user id comes from the login token, never from the app's data.
create or replace function public.save_meal(p_user_id uuid, p_meal jsonb, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_meal_id public.meals.id%type;
begin
  insert into public.meals (user_id, name, meal_slot, eaten_at, photo_path, price, request_id)
  select p_user_id, m.name, m.meal_slot, m.eaten_at, m.photo_path, m.price, m.request_id
  from jsonb_populate_record(null::public.meals, p_meal) as m
  on conflict (user_id, request_id) do update set
    name = excluded.name,
    meal_slot = excluded.meal_slot,
    eaten_at = excluded.eaten_at,
    photo_path = excluded.photo_path,
    price = excluded.price
  returning id into v_meal_id;

  delete from public.food_items where meal_id = v_meal_id;

  insert into public.food_items (meal_id, name, grams, calories, protein, carbs, fats)
  select v_meal_id, f.name, f.grams, f.calories, f.protein, f.carbs, f.fats
  from jsonb_populate_recordset(null::public.food_items, p_items) as f;

  return to_jsonb(v_meal_id);
end;
$$;

create or replace function public.save_plan(p_user_id uuid, p_plan jsonb, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_plan_id public.meal_plans.id%type;
begin
  insert into public.meal_plans (user_id, weekly_budget, meal_slots, variety, daily_calories, daily_protein, daily_carbs, daily_fats, request_id)
  select p_user_id, p.weekly_budget, p.meal_slots, p.variety, p.daily_calories, p.daily_protein, p.daily_carbs, p.daily_fats, p.request_id
  from jsonb_populate_record(null::public.meal_plans, p_plan) as p
  on conflict (user_id, request_id) do update set
    weekly_budget = excluded.weekly_budget,
    meal_slots = excluded.meal_slots,
    variety = excluded.variety,
    daily_calories = excluded.daily_calories,
    daily_protein = excluded.daily_protein,
    daily_carbs = excluded.daily_carbs,
    daily_fats = excluded.daily_fats
  returning id into v_plan_id;

  delete from public.plan_items where plan_id = v_plan_id;

  insert into public.plan_items (plan_id, day, meal_slot, dish, name, grams, calories, protein, carbs, fats, price)
  select v_plan_id, i.day, i.meal_slot, i.dish, i.name, i.grams, i.calories, i.protein, i.carbs, i.fats, i.price
  from jsonb_populate_recordset(null::public.plan_items, p_items) as i;

  return to_jsonb(v_plan_id);
end;
$$;

-- How often each user used a limited feature on one day.
create table if not exists public.daily_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null,
  used integer not null,
  primary key (user_id, day, kind)
);
alter table public.daily_usage enable row level security;

-- Counts one use and returns true. Returns false if the user has had p_max today, in Philippine time.
-- One statement, so uses at the same moment cannot pass the limit.
create or replace function public.count_use(p_user_id uuid, p_kind text, p_max integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.daily_usage as u (user_id, day, kind, used)
  values (p_user_id, (now() at time zone 'Asia/Manila')::date, p_kind, 1)
  on conflict (user_id, day, kind) do update set used = u.used + 1 where u.used < p_max;
  return found;
end;
$$;

-- Only the backend may use the tables and functions. Anyone can sign up, and the browser has a key for the login.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on function public.save_meal(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.save_plan(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.count_use(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.save_meal(uuid, jsonb, jsonb) to service_role;
grant execute on function public.save_plan(uuid, jsonb, jsonb) to service_role;
grant execute on function public.count_use(uuid, text, integer) to service_role;
grant select, insert, update, delete on public.daily_usage to service_role;
grant usage on sequence public.settings_id_seq to service_role;

notify pgrst, 'reload schema';

-- Chat coach. Run only from here down, before the deploy.
-- The last messages of each user, one row per user. Deleting a user deletes them.
create table if not exists public.chat_memory (
  user_id uuid primary key references auth.users (id) on delete cascade,
  messages jsonb not null
);
alter table public.chat_memory enable row level security;

-- Only the backend may use it.
revoke all on public.chat_memory from public, anon, authenticated;
grant select, insert, update, delete on public.chat_memory to service_role;

notify pgrst, 'reload schema';
