alter table contribution_policies
    add column if not exists eligible_employment_types text[] not null default '{"permanent","contract","intern"}',
    add column if not exists eligible_family text[] not null default '{"member"}',
    add column if not exists deadline_days integer not null default 5;

update contribution_policies
set eligible_employment_types = case
    when eligibility_rule = 'permanent_staff' then '{"permanent"}'::text[]
    when eligibility_rule = 'custom_rules' and jsonb_typeof(custom_rule_json -> 'employment_types') = 'array' then array(
        select jsonb_array_elements_text(custom_rule_json -> 'employment_types')
    )
    else '{"permanent","contract","intern"}'::text[]
end
where eligible_employment_types is null
   or cardinality(eligible_employment_types) = 0;

update contribution_policies
set eligible_family = '{"member"}'::text[]
where eligible_family is null
   or cardinality(eligible_family) = 0;

update contribution_policies
set deadline_days = 5
where deadline_days is null
   or deadline_days < 1;

do $$
declare
    constraint_name text;
begin
    select conname into constraint_name
    from pg_constraint
    where conrelid = 'events'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
    limit 1;

    if constraint_name is not null then
        execute format('alter table events drop constraint %I', constraint_name);
    end if;
end $$;

alter table events
    add column if not exists relationship_to_member text;

update events
set status = case
    when status = 'open' then 'active'
    when status = 'cancelled' then 'archived'
    else status
end;

alter table events
    add constraint events_status_check check (status in ('draft', 'active', 'collection', 'closed', 'archived'));

alter table events
    drop constraint if exists events_relationship_to_member_check;

alter table events
    add constraint events_relationship_to_member_check check (relationship_to_member in ('member', 'spouse', 'parent', 'child'));
