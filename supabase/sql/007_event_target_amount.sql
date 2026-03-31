alter table events
    add column if not exists target_amount numeric(14,2);

update events e
set target_amount = summary.expected_total
from (
    select
        event_id,
        coalesce(sum(expected_amount), 0) as expected_total
    from contributions
    group by event_id
) summary
where e.id = summary.event_id
  and e.target_amount is null
  and summary.expected_total > 0;

alter table events
    drop constraint if exists events_target_amount_check;

alter table events
    add constraint events_target_amount_check
    check (target_amount is null or target_amount > 0);

drop view if exists event_summary_view;

create view event_summary_view as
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

notify pgrst, 'reload schema';
