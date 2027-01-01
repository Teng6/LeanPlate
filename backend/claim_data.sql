-- Accounts, part 2. Gives every row from before the accounts to one user. Deletes no rows.
-- Run once, after the deploy and after that user signed in, and before they save settings or foods.
-- Put the email of the account here. Do not commit it.
do $$
declare
  v_email text := 'YOUR_EMAIL';
  v_user uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(v_email) and email_confirmed_at is not null;
  if v_user is null then
    raise exception 'No confirmed account with the email %. Nothing was changed', v_email;
  end if;
  if exists (select 1 from public.settings where user_id is null)
    and exists (select 1 from public.settings where user_id = v_user) then
    raise exception 'This account already has new settings, so the old ones cannot be given to it. Nothing was changed. Choose which settings to keep first';
  end if;

  update public.meals set user_id = v_user where user_id is null;
  update public.foods set user_id = v_user where user_id is null;
  update public.settings set user_id = v_user where user_id is null;
  update public.weight_logs set user_id = v_user where user_id is null;
  update public.meal_plans set user_id = v_user where user_id is null;

  alter table public.meals alter column user_id set not null;
  alter table public.foods alter column user_id set not null;
  alter table public.settings alter column user_id set not null;
  alter table public.weight_logs alter column user_id set not null;
  alter table public.meal_plans alter column user_id set not null;

  -- Only the app with the passcode used these.
  drop function public.save_meal(jsonb, jsonb);
  drop function public.save_plan(jsonb, jsonb);
  drop function public.count_try(text, text, boolean, int, int);
  drop index public.meals_request_id_key;
  drop index public.meal_plans_request_id_key;
end;
$$;

notify pgrst, 'reload schema';
