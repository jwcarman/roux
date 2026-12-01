package outbox_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/outbox"
)

type page struct {
	mux     *api.Mux
	pool    *pgxpool.Pool
	inbox   *outbox.Inbox
	bounced []string
	replies []string
}

func inboxPage(t *testing.T, schema string) *page {
	t.Helper()
	p := &page{mux: api.NewMux(), pool: migrated(t, schema)}
	p.inbox = &outbox.Inbox{Pool: p.pool, Clock: func() time.Time { return noon }}
	outbox.InboxRoutes(p.mux, p.inbox, outbox.InboxActions{
		Bounce: func(ctx context.Context, id uuid.UUID, address string) error {
			p.bounced = append(p.bounced, address)
			return outbox.Update(ctx, p.pool, id, outbox.Bounced, "bounced in the inbox", noon)
		},
		Reply: func(_ context.Context, from, body string) (string, error) {
			p.replies = append(p.replies, from+": "+body)
			return "You will get no more texts.", nil
		},
	})
	return p
}

// received is a message the inbox delivered, with its roux_message row.
func (p *page) received(t *testing.T, channel, to string) (inboxID, messageID uuid.UUID) {
	t.Helper()
	messageID = message(t, p.pool, outbox.About{Kind: "estimate", ID: uuid.New()}, channel, to, noon)
	var err error
	if channel == "email" {
		_, err = p.inbox.SendEmail(context.Background(), outbox.Email{ID: messageID, To: to, Subject: "Your estimate",
			Text: "See it at http://localhost:8080/e/1", HTML: "<p>See it</p>"})
	} else {
		_, err = p.inbox.SendText(context.Background(), outbox.Text{ID: messageID, To: to, Body: "On the way"})
	}
	if err != nil {
		t.Fatal(err)
	}
	update(t, p.pool, messageID, outbox.Sent, "") // as the outbox does once the inbox has it
	if err := p.pool.QueryRow(context.Background(), `select id from roux_inbox where message_id = $1`, messageID).Scan(&inboxID); err != nil {
		t.Fatal(err)
	}
	return inboxID, messageID
}

func (p *page) serve(r *http.Request) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	p.mux.ServeHTTP(w, r)
	return w
}

func TestTheInboxListsWhatWasSent(t *testing.T) {
	p := inboxPage(t, "outbox_page_list")
	p.received(t, "email", "dana@example.com")
	p.received(t, "text", "+16145550142")
	w := p.serve(httptest.NewRequest(http.MethodGet, "/api/roux/inbox/messages?to=Dana@Example.com", nil))
	var got []outbox.InboxMessage
	if err := json.NewDecoder(w.Body).Decode(&got); err != nil || w.Code != http.StatusOK {
		t.Fatalf("%d %v", w.Code, err)
	}
	if len(got) != 1 || got[0].Subject != "Your estimate" || got[0].Status != "sent" {
		t.Fatalf("%+v", got)
	}
	w = p.serve(httptest.NewRequest(http.MethodGet, "/api/roux/inbox/messages", nil))
	if !strings.Contains(w.Body.String(), `"messageId"`) || strings.Count(w.Body.String(), `"channel"`) != 2 {
		t.Fatalf("%s", w.Body)
	}
}

func TestTheInboxPageShowsEachMessage(t *testing.T) {
	p := inboxPage(t, "outbox_page_html")
	p.received(t, "email", "dana@example.com")
	p.received(t, "text", "+16145550142")
	w := p.serve(httptest.NewRequest(http.MethodGet, "/api/roux/inbox", nil))
	body := w.Body.String()
	for _, want := range []string{"Your estimate", "<iframe", `sandbox="allow-popups allow-popups-to-escape-sandbox"`, "&lt;base target=&#34;_blank&#34;&gt;", "&lt;p&gt;See it&lt;/p&gt;", `<a href="http://localhost:8080/e/1"`,
		"On the way", "16145550142", "sent", "/bounced", "/reply",
		`popovertarget="m-`, `popover id="m-`, `<span class="snippet">See it at http://localhost:8080/e/1</span>`} {
		if !strings.Contains(body, want) {
			t.Errorf("the page has no %q", want)
		}
	}
	if ct := w.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
		t.Fatalf("content type %q", ct)
	}
}

func TestTheInboxButtonsMoveTheMessage(t *testing.T) {
	p := inboxPage(t, "outbox_page_actions")
	email, emailMsg := p.received(t, "email", "dana@example.com")
	delivered, deliveredMsg := p.received(t, "email", "lee@example.com")
	text, textMsg := p.received(t, "text", "+16145550142")
	post := func(path string, form url.Values) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, path, strings.NewReader(form.Encode()))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		return p.serve(r)
	}

	if w := post("/api/roux/inbox/"+email.String()+"/bounced", nil); w.Code != http.StatusSeeOther || w.Header().Get("Location") != "/api/roux/inbox" {
		t.Fatalf("bounced: %d %q", w.Code, w.Header().Get("Location"))
	}
	if status(t, p.pool, emailMsg) != outbox.Bounced || len(p.bounced) != 1 || p.bounced[0] != "dana@example.com" {
		t.Fatalf("bounced: %s %v", status(t, p.pool, emailMsg), p.bounced)
	}
	post("/api/roux/inbox/"+delivered.String()+"/delivered", nil)
	if status(t, p.pool, deliveredMsg) != outbox.Delivered {
		t.Fatalf("delivered: %s", status(t, p.pool, deliveredMsg))
	}
	post("/api/roux/inbox/"+text.String()+"/failed", nil)
	if status(t, p.pool, textMsg) != outbox.Failed {
		t.Fatalf("failed: %s", status(t, p.pool, textMsg))
	}
	if w := post("/api/roux/inbox/"+text.String()+"/reply", url.Values{"body": {"STOP"}}); w.Code != http.StatusSeeOther ||
		len(p.replies) != 1 || p.replies[0] != "+16145550142: STOP" {
		t.Fatalf("reply: %d %v", w.Code, p.replies)
	}
	if w := post("/api/roux/inbox/"+uuid.NewString()+"/delivered", nil); w.Code != http.StatusNotFound {
		t.Fatalf("an unknown message: %d", w.Code)
	}
}

func TestASnippetIsTheTextsStartOnOneLine(t *testing.T) {
	long := "Hello Dana,\n\n" + strings.Repeat("word ", 40)
	got := outbox.Snippet(long)
	if strings.Contains(got, "\n") || !strings.HasPrefix(got, "Hello Dana, word word") || !strings.HasSuffix(got, "…") ||
		len([]rune(got)) != 101 {
		t.Fatalf("%q (%d)", got, len([]rune(got)))
	}
	if outbox.Snippet("Short one") != "Short one" {
		t.Fatal(outbox.Snippet("Short one"))
	}
}
