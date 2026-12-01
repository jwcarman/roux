package users_test

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/rouxtest"
)

// roux-users gives every app to_money: a contract's money result is one column, to_money(minor_units, currency): pgx reads it into money.Money,
// and a null amount (no minor units) into a nil *money.Money.
func TestToMoneyIsAColumnPgxReadsIntoMoney(t *testing.T) {
	a := rouxtest.New(t, "users_to_money")
	ctx := context.Background()
	for _, stmt := range []string{
		`create table priced (name text, price_minor_units bigint not null, price_currency text not null,
		 tip_minor_units bigint, tip_currency text)`,
		`insert into priced values ('Kettle', 4500, 'USD', null, null), ('Mug', 0, 'JPY', 150, 'JPY')`,
	} {
		if _, err := a.Pool.Exec(ctx, stmt); err != nil {
			t.Fatal(err)
		}
	}
	type row struct {
		Name  string       `db:"name"`
		Price money.Money  `db:"price"`
		Tip   *money.Money `db:"tip"`
	}
	rows, err := a.Pool.Query(ctx, `select name, to_money(price_minor_units, price_currency) as price,
		to_money(tip_minor_units, tip_currency) as tip from priced order by name`)
	if err != nil {
		t.Fatal(err)
	}
	got, err := pgx.CollectRows(rows, pgx.RowToStructByName[row])
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Price != (money.Money{MinorUnits: 4500, Currency: "USD"}) || got[0].Tip != nil ||
		got[1].Price != (money.Money{MinorUnits: 0, Currency: "JPY"}) || *got[1].Tip != (money.Money{MinorUnits: 150, Currency: "JPY"}) {
		t.Errorf("rows = %+v", got)
	}
}
