-- Northside Plumbing's sample data, for a dev database the server has just migrated (sign in once first, or
-- start it with OWNER_EMAIL set, so an owner exists): five customers with a property each, a price book, six
-- months of estimates, two plumbers, the jobs the accepted estimates sold, and invoices and payments for the done ones.
-- psql "$DATABASE_URL" -f scripts/seed.sql
with o as (select id from roux_identity limit 1),
c as (
  insert into customer (name, email, phone, send_texts, created_at, created_by, modified_at, modified_by)
  select n, e, p, t, now(), o.id, now(), o.id from o, (values
    ('Dana Diaz','dana.diaz@example.com','614-555-0142',true),
    ('Marcus Reed',null,'614-555-0187',false),
    ('Priya Shah','priya@example.com','614-555-0110',true),
    ('Tom & Ellen Becker','beckers@example.com','614-555-0163',false),
    ('Riverside Dental','office@riversidedental.example','614-555-0199',false)) v(n,e,p,t)
  returning id, name, created_by)
insert into property (customer_id, address, city, postal_code, note, created_at, created_by)
select c.id, a, ci, pc, nt, now(), c.created_by from c join (values
  ('Dana Diaz','12 Elm St','Columbus','43215','Dog in the yard'),
  ('Marcus Reed','480 Oak Ave','Worthington','43085',''),
  ('Priya Shah','77 Birch Rd','Dublin','43017','Gate code 4411'),
  ('Tom & Ellen Becker','9 Ash Ct','Westerville','43081',''),
  ('Riverside Dental','2100 River Rd, Suite 4','Columbus','43221','Enter by the back door')) v(n,a,ci,pc,nt) on v.n = c.name;
insert into price_item (name, description, price_minor_units, price_currency, taxable, created_at, created_by, modified_at, modified_by)
select n, d, p, 'USD', t, now(), o.id, now(), o.id from (select id from roux_identity limit 1) o, (values
  ('Service call','Trip and the first half hour on site',8900,false),
  ('Drain cleaning','Clear one drain with a cable machine',18900,false),
  ('Faucet install','Customer-supplied faucet, one sink',22500,false),
  ('Toilet rebuild','Flapper, fill valve and seals',16500,true),
  ('Water heater flush','Drain, flush and refill a tank heater',15000,false),
  ('Garbage disposal install','1/2 HP disposal, parts and labor',38500,true),
  ('Sump pump replacement','1/3 HP pump, parts and labor',64500,true)) v(n,d,p,t);
update price_item set retired_at = now() where name = 'Water heater flush';

-- Six months of estimates for the dashboard: three to five sent in each of the five months before this
-- one, about two in three accepted four days later and the rest declined, and three sent this month
-- still open. Each customer's property and lines from the price book, in a fixed pattern (no random).
with o as (select id from roux_identity limit 1),
picks as (
  select m, k, (m + k) % 5 as who, (m * k) % 6 as what, (m + k) % 3 = 0 as declined
    from generate_series(1, 5) m, generate_series(1, 5) k
   where k <= 3 + m % 3
),
customers as (select id, row_number() over (order by name) - 1 as n from customer),
e as (
  insert into estimate (customer_id, property_id, state, currency, tax_rate, sent_at, expires_on, decided_at,
                        created_at, created_by, modified_at, modified_by)
  select c.id, p.id, case when declined then 'declined' else 'accepted' end, 'USD', 7.25, sent, sent::date + 30,
         sent + interval '4 days', sent, o.id, sent + interval '4 days', o.id
    from picks
    join o on true
    join customers c on c.n = picks.who
    join property p on p.customer_id = c.id
    cross join lateral (select date_trunc('month', now()) - make_interval(months => m) + make_interval(days => k * 5, hours => 10) as sent) s
  returning id, (extract(day from sent_at)::int / 5 + extract(month from sent_at)::int) % 6 as what)
insert into estimate_line (estimate_id, position, price_item_id, name, description, unit_price_minor_units, quantity, taxable)
select e.id, l.position, i.id, i.name, i.description, i.price_minor_units, l.quantity, i.taxable
  from e
  cross join lateral (values (1, e.what, 1), (2, (e.what + 2) % 6, 1 + e.what % 2)) l(position, item, quantity)
  join (select id, name, description, price_minor_units, taxable, row_number() over (order by name) - 1 as n
          from price_item where retired_at is null) i on i.n = l.item;

with o as (select id from roux_identity limit 1),
customers as (select id, row_number() over (order by name) - 1 as n from customer),
e as (
  insert into estimate (customer_id, property_id, state, currency, tax_rate, sent_at, expires_on,
                        created_at, created_by, modified_at, modified_by)
  select c.id, p.id, 'sent', 'USD', 7.25, now() - make_interval(days => k), (now() - make_interval(days => k))::date + 30,
         now() - make_interval(days => k), o.id, now() - make_interval(days => k), o.id
    from generate_series(0, 2) k
    join o on true
    join customers c on c.n = k + 1
    join property p on p.customer_id = c.id
  returning id, number % 6 as what)
insert into estimate_line (estimate_id, position, price_item_id, name, description, unit_price_minor_units, quantity, taxable)
select e.id, 1, i.id, i.name, i.description, i.price_minor_units, 1, i.taxable
  from e
  join (select id, name, description, price_minor_units, taxable, row_number() over (order by name) - 1 as n
          from price_item where retired_at is null) i on i.n = e.what;

