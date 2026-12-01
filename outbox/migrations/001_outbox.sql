-- What the app sent, never its content: "estimate 1042 to dana@example.com by email", and what the
-- provider last said of it. The content travels in the River job, which is gone soon after delivery.
create table roux_message (
    id          uuid        primary key,
    about_kind  text        not null,
    about_id    uuid        not null,
    channel     text        not null check (channel in ('email', 'text')),
    name        text        not null,
    to_address  text        not null,
    provider    text,
    provider_id text,
    status      text        not null default 'queued'
                check (status in ('queued', 'sent', 'delivered', 'bounced', 'failed')),
    reason      text,
    queued_at   timestamptz not null,
    updated_at  timestamptz not null,
    -- The order messages were queued in, where queued_at ties (one transaction, or one instant).
    seq         bigint      generated always as identity
);

create index roux_message_about on roux_message (about_kind, about_id);
create index roux_message_provider on roux_message (provider_id);

-- What the inbox provider received: the whole message, for the inbox page in development and test.
-- Empty wherever a real provider delivers.
create table roux_inbox (
    id         uuid        primary key,
    message_id uuid        not null,
    channel    text        not null check (channel in ('email', 'text')),
    to_address text        not null,
    subject    text        not null default '',
    body_text  text        not null default '',
    body_html  text        not null default '',
    at         timestamptz not null
);

create index roux_inbox_to on roux_inbox (lower(to_address));

-- A record's delivery, from each channel's latest message about it: the best any channel reached
-- (delivered, sent, sending; not_delivered only when every one bounced or failed), a warning naming
-- each channel that failed while another got through, and the failure when none did.
create view roux_delivery as
with latest as (
    select distinct on (about_kind, about_id, channel) about_kind, about_id, channel, to_address, status
    from roux_message
    order by about_kind, about_id, channel, queued_at desc, seq desc
), words as (
    select about_kind, about_id, status,
           case when status in ('bounced', 'failed') then
               case channel when 'email' then 'Email' else 'Text' end || ' to ' || to_address || ' ' || status
           end as trouble,
           channel
    from latest
), rolled as (
    select about_kind, about_id,
           case
               when bool_or(status = 'delivered') then 'delivered'
               when bool_or(status = 'sent') then 'sent'
               when bool_or(status = 'queued') then 'sending'
               else 'not_delivered'
           end as state,
           string_agg(trouble, '; ' order by channel) as troubles
    from words
    group by about_kind, about_id
)
select about_kind, about_id, state,
       case when state <> 'not_delivered' then troubles end as warning,
       case when state = 'not_delivered' then troubles end as failure
from rolled;
