-- Apply only to the test database before deploying the station endpoint.
create table public.factory_weighing_receipts (
  id uuid primary key,
  received_at timestamptz not null default now()
);
alter table public.factory_weighing_receipts enable row level security;
revoke all on public.factory_weighing_receipts from public, anon, authenticated;

create function public.sync_factory_weighing(
  p_id uuid, p_plu integer, p_weight numeric, p_code text, p_weighed_at timestamptz
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_price numeric;
  v_inserted uuid;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role::text = 'admin') then
    raise exception 'Se requiere perfil de fábrica' using errcode = '42501';
  end if;
  if p_id is null or p_plu is null or p_plu not between 1 and 999999
     or p_weight is null or p_weight < 0.2 or p_weight >= 100
     or p_code is null or p_code !~ '^2[0-9]{12}$' or p_weighed_at is null then
    raise exception 'Pesaje inválido' using errcode = '22023';
  end if;
  insert into public.factory_weighing_receipts (id) values (p_id)
  on conflict (id) do nothing returning id into v_inserted;
  if v_inserted is null then return p_id; end if;
  select price_per_kilo into v_price from public.flavors where id = p_plu;
  if not found or v_price is null then
    raise exception 'PLU no disponible en el catálogo' using errcode = '22023';
  end if;
  insert into public.tubs (id, flavor_id, gross_weight, net_weight, total_price, internal_code, status, branch_id, created_at)
  values (p_id, p_plu, p_weight, p_weight, p_weight * v_price, p_code, 'in_stock', null, p_weighed_at);
  return p_id;
end;
$$;
revoke all on function public.sync_factory_weighing(uuid, integer, numeric, text, timestamptz) from public, anon;
grant execute on function public.sync_factory_weighing(uuid, integer, numeric, text, timestamptz) to authenticated;