-- Two plumbers, who sign in by email link (rosa@example.com, tom@example.com).
with people as (
  select gen_random_uuid() as id, gen_random_uuid() as credential, n, e
    from (values ('Rosa Diaz', 'rosa@example.com'), ('Tom Becker', 'tom@example.com')) v(n, e)
),
i as (insert into roux_identity (id, status, created_at, updated_at) select id, 'ACTIVE', now(), now() from people returning id),
c as (insert into roux_email_credential (id, address) select credential, e from people returning id),
ci as (insert into roux_credential_identity (credential_id, identity_id) select credential, id from people returning 1),
u as (
  insert into roux_user (id, version, display_name, created_date, modified_date)
  select id, 0, n, now(), now() from people returning id)
insert into roux_identity_role (identity_id, role_id)
select p.id, r.id from people p join roux_role r on r.name = 'PLUMBER';

-- A job for each accepted estimate, newest decided first: the two newest wait to be scheduled; the next six are
-- booked from today on (Rosa has one this afternoon); the rest are done, a few days after they were accepted, every
-- fourth one checked in late (entered 40 minutes after the time claimed). Times are New York's, as dev.sh's
-- ORG_TIME_ZONE is.
with o as (select id from roux_identity order by created_at limit 1),
plumbers as (
  select u.id, row_number() over (order by u.display_name) - 1 as n
    from roux_user u join roux_identity_role ir on ir.identity_id = u.id join roux_role r on r.id = ir.role_id
   where r.name = 'PLUMBER'),
sold as (
  select e.id, e.decided_at, row_number() over (order by e.decided_at desc, e.number) as rn
    from estimate e where e.state = 'accepted'),
plan as (
  select s.*, p.id as plumber,
         case when rn <= 2 then 'to_schedule' when rn <= 8 then 'scheduled' else 'done' end as state,
         case when rn <= 2 then null
              when rn <= 8 then current_date + (array[0, 0, 1, 2, 7, 9])[rn - 2]
              else (s.decided_at + interval '3 days')::date end as day,
         case when rn <= 2 then null
              when rn <= 8 then (array['13:00', '09:00', '10:00', '14:00', '08:00', '11:00'])[rn - 2]::time
              else time '08:00' + make_interval(hours => (rn % 3)::int * 2) end as at,
         case when rn <= 2 then null else 60 + (rn % 4) * 30 end as minutes
    from sold s
    join plumbers p on p.n = s.rn % 2),
times as (
  select plan.*,
         case when state = 'done' then ((day + at) at time zone 'America/New_York') + make_interval(mins => (rn % 3)::int * 10) end as arrived,
         case when state = 'done' then ((day + at) at time zone 'America/New_York')
                                    + make_interval(mins => ((rn % 3) * 10 + minutes + ((rn % 5) - 2) * 15)::int) end as finished
    from plan)
insert into job (estimate_id, state, day, at, minutes, plumber_id, arrived_at, arrival_entered_at, done_at,
                 done_entered_at, created_at, created_by, modified_at, modified_by)
select t.id, t.state, t.day, t.at, t.minutes, case when t.state <> 'to_schedule' then t.plumber end,
       t.arrived, t.arrived + case when t.rn % 4 = 0 then interval '40 minutes' else interval '1 minute' end,
       t.finished, t.finished + interval '2 minutes', t.decided_at, o.id, t.decided_at, o.id
  from times t join o on true;

-- Invoices for the done jobs, oldest first: the two done most recently wait to be invoiced, the next is a draft, and
-- the rest were sent the day after the job, numbered in that order. In each three, one is paid in full and one paid
-- half, twelve to eighteen days after sending, and one is unpaid, so it is overdue once thirty days have passed.
with o as (select id from roux_identity order by created_at limit 1),
done as (
  select j.id, j.estimate_id, j.day, row_number() over (order by j.day desc, j.number desc) as rn
    from job j where j.state = 'done'),
billed as (
  select d.*, rn = 3 as draft,
         case when rn > 3 then row_number() over (partition by rn > 3 order by d.day, d.rn desc) end as n
    from done d where rn > 2)
insert into invoice (number, job_id, state, currency, tax_rate, sent_on, due_on, created_at, created_by, modified_at,
                     modified_by)
select b.n, b.id, case when b.draft then 'draft' else 'sent' end, e.currency, e.tax_rate,
       case when not b.draft then least(b.day + 1, current_date) end,
       case when not b.draft then least(b.day + 1, current_date) + 30 end,
       b.day + time '18:00', o.id, b.day + time '18:00', o.id
  from billed b join estimate e on e.id = b.estimate_id join o on true;

insert into invoice_line (invoice_id, position, price_item_id, name, description, unit_price_minor_units, quantity, taxable)
select i.id, l.position, l.price_item_id, l.name, l.description, l.unit_price_minor_units, l.quantity, l.taxable
  from invoice i join job j on j.id = i.job_id join estimate_line l on l.estimate_id = j.estimate_id;

update invoice_counter set last = (select coalesce(max(number), 0) from invoice) where only_row;

with o as (select id from roux_identity order by created_at limit 1)
insert into payment (invoice_id, amount_minor_units, paid_on, method, created_at, created_by)
select i.id,
       case when i.number % 3 = 2 then (a.subtotal + a.tax) / 2 else a.subtotal + a.tax end,
       least(i.sent_on + 12 + i.number % 7, current_date),
       (array['Check', 'Card', 'Cash'])[i.number % 3 + 1],
       now(), o.id
  from invoice i join invoice_amounts a on a.id = i.id join o on true
 where i.state = 'sent' and i.number % 3 <> 0;
