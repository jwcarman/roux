-- The addresses no email may go to: one hard-bounced, or its owner marked an email as spam. Keyed by
-- the address in lower case; a corrected address is another key, so correcting it is the way out.
create table roux_mail_suppression (
    address text        primary key,
    at      timestamptz not null,
    reason  text        not null
);
