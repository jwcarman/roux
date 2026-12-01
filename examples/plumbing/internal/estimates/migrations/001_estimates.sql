-- Estimates: what a job would cost a customer at one of their properties. A draft's lines change;
-- once sent it is fixed, and the customer accepts or declines it before it expires.
create sequence estimate_number start 1001;

create table estimate (
    id             uuid        primary key default gen_random_uuid(),
    number         integer     not null unique default nextval('estimate_number'),
    customer_id    uuid        not null references customer (id),
    property_id    uuid        not null references property (id),
    state          text        not null default 'draft' check (state in ('draft', 'sent', 'accepted', 'declined')),
    currency       text        not null,
    -- A percentage, copied from the setting when the estimate is made.
    tax_rate       numeric(6, 3) not null check (tax_rate >= 0 and tax_rate < 100),
    sent_at        timestamptz,
    expires_on     date,
    decided_at     timestamptz,
    decline_reason text        check (char_length(decline_reason) <= 500),
    -- The name the customer typed to accept it by its emailed link; null when someone here recorded it.
    signed_by      text        check (char_length(signed_by) between 1 and 100),
    version        bigint      not null default 0,
    created_at     timestamptz not null,
    created_by     uuid        not null references roux_identity (id),
    modified_at    timestamptz not null,
    -- Null when the customer changed it by its emailed link (accepted or declined it).
    modified_by    uuid        references roux_identity (id),
    check ((state = 'draft') = (sent_at is null)),
    check ((state in ('accepted', 'declined')) = (decided_at is not null))
);

create index estimate_customer on estimate (customer_id);

-- A line copies its name, price and taxable flag (from the price book, or typed), so a price book
-- change later leaves the estimate as it was.
create table estimate_line (
    id                     uuid    primary key default gen_random_uuid(),
    estimate_id            uuid    not null references estimate (id),
    position               integer not null,
    price_item_id          uuid    references price_item (id),
    name                   text    not null check (char_length(name) between 1 and 120),
    description            text    not null default '' check (char_length(description) <= 500),
    unit_price_minor_units bigint  not null check (unit_price_minor_units >= 0),
    quantity               integer not null check (quantity between 1 and 999),
    taxable                boolean not null,
    unique (estimate_id, position)
);

create view estimate_line_list as
select l.id, l.estimate_id, l.position, l.name, l.description, l.quantity, l.taxable,
       to_money(l.unit_price_minor_units, e.currency) as unit_price,
       to_money(l.unit_price_minor_units * l.quantity, e.currency) as amount,
       e.state = 'draft' as can_remove
  from estimate_line l
  join estimate e on e.id = l.estimate_id;

-- Each estimate's sums in minor units: the tax is the taxable lines' sum at the rate, rounded half
-- away from zero once, on the sum.
create view estimate_amounts as
select e.id,
       coalesce(sum(l.unit_price_minor_units * l.quantity), 0)::bigint as subtotal,
       round(coalesce(sum(l.unit_price_minor_units * l.quantity) filter (where l.taxable), 0) * e.tax_rate / 100)::bigint
           as tax,
       count(l.id)::integer as line_count
  from estimate e
  left join estimate_line l on l.estimate_id = e.id
 group by e.id;

create view estimate_list as
select e.id, e.number, e.customer_id, c.name as customer_name, p.label as property_label,
       initcap(e.state) as status, e.tax_rate, e.expires_on as expires_date,
       to_char(e.expires_on, 'YYYY-MM-DD') as expires_on, e.decline_reason, e.signed_by, e.version,
       e.sent_at, e.decided_at,
       l.first_viewed_at as viewed_at,
       case d.state when 'delivered' then 'Delivered' when 'sent' then 'Sent' when 'sending' then 'Sending'
                    when 'not_delivered' then 'Not delivered' end as delivery,
       d.warning as delivery_warning, d.failure as delivery_failure,
       to_money(a.subtotal, e.currency) as subtotal,
       to_money(a.tax, e.currency) as tax,
       to_money(a.subtotal + a.tax, e.currency) as total,
       a.subtotal + a.tax as total_minor_units,
       a.line_count,
       e.number::text as reference
  from estimate e
  join customer c on c.id = e.customer_id
  join property_list p on p.id = e.property_id
  join estimate_amounts a on a.id = e.id
  -- The live emailed link's first opening: "viewed by the customer". A new link starts it again.
  left join roux_link l on l.kind = 'estimate' and l.subject = e.id and l.revoked_at is null
  -- Whether the emails and texts sending it reached the customer: null until it is sent.
  left join roux_delivery d on d.about_kind = 'estimate' and d.about_id = e.id;

insert into roux_role_permission (role_id, permission)
select r.id, p.permission
  from roux_role r
 cross join (values ('estimates.read'), ('estimates.write')) as p (permission)
 where r.name = 'OWNER'
on conflict do nothing;
