-- The texts an app sent, with what the provider last said of each (queued, sent, delivered, failed).
create table roux_sms_message (
    id          uuid        primary key default gen_random_uuid(),
    provider_id text        not null unique,
    to_number   text        not null,
    body        text        not null,
    sent_at     timestamptz not null,
    status      text        not null default 'sent'
);

-- The numbers that replied STOP (or another stop word): none of the app's texts go to them until they reply START.
create table roux_sms_opt_out (
    number text        primary key,
    at     timestamptz not null,
    word   text        not null
);
