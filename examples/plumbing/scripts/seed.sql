-- Northside Plumbing's sample data, for a dev database the server has just migrated (sign in once first, or
-- start it with OWNER_EMAIL set, so an owner exists): five customers with a property each, and a price book.
-- psql "$DATABASE_URL" -f scripts/seed.sql
with o as (select id from roux_identity limit 1),
c as (
  insert into customer (name, email, phone, created_at, created_by, modified_at, modified_by)
  select n, e, p, now(), o.id, now(), o.id from o, (values
    ('Dana Diaz','dana.diaz@example.com','614-555-0142'),
    ('Marcus Reed',null,'614-555-0187'),
    ('Priya Shah','priya@example.com','614-555-0110'),
    ('Tom & Ellen Becker','beckers@example.com','614-555-0163'),
    ('Riverside Dental','office@riversidedental.example','614-555-0199')) v(n,e,p)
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
