# Money

An amount is a whole number of the currency's minor units plus a currency, everywhere: Go, the
database, the wire and the browser. An app has one currency, `ORG_CURRENCY`.

## Rules

- No `float64` for an amount; never send major units (`150.0`) or a formatted string; never parse
  or do arithmetic on a formatted string.
- The server computes amounts it records (a payment = the server's price × periods); the browser
  only shows them.
- Store the amount a record was made at (a payment's amount, not the plan's price now).
- Sum in SQL over the minor units, then build `money.Money` from the sum and the app's currency.

## Names

- Setting: `ORG_CURRENCY=USD` (ISO 4217; an unknown code stops startup). The users module reads it
  into `k.Organization().Currency` (`*string`, nil when unset) and the browser's context.
- `money.Money{MinorUnits: 15000, Currency: "USD"}` (package `github.com/jwcarman/roux/money`):
  `money.Zero(cur)`, `m.Times(n)` and `m.Plus(o)` (each returns an error: overflow, or two
  currencies), `m.IsPositive()`, `m.Format(locale)` for server-written text (pass
  `k.Organization().Locale`). `money.Currency`, `money.ParseCurrency(code)`, `cur.Digits()`.
  JSON: `{ "minorUnits": 15000, "currency": "USD" }`; a missing or fractional `minorUnits` or an
  unknown currency is a `400`.
- Rules for `validate`: `money.Check(field, m, rules...)` returns a `problem.Violation` per failed
  rule: `money.In(cur)` (`Must be in USD`), `money.Positive` (`Must be more than 0`),
  `money.PositiveOrZero` (`Must not be negative`). A rule is a `money.Rule` (`func(Money) string`, ""
  when it passes); the messages are `money.MustBeMoreThanZero` and the others, and
  `money.MustBeIn(cur)`.
- Browser, `/money`: `Money`, `formatMoney(money)` (`"$150.00"`, organization's locale; a negative
  amount too), `timesMoney(money, n)`, `currencyPlacement(currency)` (`{ symbol: "$", side: "before" }`;
  `"€"`, `"after"` in de-DE: the organization's locale).
- The browser's currency: `organization().currency` (`"USD"`, or `null` without `ORG_CURRENCY`) and
  `organization().fractionDigits` (`2`), from `@jwcarman/roux-web/organization`. A zero to show
  before there are amounts is `{ minorUnits: 0, currency: organization().currency }`.
- Browser, `/form`: `money()` (a `MoneyRule`; `.positive()` ↔ `money.Positive`, `.optional()`; reads the
  amount as the organization's locale writes it: `1,234.50`, `1.234,50` in de-DE, a separator only where
  the locale puts one), `f.MoneyField` (`MoneyField`, `MoneyFieldProps`: `label`; the symbol a panel on
  the locale's side), `moneyInputOf(money)` for defaults (the locale's decimal mark, no separator).
- Contract: the `money` kind (`"price": "money"`, `"money?"`). The generated checks say `Must be an amount`
  (`money.MustBeAnAmount`), `Must not be negative`, `Must be in USD`; its input is a `cqrs.Priced`
  (`Amounts()`, `UseCurrency(cur)`), handed the organization's currency before the checks. SQL:
  `to_money(minor_units, currency)` (roux-users' migration) returns the two columns as one jsonb amount,
  `null` without minor units.

## Steps: an amount on a record

1. Migration: two columns per amount; the view returns them as one with `to_money`.

   ```sql
   price_minor_units bigint not null check (price_minor_units >= 0),
   price_currency    text   not null check (char_length(price_currency) = 3),
   -- the view
   to_money(p.price_minor_units, p.price_currency) as price,
   ```
   Optional: both columns nullable, `check ((price_currency is null) = (price_minor_units is null))`.
2. Contract: `"price": "money"` on the row type and the command's input (`"money?"` when optional), then
   `make generate`. The checks (an amount, not negative, the organization's currency) are generated.
3. `ORG_CURRENCY` set wherever the app runs (without it the app stops at startup, naming it). Three
   lines, each beside its file's other settings:
   - `scripts/dev.sh`, after `default SUPERADMIN_NAME Owner`: `default ORG_CURRENCY USD`
   - `compose.yaml`, the `app` service's `environment`, after `SUPERADMIN_NAME`: `ORG_CURRENCY: USD`
   - `e2e/run.sh`, in the server's settings, after `SUPERADMIN_NAME="$SUPERADMIN_NAME"`: `ORG_CURRENCY=USD`
4. Service: write `in.Price.MinorUnits, in.Price.Currency` (for an optional one, `nil` for both when it
   is `nil`); the view's `price` column scans into the row's `money.Money`.
5. Surface: a `MoneyInput` sent as the input, its draft `null`, `"min": 0` for a price (`forms.md`). A React form: `money()` in
   its schema, `moneyInputOf(record.price)` for its default, `f.MoneyField`.
6. Table column: `format: "money"` (`components.md`); elsewhere `formatMoney(price)`.

## Check

Go test: a price in another currency is a field error `Must be in USD`, a negative one `Must not be
negative`, text `Must be an amount`; one saved reads back as `{ "minorUnits": 15050, "currency": "USD" }`.
Vitest: typing `150.50` sends `{ "minorUnits": 15050, "currency": "USD" }`. rouxtest's organization deals
in USD.

## Pitfalls

- `numeric` or `real` columns for an amount: store `bigint` minor units.
- Without `ORG_CURRENCY` an app whose contract takes money doesn't start; set it in dev, compose and
  e2e (step 3).
- An amount column read without `to_money` (two columns into one field): the scan fails; return it from
  the view as `to_money(...) as price`.
- `Plus` of two currencies and `Times` past `int64` return errors: return them, don't ignore them.
