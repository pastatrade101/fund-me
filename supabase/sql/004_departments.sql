create table if not exists departments (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    status text not null default 'active' check (status in ('active', 'inactive')),
    created_by uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists idx_departments_name_lower on departments(lower(name));
create index if not exists idx_departments_status_name on departments(status, name);

insert into departments (name, status)
select distinct source.name, 'active'
from (
    select trim(department) as name
    from members
    where trim(coalesce(department, '')) <> ''

    union

    select trim(scope_value) as name
    from contribution_policies cp,
         unnest(cp.department_scope) as scope_value
    where trim(coalesce(scope_value, '')) <> ''

    union

    select trim(scope_value) as name
    from events e,
         unnest(e.department_scope) as scope_value
    where trim(coalesce(scope_value, '')) <> ''
) as source
where source.name <> ''
on conflict do nothing;
