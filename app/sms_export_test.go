package app

import (
	"context"
	"slices"

	"github.com/jwcarman/roux/pgdb"
)

// SMSWith is SMSFromEnv with the number of texts the app defines given, for tests.
var SMSWith = smsFromEnv

// SMSProvider is the provider the module chose.
func SMSProvider(s *SMS) string { return s.provider }

// SMSRegion is where the module reads a number written without +.
func SMSRegion(s *SMS) string {
	if s == nil {
		return ""
	}
	return s.region
}

// MailProvider is the email provider the module chose.
func MailProvider(e *EmailLink) string { return e.provider }

// MigrateModules migrates the modules' tables on the kit's database, as Run does.
func MigrateModules(ctx context.Context, k *Kit, mods ...Module) error {
	all := slices.Clone(coreMigrations)
	for _, m := range mods {
		if mg, ok := m.(Migrator); ok {
			all = append(all, mg.Migrations()...)
		}
	}
	return pgdb.Migrate(ctx, k.Pool, all...)
}
