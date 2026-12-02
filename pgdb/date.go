package pgdb

import (
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

// dateCodec is Postgres's date codec that also reads a date into a string, as the wire answers it
// ("2026-11-17", what a contract's date field holds), so a lookup scans a date column straight into
// the contract's struct. Every other read and every write is pgx's own.
type dateCodec struct{ pgtype.DateCodec }

func (c dateCodec) PlanScan(m *pgtype.Map, oid uint32, format int16, target any) pgtype.ScanPlan {
	if _, ok := target.(*string); ok {
		return dateToString{read: c.DateCodec.PlanScan(m, oid, format, &pgtype.Date{})}
	}
	return c.DateCodec.PlanScan(m, oid, format, target)
}

// dateToString reads the date as pgx does, then writes it as YYYY-MM-DD; infinity as Postgres spells it.
type dateToString struct{ read pgtype.ScanPlan }

func (p dateToString) Scan(src []byte, target any) error {
	var d pgtype.Date
	if err := p.read.Scan(src, &d); err != nil {
		return err
	}
	s := target.(*string)
	switch d.InfinityModifier {
	case pgtype.Infinity:
		*s = "infinity"
	case pgtype.NegativeInfinity:
		*s = "-infinity"
	default:
		*s = d.Time.Format(time.DateOnly)
	}
	return nil
}
