-- An amount as a contract's result carries it, {"minorUnits": 4500, "currency": "USD"}, from the two columns
-- that keep it: select to_money(price_minor_units, price_currency) as price. No minor units is no amount (null).
-- It is roux-users' because every feature's migrations run after roux-users.
create function to_money(minor_units bigint, currency text) returns jsonb
    language sql immutable parallel safe
    return case when minor_units is null then null
                else jsonb_build_object('minorUnits', minor_units, 'currency', currency) end;
