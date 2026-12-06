package main

import (
	"embed"
	"io/fs"

	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/cqrs"

	"plumbing/internal/customers"
	"plumbing/internal/estimates"
	"plumbing/internal/invoices"
	"plumbing/internal/jobs"
	"plumbing/internal/pricebook"
)

// modules is the list of what this application is made of: the features it turns on, and its
// own. Add a line to turn a feature on. Each stock module reads its settings from the
// environment; the optional ones (passkeys, API keys, providers, bearer tokens) are nil when
// their setting is not there, and one that needs another takes it.
func modules(k *app.Kit) ([]app.Module, error) {
	var mods []app.Module
	emails, err := fs.Sub(emailFiles, "emails")
	if err != nil {
		return nil, err
	}
	email, err := app.EmailLinkFromEnv(k.AppName, emails)
	if err != nil {
		return nil, err
	}
	texts, err := app.SMSFromEnv(email)
	if err != nil {
		return nil, err
	}
	members := app.UsersFromEnv(email)
	passkeys, err := app.PasskeysFromEnv(k.AppName, email)
	if err != nil {
		return nil, err
	}
	keys, err := app.APIKeysFromEnv(email)
	if err != nil {
		return nil, err
	}
	providers, err := app.OIDCFromEnv(email, members)
	if err != nil {
		return nil, err
	}
	tokens, err := app.JWTFromEnv(email)
	if err != nil {
		return nil, err
	}
	mods = append(mods, email, texts, members, cqrs.Module{}, customers.Module{}, pricebook.Module{},
		estimates.Module{}, jobs.Module{}, invoices.Module{})
	if passkeys != nil {
		mods = append(mods, passkeys)
	}
	if keys != nil {
		mods = append(mods, keys)
	}
	if providers != nil {
		mods = append(mods, providers)
	}
	if tokens != nil {
		mods = append(mods, tokens)
	}
	return mods, nil
}

// emailFiles is this application's wording for roux's emails (emails/README.md).
//
//go:embed emails
var emailFiles embed.FS
