package outbox

import (
	"context"
	_ "embed" // the page's template
	"errors"
	"html/template"
	"net/http"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/problem"
)

// InboxPath is the inbox page: every email and text the inbox provider received, with buttons that
// play what a real provider would report.
const InboxPath = "/api/roux/inbox"

// InboxActions are what the inbox page's buttons do beyond moving a message's status. The email and
// SMS modules fill them in, so the outbox does not depend on mail or sms.
type InboxActions struct {
	// Bounce marks the email bounced and suppresses its address, as a provider's hard bounce does.
	// nil: the message is only marked bounced.
	Bounce func(ctx context.Context, messageID uuid.UUID, address string) error
	// Reply answers as if the number a text went to had replied with body (STOP, START, HELP), and
	// returns the answer. nil: texts have no reply box.
	Reply func(ctx context.Context, from, body string) (string, error)
}

//go:embed templates/inbox.html
var inboxHTML string

var urls = regexp.MustCompile(`https?://[^\s<>"']+`)

// linked is text, escaped, with each URL in it a link.
func linked(text string) template.HTML {
	var b strings.Builder
	last := 0
	for _, at := range urls.FindAllStringIndex(text, -1) {
		b.WriteString(template.HTMLEscapeString(text[last:at[0]]))
		u := template.HTMLEscapeString(text[at[0]:at[1]])
		b.WriteString(`<a href="` + u + `" target="_blank" rel="noopener">` + u + `</a>`)
		last = at[1]
	}
	b.WriteString(template.HTMLEscapeString(text[last:]))
	return template.HTML(b.String()) // every piece of text is escaped above
}

// framed is an email's HTML as the inbox's frame shows it: its links open in a new tab, since the
// sandbox (no scripts, no same origin) keeps the frame itself from navigating.
func framed(html string) string { return `<base target="_blank">` + html }

// snippetLength is how much of a message's text its line in the list shows, as a mail client does.
const snippetLength = 100

// snippet is the start of text on one line: its whitespace collapsed, cut at snippetLength with an ellipsis.
func snippet(text string) string {
	r := []rune(strings.Join(strings.Fields(text), " "))
	if len(r) <= snippetLength {
		return string(r)
	}
	return string(r[:snippetLength]) + "…"
}

var inboxPage = template.Must(template.New("inbox").
	Funcs(template.FuncMap{"linked": linked, "framed": framed, "snippet": snippet}).Parse(inboxHTML))

// InboxRoutes serves the inbox page, its messages as JSON (?to= one address or number), and its buttons.
// They are open to anyone who reaches the server: the inbox is for development and test data only.
func InboxRoutes(mux *api.Mux, inbox *Inbox, actions InboxActions) {
	mux.HandleRoux("GET "+InboxPath, func(w http.ResponseWriter, r *http.Request) error {
		all, err := inbox.Messages(r.Context(), r.URL.Query().Get("to"))
		if err != nil {
			return err
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		return inboxPage.Execute(w, struct {
			Messages []InboxMessage
			To       string
			Reply    bool
		}{all, r.URL.Query().Get("to"), actions.Reply != nil})
	})
	mux.HandleRoux("GET "+InboxPath+"/messages", func(w http.ResponseWriter, r *http.Request) error {
		all, err := inbox.Messages(r.Context(), r.URL.Query().Get("to"))
		if err != nil {
			return err
		}
		return api.JSON(w, http.StatusOK, all)
	})
	act := func(do func(r *http.Request, m InboxMessage) error) api.HandlerFunc { return inboxAction(inbox, do) }
	move := func(s Status, reason string) api.HandlerFunc {
		return act(func(r *http.Request, m InboxMessage) error {
			return Update(r.Context(), inbox.Pool, m.MessageID, s, reason, inbox.Clock())
		})
	}
	mux.HandleRoux("POST "+InboxPath+"/{id}/delivered", move(Delivered, ""))
	mux.HandleRoux("POST "+InboxPath+"/{id}/failed", move(Failed, "failed in the inbox"))
	mux.HandleRoux("POST "+InboxPath+"/{id}/bounced", act(func(r *http.Request, m InboxMessage) error {
		if actions.Bounce == nil || m.Channel != "email" {
			return Update(r.Context(), inbox.Pool, m.MessageID, Bounced, "bounced in the inbox", inbox.Clock())
		}
		return actions.Bounce(r.Context(), m.MessageID, m.To)
	}))
	mux.HandleRoux("POST "+InboxPath+"/{id}/reply", act(actions.reply))
}

// inboxAction is a button on one message: do, then back to the inbox; a message not there is a 404.
func inboxAction(inbox *Inbox, do func(r *http.Request, m InboxMessage) error) api.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		id, err := uuid.Parse(r.PathValue("id"))
		if err != nil {
			return problem.NotFound("No such message in the inbox")
		}
		m, err := inbox.message(r.Context(), id)
		if errors.Is(err, pgx.ErrNoRows) {
			return problem.NotFound("No such message in the inbox")
		}
		if err != nil {
			return err
		}
		if err := do(r, m); err != nil {
			return err
		}
		http.Redirect(w, r, InboxPath, http.StatusSeeOther)
		return nil
	}
}

// reply answers a text as its recipient would, with the form's body.
func (actions InboxActions) reply(r *http.Request, m InboxMessage) error {
	if actions.Reply == nil || m.Channel != "text" {
		return problem.BadRequest("Only a text can be replied to, and only with texting on")
	}
	body := r.FormValue("body")
	if strings.TrimSpace(body) == "" {
		return problem.InvalidField("body", "Write the reply")
	}
	_, err := actions.Reply(r.Context(), m.To, body)
	return err
}
