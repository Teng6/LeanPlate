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

notify pgrst, 'reload schema';
