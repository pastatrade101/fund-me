insert into roles (name)
values ('admin'), ('fund_manager'), ('member')
on conflict (name) do nothing;

insert into user_roles (user_id, role_id)
select distinct legacy_assignments.user_id, fund_manager_role.id
from user_roles legacy_assignments
join roles legacy_roles on legacy_roles.id = legacy_assignments.role_id
cross join lateral (
    select id
    from roles
    where name = 'fund_manager'
    limit 1
) as fund_manager_role
where legacy_roles.name in ('hr_manager', 'treasurer', 'auditor')
on conflict (user_id, role_id) do nothing;

insert into user_roles (user_id, role_id)
select distinct members.auth_user_id, member_role.id
from members
cross join lateral (
    select id
    from roles
    where name = 'member'
    limit 1
) as member_role
where members.auth_user_id is not null
on conflict (user_id, role_id) do nothing;

delete from user_roles
where role_id in (
    select id
    from roles
    where name in ('hr_manager', 'treasurer', 'auditor')
);

delete from roles
where name in ('hr_manager', 'treasurer', 'auditor');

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

create index if not exists idx_staff_profiles_role_status on staff_profiles(role, status);
