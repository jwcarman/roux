// Package estimates is what a job would cost a customer: lines from the price book or typed in, a
// subtotal, tax at the organization's rate and a total, all worked out on the server. A draft's lines
// change; once sent it is fixed, expires after ExpiresAfterDays, and is accepted or declined. Its
// endpoints are estimates.contract.json's.
package estimates

import (
	"context"
	"embed"
	"fmt"
	"strconv"
	"time"

	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/organization"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/pgdb"
)

//go:embed migrations/*.sql
var migrations embed.FS

// ExpiresAfterDays is how long a sent estimate stands: through this many days after the day it is
// sent, in the organization's zone.
const ExpiresAfterDays = 30

// Module is the estimates feature: its tables and its endpoints.
type Module struct {
	// Clock is the time changes are stamped with; time.Now when nil.
	Clock func() time.Time
}

func (Module) Name() string { return "estimates" }

func (Module) Migrations() []pgdb.Migration {
	return []pgdb.Migration{{Name: "estimates", FS: migrations, Dir: "migrations",
		After: []string{"roux-users", "roux-links", "roux-outbox", "app-roles", "customers", "pricebook"}}}
}

func (m Module) Mount(_ context.Context, k *app.Kit) error {
	now := m.Clock
	if now == nil {
		now = time.Now
	}
	rate, err := TaxRate(app.Getenv("TAX_RATE", "0"))
	if err != nil {
		return err
	}
	cqrs.Mount(k, Endpoints(Service{Clock: now, Organization: k.Organization, TaxRate: rate, Mail: k.Mail, SMS: k.SMS})...)
	return nil
}

// TaxRate reads a percentage (7.25) as the setting TAX_RATE gives it; anything else is an error
// naming the setting.
func TaxRate(s string) (string, error) {
	r, err := strconv.ParseFloat(s, 64)
	if err != nil || r < 0 || r >= 100 {
		return "", fmt.Errorf("estimates: TAX_RATE is %q; set it to the sales tax as a percentage from 0 to under 100 (7.25)", s)
	}
	return s, nil
}

// list is the estimates query's paginator over estimate_list, newest number first when asked.
var list = page.New(page.ListConfig[EstimatesSort, EstimateRow]{
	From: "estimate_list",
	Sorts: map[EstimatesSort][]page.Term{
		EstimatesSortNumber:   {page.By("number")},
		EstimatesSortCustomer: {page.By("lower(customer_name)"), page.By("number")},
		EstimatesSortTotal:    {page.By("total_minor_units"), page.By("number")},
	},
	DefaultSort: EstimatesSortNumber,
	Search:      []page.Field{page.Contains("reference"), page.Contains("customer_name"), page.Contains("property_label")},
})

// lines is the estimateLines query's paginator, in the order they were added.
var lines = page.New(page.ListConfig[EstimateLinesSort, EstimateLineRow]{
	From:        "estimate_line_list",
	Sorts:       map[EstimateLinesSort][]page.Term{EstimateLinesSortPosition: {page.By("position")}},
	DefaultSort: EstimateLinesSortPosition,
})

// orgContext is the organization as roux serves it.
type orgContext = func() organization.Context
