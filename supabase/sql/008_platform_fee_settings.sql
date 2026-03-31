create table if not exists platform_fee_settings (
    id uuid primary key default gen_random_uuid(),
    fee_percentage numeric(8,2) not null,
    minimum_fee numeric(14,2) not null,
    maximum_fee numeric(14,2) not null,
    is_active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists idx_platform_fee_settings_single_active
    on platform_fee_settings(is_active)
    where is_active = true;

alter table contribution_payment_orders
    add column if not exists gross_amount numeric(14,2),
    add column if not exists platform_fee numeric(14,2),
    add column if not exists net_amount numeric(14,2);

update contribution_payment_orders
set gross_amount = coalesce(gross_amount, amount),
    platform_fee = coalesce(platform_fee, 0),
    net_amount = coalesce(net_amount, amount),
    updated_at = now()
where gross_amount is null
   or platform_fee is null
   or net_amount is null;

alter table contribution_payment_orders
    alter column gross_amount set not null,
    alter column platform_fee set not null,
    alter column net_amount set not null;

insert into platform_fee_settings (fee_percentage, minimum_fee, maximum_fee, is_active)
select 2, 50, 3000, true
where not exists (
    select 1
    from platform_fee_settings
);

notify pgrst, 'reload schema';
