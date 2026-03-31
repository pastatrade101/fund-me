create extension if not exists pgcrypto;

create table if not exists roles (
    id uuid primary key default gen_random_uuid(),
    name text not null unique,
    created_at timestamptz not null default now()
);

create table if not exists departments (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    status text not null default 'active' check (status in ('active', 'inactive')),
    created_by uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists members (
    id uuid primary key default gen_random_uuid(),
    auth_user_id uuid unique,
    full_name text not null,
    department text not null,
    phone text not null unique,
    email text not null unique,
    employment_type text not null check (employment_type in ('permanent', 'contract', 'intern')),
    status text not null default 'pending_signup' check (status in ('pending_signup', 'active', 'inactive')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists staff_profiles (
    id uuid primary key default gen_random_uuid(),
    auth_user_id uuid unique,
    full_name text not null,
    phone text not null unique,
    email text not null unique,
    role text not null check (role in ('admin', 'fund_manager')),
    status text not null default 'active' check (status in ('active', 'inactive')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists user_roles (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    role_id uuid not null references roles(id) on delete cascade,
    created_at timestamptz not null default now(),
    unique (user_id, role_id)
);

create table if not exists contribution_policies (
    id uuid primary key default gen_random_uuid(),
    name text not null unique,
    event_type text not null,
    amount numeric(14,2) not null check (amount > 0),
    eligibility_rule text not null check (eligibility_rule in ('all_staff', 'permanent_staff', 'department_members', 'custom_rules')),
    eligible_employment_types text[] not null default '{"permanent","contract","intern"}',
    eligible_family text[] not null default '{"member"}',
    department_scope text[] not null default '{}',
    custom_rule_json jsonb not null default '{}'::jsonb,
    deadline_days integer not null default 5 check (deadline_days > 0),
    is_active boolean not null default true,
    created_by uuid,
    created_at timestamptz not null default now()
);

create table if not exists events (
    id uuid primary key default gen_random_uuid(),
    title text not null,
    description text,
    beneficiary_name text,
    relationship_to_member text check (relationship_to_member in ('member', 'spouse', 'parent', 'child')),
    event_type text not null,
    policy_id uuid not null references contribution_policies(id),
    target_amount numeric(14,2) check (target_amount is null or target_amount > 0),
    department_scope text[] not null default '{}',
    deadline timestamptz not null,
    status text not null default 'draft' check (status in ('draft', 'active', 'collection', 'closed', 'archived')),
    created_by uuid,
    created_at timestamptz not null default now()
);

create table if not exists contributions (
    id uuid primary key default gen_random_uuid(),
    event_id uuid not null references events(id) on delete cascade,
    member_id uuid not null references members(id) on delete cascade,
    expected_amount numeric(14,2) not null check (expected_amount >= 0),
    amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
    status text not null default 'pending' check (status in ('pending', 'paid', 'partial', 'waived')),
    payment_method text check (payment_method in ('mobile_money', 'cash', 'bank_transfer', 'payroll_deduction')),
    payment_reference text,
    created_at timestamptz not null default now(),
    paid_at timestamptz,
    unique (event_id, member_id)
);

create table if not exists audit_logs (
    id uuid primary key default gen_random_uuid(),
    user_id uuid,
    action text not null,
    entity text not null,
    entity_id uuid,
    metadata jsonb,
    timestamp timestamptz not null default now()
);

create index if not exists idx_members_department on members(department);
create index if not exists idx_members_status on members(status);
create unique index if not exists idx_departments_name_lower on departments(lower(name));
create index if not exists idx_departments_status_name on departments(status, name);
create index if not exists idx_staff_profiles_role_status on staff_profiles(role, status);
create index if not exists idx_contributions_event on contributions(event_id);
create index if not exists idx_contributions_member on contributions(member_id);
create index if not exists idx_contributions_status on contributions(status);
create index if not exists idx_events_status_deadline on events(status, deadline);
create index if not exists idx_policies_event_type_active on contribution_policies(event_type, is_active);

insert into roles (name)
values ('admin'), ('fund_manager'), ('member')
on conflict (name) do nothing;

create or replace view event_summary_view as
select
    e.id as event_id,
    e.title,
    e.event_type,
    e.status,
    e.deadline,
    e.target_amount,
    coalesce(sum(c.expected_amount), 0) as expected_total,
    coalesce(sum(c.amount_paid), 0) as collected_total,
    coalesce(sum(greatest(c.expected_amount - c.amount_paid, 0)), 0) as pending_total,
    count(*) filter (where c.status = 'paid') as paid_members,
    count(*) filter (where c.status in ('pending', 'partial')) as pending_members
from events e
left join contributions c on c.event_id = e.id
group by e.id;

create or replace view member_contribution_summary as
select
    m.id as member_id,
    m.full_name,
    m.department,
    count(distinct c.event_id) as total_events,
    coalesce(sum(c.amount_paid), 0) as total_contributions,
    case
        when count(distinct c.event_id) = 0 then 0
        else round(
            count(*) filter (where c.status in ('paid', 'partial'))::numeric
            / nullif(count(*), 0)::numeric,
            4
        )
    end as participation_rate
from members m
left join contributions c on c.member_id = m.id
group by m.id;

create or replace view department_participation_summary as
select
    m.department,
    count(distinct c.event_id) as events_participated,
    coalesce(sum(c.amount_paid), 0) as total_contributed
from members m
left join contributions c on c.member_id = m.id
group by m.department;

alter table members enable row level security;
alter table contributions enable row level security;
alter table events enable row level security;

drop policy if exists "members can view own profile" on members;
create policy "members can view own profile"
on members
for select
using (auth.uid() = auth_user_id);

drop policy if exists "members can view own contributions" on contributions;
create policy "members can view own contributions"
on contributions
for select
using (
    exists (
        select 1
        from members m
        where m.id = contributions.member_id
          and m.auth_user_id = auth.uid()
    )
);

drop policy if exists "members can view events tied to their contributions" on events;
create policy "members can view events tied to their contributions"
on events
for select
using (
    exists (
        select 1
        from contributions c
        join members m on m.id = c.member_id
        where c.event_id = events.id
          and m.auth_user_id = auth.uid()
    )
);
