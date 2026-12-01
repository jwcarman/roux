-- The business's customers, and the properties (service addresses) each has.
create table customer (
    id          uuid        primary key default gen_random_uuid(),
    name        text        not null check (char_length(name) between 1 and 120),
    email       text        check (char_length(email) <= 254),
    phone       text        check (char_length(phone) <= 40),
    -- The customer agreed to texts at this phone (a phone may be a landline, and US rules want consent).
    send_texts  boolean     not null default false,
    version     bigint      not null default 0,
    created_at  timestamptz not null,
    created_by  uuid        not null references roux_identity (id),
    modified_at timestamptz not null,
    modified_by uuid        not null references roux_identity (id)
);

create table property (
    id          uuid        primary key default gen_random_uuid(),
    customer_id uuid        not null references customer (id),
    address     text        not null check (char_length(address) between 1 and 200),
    city        text        not null check (char_length(city) between 1 and 80),
    postal_code text        not null check (char_length(postal_code) between 1 and 20),
    note        text        not null default '' check (char_length(note) <= 500),
    created_at  timestamptz not null,
    created_by  uuid        not null references roux_identity (id)
);

create index property_customer on property (customer_id);

-- A property as one line, as lists and choices show it.
create view property_list as
select p.id, p.customer_id, p.address, p.city, p.postal_code, p.note, p.created_at,
       p.address || ', ' || p.city as label
  from property p;

-- The list: one row per customer, with how many properties and the first one's address.
create view customer_list as
select c.id, c.name, c.email, c.phone, c.send_texts, c.version,
       (select count(*) from property p where p.customer_id = c.id)::integer as property_count,
       (select p.label from property_list p where p.customer_id = c.id order by p.created_at, p.id limit 1)
           as first_address
  from customer c;

-- Customers are the owner's: plumbers see a job's address, never the customer list.
insert into roux_role_permission (role_id, permission)
select r.id, p.permission
  from roux_role r
 cross join (values ('customers.read'), ('customers.write')) as p (permission)
 where r.name = 'OWNER'
on conflict do nothing;
