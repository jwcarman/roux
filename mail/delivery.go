package mail

import (
	"embed"
	"errors"
	"fmt"
	"io/fs"

	"github.com/jwcarman/roux/outbox"
)

// Message is one email as a provider receives it: ID (its roux_message's), To, Subject, Text, HTML.
type Message = outbox.Email

// Provider delivers emails on the far side of the outbox: SMTP, Resend, or the inbox in development
// and test. Rendering and delivery are separate, so what the emails say can change without touching
// how they go out.
type Provider = outbox.EmailProvider

const layoutFile = "layout.html"

//go:embed templates
var stockFiles embed.FS

// Layout is the layout.html every email's HTML sits in: own's when it has one (the app's emails
// folder), roux's otherwise. Sign-in's emails and an app's own emails wear the same one.
func Layout(own fs.FS) (string, error) {
	if own != nil {
		b, err := fs.ReadFile(own, layoutFile)
		if err == nil {
			return string(b), nil
		}
		if !errors.Is(err, fs.ErrNotExist) {
			return "", fmt.Errorf("mail: reading %s from the app's emails: %w", layoutFile, err)
		}
	}
	b, err := fs.ReadFile(stockFiles, "templates/"+layoutFile)
	return string(b), err
}
