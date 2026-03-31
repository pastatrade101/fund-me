create table if not exists payment_fee_settings (
    id uuid primary key default gen_random_uuid(),
    platform_fee_percentage numeric(8,2) not null,
    gateway_fee_percentage numeric(8,2) not null,
    gateway_flat_fee numeric(14,2) not null,
    minimum_contribution_amount numeric(14,2) not null,
    is_active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists idx_payment_fee_settings_single_active
    on payment_fee_settings(is_active)
    where is_active = true;

alter table contribution_payment_orders
    add column if not exists gateway_fee numeric(14,2);

update contribution_payment_orders
set gateway_fee = coalesce(gateway_fee, 0),
    updated_at = now()
where gateway_fee is null;

alter table contribution_payment_orders
    alter column gateway_fee set not null;

insert into payment_fee_settings (
    platform_fee_percentage,
    gateway_fee_percentage,
    gateway_flat_fee,
    minimum_contribution_amount,
    is_active
)
select 1.5, 1.5, 1500, 3000, true
where not exists (
    select 1
    from payment_fee_settings
);

notify pgrst, 'reload schema';
