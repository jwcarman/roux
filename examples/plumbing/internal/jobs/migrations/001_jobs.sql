-- Jobs: the work an accepted estimate sells. The owner schedules it on a day, at a time, for a length,
-- with one plumber; the plumber taps "I'm here" and "I'm done". Each of those keeps both the time
-- claimed and the moment it was entered, so a back-dated one shows.
create sequence job_number start 2001;

create table job (
    id                 uuid        primary key default gen_random_uuid(),
    number             integer     not null unique default nextval('job_number'),
    estimate_id        uuid        not null unique references estimate (id),
    state              text        not null default 'to_schedule'
                                   check (state in ('to_schedule', 'scheduled', 'on_site', 'done', 'cancelled')),
    day                date,
    at                 time,
    minutes            integer     check (minutes between 30 and 480),
    plumber_id         uuid        references roux_identity (id),
    arrived_at         timestamptz,
    arrival_entered_at timestamptz,
    done_at            timestamptz,
    done_entered_at    timestamptz,
    cancel_reason      text        check (char_length(cancel_reason) <= 500),
    version            bigint      not null default 0,
    created_at         timestamptz not null,
    -- Null when the customer made it, accepting its estimate by the emailed link.
    created_by         uuid        references roux_identity (id),
    modified_at        timestamptz not null,
    modified_by        uuid        references roux_identity (id),
    -- A schedule is whole: a day, a time, a length and a plumber, or none of them.
    check ((day is null) = (at is null) and (at is null) = (minutes is null) and (minutes is null) = (plumber_id is null)),
    check (state <> 'to_schedule' or day is null),
    check (state not in ('scheduled', 'on_site', 'done') or day is not null),
    check ((arrived_at is not null) = (state in ('on_site', 'done'))),
    check ((arrived_at is null) = (arrival_entered_at is null)),
    check ((done_at is not null) = (state = 'done')),
    check ((done_at is null) = (done_entered_at is null)),
    check (done_at >= arrived_at)
);

create index job_day on job (day);
create index job_plumber on job (plumber_id, day);

-- The work a job is, from its estimate's lines in order: "Drain cleaning", "2 × Toilet rebuild".
create view job_work as
select j.id,
       coalesce(array_agg(case when l.quantity = 1 then l.name else l.quantity || ' × ' || l.name end
                          order by l.position) filter (where l.id is not null), '{}') as work
  from job j
  left join estimate_line l on l.estimate_id = j.estimate_id
 group by j.id;

create view job_list as
select j.id, j.number, j.number::text as reference, j.estimate_id, e.number as estimate_number,
       c.id as customer_id, c.name as customer_name, c.phone as customer_phone,
       c.send_texts and coalesce(c.phone, '') <> '' as customer_takes_texts,
       p.label as property_label, p.note as property_note,
       w.work as work_lines, array_to_string(w.work, ', ') as work,
       c.name || ': ' || array_to_string(w.work, ', ') as summary,
       j.state,
       case j.state when 'to_schedule' then 'To schedule' when 'on_site' then 'On site' else initcap(j.state) end
           as status,
       j.day as day_date, to_char(j.day, 'YYYY-MM-DD') as day, j.at as at_time, to_char(j.at, 'HH24:MI') as at,
       j.minutes, j.plumber_id, u.display_name as plumber_name,
       j.arrived_at, j.arrival_entered_at, j.done_at, j.done_entered_at,
       round((extract(epoch from j.done_at - j.arrived_at) / 3600)::numeric, 1)::float8 as hours_on_site,
       j.cancel_reason, j.version
  from job j
  join estimate e on e.id = j.estimate_id
  join customer c on c.id = e.customer_id
  join property_list p on p.id = e.property_id
  join job_work w on w.id = j.id
  left join roux_user u on u.id = j.plumber_id;

insert into roux_role_permission (role_id, permission)
select r.id, p.permission
  from roux_role r
 cross join (values ('jobs.read'), ('jobs.manage'), ('jobs.work')) as p (permission)
 where r.name = 'OWNER'
on conflict do nothing;

insert into roux_role_permission (role_id, permission)
select r.id, 'jobs.work' from roux_role r where r.name = 'PLUMBER'
on conflict do nothing;
