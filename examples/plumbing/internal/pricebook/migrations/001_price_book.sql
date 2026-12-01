-- The price book: the services the business offers at a fixed price. An item is retired, never
-- deleted, so the estimates and invoices that copied it read as they did.
create table price_item (
    id                uuid        primary key default gen_random_uuid(),
    name              text        not null check (char_length(name) between 1 and 120),
    description       text        not null default '' check (char_length(description) <= 500),
    price_minor_units bigint      not null check (price_minor_units >= 0),
    price_currency    text        not null,
    taxable           boolean     not null,
    retired_at        timestamptz,
    version           bigint      not null default 0,
    created_at        timestamptz not null,
    created_by        uuid        not null references roux_identity (id),
    modified_at       timestamptz not null,
    modified_by       uuid        not null references roux_identity (id)
);

create unique index price_item_name_key on price_item (lower(name));

create view price_item_list as
select i.id, i.name, i.description, i.taxable, i.version,
       to_money(i.price_minor_units, i.price_currency) as price,
       i.price_minor_units,
       case when i.retired_at is null then 'Active' else 'Retired' end as status,
       i.retired_at is null as can_retire,
       i.retired_at is not null as can_restore
  from price_item i;

insert into roux_role_permission (role_id, permission)
select r.id, p.permission
  from roux_role r
 cross join (values ('pricebook.read'), ('pricebook.manage')) as p (permission)
 where r.name = 'OWNER'
on conflict do nothing;
