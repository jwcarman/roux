package mail

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
)

// Message is one email to send.
type Message struct {
	To      string
	Subject string
	Text    string
	HTML    string
}

// Sender delivers emails: SMTP in an app, a capture in tests. Rendering and delivery are separate, so
// what the emails say can change without touching how they go out.
type Sender interface {
	Send(ctx context.Context, m Message) error
}

// SenderFunc adapts a function to Sender.
type SenderFunc func(ctx context.Context, m Message) error

// Send calls f.
func (f SenderFunc) Send(ctx context.Context, m Message) error { return f(ctx, m) }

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
