-- The numbers that replied STOP (or another stop word): none of the app's texts go to them until they reply START.
create table roux_sms_opt_out (
    number text        primary key,
    at     timestamptz not null,
    word   text        not null
);
