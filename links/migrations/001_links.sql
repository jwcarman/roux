-- Emailed links: each opens one record (kind and subject) to whoever holds its token, with no sign-in.
-- token_hash is the SHA-256 of the token; the token itself is never stored. A record has at most one
-- live link (revoked_at is null): issuing another revokes it. first_viewed_at is when the live link was
-- first opened, which an app's views may read ("viewed by the customer").
create table roux_link (
    token_hash      varchar(64)  primary key,
    kind            varchar(50)  not null,
    subject         uuid         not null,
    issued_at       timestamptz  not null,
    revoked_at      timestamptz,
    first_viewed_at timestamptz
);
create unique index roux_link_live_idx on roux_link (kind, subject) where revoked_at is null;
