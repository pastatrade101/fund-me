create table if not exists contribution_payment_orders (
    id uuid primary key default gen_random_uuid(),
    contribution_id uuid not null references contributions(id) on delete cascade,
    member_id uuid not null references members(id) on delete cascade,
    event_id uuid not null references events(id) on delete cascade,
    gateway text not null default 'snippe',
    status text not null default 'pending' check (status in ('pending', 'paid', 'posted', 'failed', 'expired')),
    amount numeric(14,2) not null check (amount > 0),
    posted_amount numeric(14,2) not null default 0 check (posted_amount >= 0),
    currency text not null default 'TZS',
    payment_method text not null default 'mobile_money' check (payment_method in ('mobile_money')),
    phone text not null,
    provider_ref text,
    external_id text not null unique,
    request_payload jsonb,
    response_payload jsonb,
    latest_callback_payload jsonb,
    error_code text,
    error_message text,
    initiated_at timestamptz not null default now(),
    callback_received_at timestamptz,
    paid_at timestamptz,
    posted_at timestamptz,
    failed_at timestamptz,
    expired_at timestamptz,
    expires_at timestamptz,
    created_by_user_id uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_contribution_payment_orders_contribution on contribution_payment_orders(contribution_id);
create index if not exists idx_contribution_payment_orders_member on contribution_payment_orders(member_id);
create index if not exists idx_contribution_payment_orders_status on contribution_payment_orders(status);
create index if not exists idx_contribution_payment_orders_provider_ref on contribution_payment_orders(provider_ref);
create index if not exists idx_contribution_payment_orders_event on contribution_payment_orders(event_id);

create table if not exists webhook_events (
    id uuid primary key default gen_random_uuid(),
    event_id text not null unique,
    event_type text not null,
    payload jsonb,
    processed_at timestamptz not null default now()
);

create index if not exists idx_webhook_events_type_processed on webhook_events(event_type, processed_at desc);
