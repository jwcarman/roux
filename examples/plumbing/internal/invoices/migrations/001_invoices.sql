-- Invoices: what a done job is billed. A draft copies its estimate's lines and the owner may add more; sending
-- fixes it, gives it the next number (INV-0001, no gaps among sent invoices) and a due date. A mistake is voided,
-- kept with its number, and reissued as a new draft. Payments are recorded against a sent invoice.

-- The last number given. One row, locked by each sending, so a number is given only when the sending commits:
-- a sequence would skip the numbers of transactions that rolled back.
create table invoice_counter (
    only_row boolean primary key default true check (only_row),
    last     integer not null default 0
);
insert into invoice_counter default values;

create table invoice (
    id                uuid        primary key default gen_random_uuid(),
    number            integer     unique,
    job_id            uuid        not null references job (id),
    state             text        not null default 'draft' check (state in ('draft', 'sent', 'void')),
    currency          text        not null,
    -- A percentage, copied from the job's estimate.
    tax_rate          numeric(6, 3) not null check (tax_rate >= 0 and tax_rate < 100),
    sent_on           date,
    due_on            date,
    voided_at         timestamptz,
    reissued_as_id    uuid        references invoice (id),
    version           bigint      not null default 0,
    created_at        timestamptz not null,
    created_by        uuid        not null references roux_identity (id),
    modified_at       timestamptz not null,
    modified_by       uuid        not null references roux_identity (id),
    check ((number is null) = (sent_on is null)),
    check ((sent_on is null) = (due_on is null)),
    check (state <> 'draft' or number is null),
    check (state = 'draft' or number is not null),
    check ((state = 'void') = (voided_at is not null)),
    check (reissued_as_id is null or state = 'void')
);

-- A job has one invoice standing at a time; a void one may sit beside its reissue.
create unique index invoice_job on invoice (job_id) where state <> 'void';

-- A line copies its name, price and taxable flag, as an estimate's does.
create table invoice_line (
    id                     uuid    primary key default gen_random_uuid(),
    invoice_id             uuid    not null references invoice (id),
    position               integer not null,
    price_item_id          uuid    references price_item (id),
    name                   text    not null check (char_length(name) between 1 and 120),
    description            text    not null default '' check (char_length(description) <= 500),
    unit_price_minor_units bigint  not null check (unit_price_minor_units >= 0),
    quantity               integer not null check (quantity between 1 and 999),
    taxable                boolean not null,
    unique (invoice_id, position)
);

create table payment (
    id                uuid        primary key default gen_random_uuid(),
    invoice_id        uuid        not null references invoice (id),
    amount_minor_units bigint     not null check (amount_minor_units > 0),
    paid_on           date        not null,
    method            text        not null check (method in ('Cash', 'Check', 'Card')),
    created_at        timestamptz not null,
    created_by        uuid        not null references roux_identity (id)
);

create index payment_invoice on payment (invoice_id);

create view invoice_line_list as
select l.id, l.invoice_id, l.position, l.name, l.description, l.quantity, l.taxable,
       to_money(l.unit_price_minor_units, i.currency) as unit_price,
       to_money(l.unit_price_minor_units * l.quantity, i.currency) as amount,
       i.state = 'draft' as can_remove
  from invoice_line l
  join invoice i on i.id = l.invoice_id;

-- Each invoice's sums in minor units, the tax worked out as an estimate's is.
create view invoice_amounts as
select i.id,
       coalesce((select sum(l.unit_price_minor_units * l.quantity) from invoice_line l where l.invoice_id = i.id), 0)::bigint
           as subtotal,
       round(coalesce((select sum(l.unit_price_minor_units * l.quantity) from invoice_line l
                        where l.invoice_id = i.id and l.taxable), 0) * i.tax_rate / 100)::bigint as tax,
       (select count(*) from invoice_line l where l.invoice_id = i.id)::integer as line_count,
       coalesce((select sum(p.amount_minor_units) from payment p where p.invoice_id = i.id), 0)::bigint as paid
  from invoice i;

-- Overdue needs today in the organization's zone, so the view says Sent and the service tells Sent from Overdue.
create view invoice_list as
select i.id, i.number, i.state, i.job_id, j.number as job_number, j.reference as job_reference, j.customer_id, j.customer_name, j.property_label,
       case when i.number is null then 'Draft' else 'INV-' || lpad(i.number::text, 4, '0') end as reference,
       case when i.state = 'draft' then 'Draft'
            when i.state = 'void' then 'Void'
            when a.subtotal + a.tax - a.paid = 0 then 'Paid'
            else 'Sent' end as status,
       to_money(a.subtotal, i.currency) as subtotal,
       to_money(a.tax, i.currency) as tax,
       to_money(a.subtotal + a.tax, i.currency) as total,
       to_money(a.paid, i.currency) as paid,
       to_money(a.subtotal + a.tax - a.paid, i.currency) as balance,
       a.subtotal + a.tax - a.paid as balance_minor_units,
       a.line_count,
       i.sent_on as sent_date, to_char(i.sent_on, 'YYYY-MM-DD') as sent_on,
       i.due_on as due_date, to_char(i.due_on, 'YYYY-MM-DD') as due_on,
       i.reissued_as_id, i.version, i.tax_rate, l.first_viewed_at as viewed_at,
       case d.state when 'delivered' then 'Delivered' when 'sent' then 'Sent' when 'sending' then 'Sending'
                    when 'not_delivered' then 'Not delivered' end as delivery,
       d.warning as delivery_warning, d.failure as delivery_failure
  from invoice i
  join job_list j on j.id = i.job_id
  join invoice_amounts a on a.id = i.id
  -- The live emailed link's first opening: "viewed by the customer". A new link starts it again.
  left join roux_link l on l.kind = 'invoice' and l.subject = i.id and l.revoked_at is null
  -- Whether the emails and texts sending it reached the customer: null until it is sent.
  left join roux_delivery d on d.about_kind = 'invoice' and d.about_id = i.id;

create view payment_list as
select p.id, p.invoice_id, p.paid_on as paid_date, to_char(p.paid_on, 'YYYY-MM-DD') as paid_on, p.method,
       to_money(p.amount_minor_units, i.currency) as amount, p.created_at
  from payment p
  join invoice i on i.id = p.invoice_id;

-- Done jobs with no invoice standing: what the owner has still to bill.
create view ready_to_invoice as
select j.id, j.reference, j.customer_name, j.property_label, j.work, j.done_at
  from job_list j
 where j.state = 'done'
   and not exists (select 1 from invoice i where i.job_id = j.id and i.state <> 'void');

insert into roux_role_permission (role_id, permission)
select r.id, p.permission
  from roux_role r
 cross join (values ('invoices.read'), ('invoices.write')) as p (permission)
 where r.name = 'OWNER'
on conflict do nothing;
