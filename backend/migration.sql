-- Saves a meal and its foods together: both are saved, or nothing is.
create or replace function public.save_meal(p_meal jsonb, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_meal_id public.meals.id%type;
begin
  insert into public.meals (name, meal_slot, eaten_at, photo_path, price)
  select m.name, m.meal_slot, m.eaten_at, m.photo_path, m.price
  from jsonb_populate_record(null::public.meals, p_meal) as m
  returning id into v_meal_id;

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

-- Saves a plan and its foods together: both are saved, or nothing is.
create or replace function public.save_plan(p_plan jsonb, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_plan_id public.meal_plans.id%type;
begin
  insert into public.meal_plans (weekly_budget, meal_slots, variety, daily_calories, daily_protein, daily_carbs, daily_fats)
  select p.weekly_budget, p.meal_slots, p.variety, p.daily_calories, p.daily_protein, p.daily_carbs, p.daily_fats
  from jsonb_populate_record(null::public.meal_plans, p_plan) as p
  returning id into v_plan_id;

  insert into public.plan_items (plan_id, day, meal_slot, dish, name, grams, calories, protein, carbs, fats, price)
  select v_plan_id, i.day, i.meal_slot, i.dish, i.name, i.grams, i.calories, i.protein, i.carbs, i.fats, i.price
  from jsonb_populate_recordset(null::public.plan_items, p_items) as i;

  return to_jsonb(v_plan_id);
end;
$$;

-- Only the backend may call it.
revoke execute on function public.save_plan(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_plan(jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
