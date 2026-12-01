package estimates_test

import (
	"context"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/jwcarman/roux/authn/authntest"

	"plumbing/internal/customers"
	"plumbing/internal/estimates"
)

var estimateLink = regexp.MustCompile(`/customer/estimate/([A-Za-z0-9_-]+)`)

// sent makes an estimate of two lines and sends it, answering its id and the token its email carries.
func (f *fx) sent(t *testing.T) (string, string) {
	t.Helper()
	id := f.draft(t)
	f.line(t, id, f.taxable, 1)
	f.line(t, id, f.untaxed, 2)
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": id}).Want(t, 200, "send")
	return id, f.lastToken(t)
}

// lastToken is the token in the last email sent.
func (f *fx) lastToken(t *testing.T) string {
	t.Helper()
	sent := f.Emails()
	if len(sent) == 0 {
		t.Fatal("no email was sent")
	}
	m := estimateLink.FindStringSubmatch(sent[len(sent)-1].Text)
	if m == nil {
		t.Fatalf("the email has no link: %s", sent[len(sent)-1].Text)
	}
	return m[1]
}

func (f *fx) customerView(t *testing.T, token string) estimates.CustomerEstimate {
	t.Helper()
	var e estimates.CustomerEstimate
	f.Browser().Get("/api/queries/customerEstimate?token="+token).Want(t, 200, "the customer's estimate").Decode(t, &e)
	return e
}

func TestSendingEmailsTheCustomerALinkToTheirEstimate(t *testing.T) {
	f := setup(t)
	id, token := f.sent(t)

	sent := f.Emails()
	if len(sent) != 1 || sent[0].To != "dana@example.com" || sent[0].Subject != "Estimate 1001 from Test App: $354.96" {
		t.Fatalf("emails %+v", sent)
	}
	for _, want := range []string{"Hello Dana Diaz", "12 Elm St, Columbus", "$354.96", "December 31, 2026", "http://localhost:8080/customer/estimate/" + token} {
		if !strings.Contains(sent[0].Text, want) || !strings.Contains(sent[0].HTML, want) {
			t.Fatalf("the email lacks %q:\n%s", want, sent[0].Text)
		}
	}
	if e := f.get(t, f.owner, id); e.ViewedAt != nil || !e.CanResend {
		t.Fatalf("before it is opened %+v", e)
	}
}

func TestTheCustomerSeesTheirEstimateWithoutSigningInAndItsOpeningIsRecorded(t *testing.T) {
	f := setup(t)
	id, token := f.sent(t)
	f.At(time.Date(2026, 12, 2, 9, 30, 0, 0, time.UTC))

	e := f.customerView(t, token)
	if e.Title != "Estimate 1001" || e.CustomerName != "Dana Diaz" || e.PropertyLabel != "12 Elm St, Columbus" ||
		e.Status != estimates.CustomerEstimateStatusOpen || e.SentOn != "2026-12-01" || e.ExpiresOn != "2026-12-31" ||
		e.Total.MinorUnits != 35496 || e.Tax.MinorUnits != 1196 || !e.CanDecide || e.DecidedOn != nil {
		t.Fatalf("the customer's view %+v", e)
	}
	var lines struct{ Data []estimates.EstimateLineRow }
	f.Browser().Get("/api/queries/customerEstimateLines?token="+token).Want(t, 200, "lines").Decode(t, &lines)
	if len(lines.Data) != 2 || lines.Data[0].Name != "Toilet rebuild" || lines.Data[1].Quantity != 2 {
		t.Fatalf("lines %+v", lines.Data)
	}
	f.owner = f.SignedIn(f.olive)
	if got := f.get(t, f.owner, id).ViewedAt; got == nil || !got.Equal(time.Date(2026, 12, 2, 9, 30, 0, 0, time.UTC)) {
		t.Fatalf("viewed at %v", got)
	}
	f.Browser().Get("/api/queries/customerEstimate?token="+token+"x").Want(t, 410, "no longer works")
}

func TestTheCustomerAcceptsBySigningAndTheWorkWaitsToBeScheduled(t *testing.T) {
	f := setup(t)
	id, token := f.sent(t)
	customer := f.Browser()

	customer.Post("/api/commands/customerAcceptEstimate", map[string]any{"token": token, "signedBy": "  "}).Want(t, 400, "signedBy")
	customer.Post("/api/commands/customerAcceptEstimate", map[string]any{"token": token, "signedBy": "Dana Diaz"}).Want(t, 200, "accept")
	customer.Post("/api/commands/customerDeclineEstimate", map[string]any{"token": token}).Want(t, 409, estimates.OnlySent)

	e := f.customerView(t, token)
	if e.Status != estimates.CustomerEstimateStatusAccepted || *e.SignedBy != "Dana Diaz" || *e.DecidedOn != "2026-12-01" || e.CanDecide {
		t.Fatalf("accepted %+v", e)
	}
	owners := f.get(t, f.owner, id)
	if owners.Status != estimates.EstimateStatusAccepted || *owners.SignedBy != "Dana Diaz" || owners.CanResend {
		t.Fatalf("the owner's view %+v", owners)
	}
	var state string
	var by *string
	if err := f.Pool.QueryRow(context.Background(), `select state, created_by::text from job where estimate_id = $1`, id).Scan(&state, &by); err != nil {
		t.Fatal(err)
	}
	if state != "to_schedule" || by != nil {
		t.Fatalf("the job is %s, made by %v; want to_schedule, by the customer (null)", state, by)
	}
}

func TestTheCustomerDeclinesWithAReasonOrWithout(t *testing.T) {
	f := setup(t)
	_, token := f.sent(t)
	_, silent := f.sent(t)

	f.Browser().Post("/api/commands/customerDeclineEstimate", map[string]any{"token": token, "reason": "Too dear"}).Want(t, 200, "decline")
	f.Browser().Post("/api/commands/customerDeclineEstimate", map[string]any{"token": silent}).Want(t, 200, "decline without a reason")
	if e := f.customerView(t, token); e.Status != estimates.CustomerEstimateStatusDeclined || *e.DeclineReason != "Too dear" || e.SignedBy != nil {
		t.Fatalf("declined %+v", e)
	}
	if e := f.customerView(t, silent); e.Status != estimates.CustomerEstimateStatusDeclined || e.DeclineReason != nil {
		t.Fatalf("declined silently %+v", e)
	}
}

func TestResendingMakesANewLinkAndTheOldOneStops(t *testing.T) {
	f := setup(t)
	id, first := f.sent(t)
	f.customerView(t, first)

	f.owner.Post("/api/commands/resendEstimate", map[string]any{"id": id}).Want(t, 200, "resend")
	second := f.lastToken(t)
	if second == first || len(f.Emails()) != 2 {
		t.Fatalf("resent: %d emails, the same token: %v", len(f.Emails()), second == first)
	}
	f.Browser().Get("/api/queries/customerEstimate?token="+first).Want(t, 410, "no longer works")
	f.Browser().Post("/api/commands/customerAcceptEstimate", map[string]any{"token": first, "signedBy": "Dana"}).Want(t, 410, "no longer works")
	if e := f.get(t, f.owner, id); e.ViewedAt != nil {
		t.Fatalf("the new link has not been opened: %+v", e)
	}
	f.customerView(t, second)
}

func TestAnExpiredEstimatesLinkStopsSayingWhen(t *testing.T) {
	f := setup(t)
	id, token := f.sent(t)
	f.At(time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC))
	f.owner = f.SignedIn(f.olive)

	f.Browser().Get("/api/queries/customerEstimate?token="+token).Want(t, 410, "This estimate expired on December 31, 2026")
	f.Browser().Post("/api/commands/customerAcceptEstimate", map[string]any{"token": token, "signedBy": "Dana"}).Want(t, 409, estimates.ExpiredOnPrefix)
	f.owner.Post("/api/commands/resendEstimate", map[string]any{"id": id}).Want(t, 409, estimates.ExpiredOnPrefix)
}

// reach sets how Dana is reached: an email address or none, a phone, and whether she takes texts.
func (f *fx) reach(t *testing.T, email *string, phone string, texts bool) {
	t.Helper()
	if _, err := f.Pool.Exec(context.Background(), `update customer set email = $2, phone = $3, send_texts = $4 where id = $1`,
		f.customer, email, phone, texts); err != nil {
		t.Fatal(err)
	}
}

func (f *fx) send(t *testing.T) authntest.Reply {
	t.Helper()
	id := f.draft(t)
	f.line(t, id, f.untaxed, 1)
	return f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": id})
}

func TestACustomerWhoTakesTextsIsTextedTheLinkToo(t *testing.T) {
	f := setup(t)
	email := "dana@example.com"
	f.reach(t, &email, "614-555-0142", true)
	f.send(t).Want(t, 200, "send")

	token := f.lastToken(t)
	texts := f.Texts()
	if len(texts) != 1 || texts[0].To != "+16145550142" ||
		texts[0].Body != "Test App: your estimate 1001 is ready: http://localhost:8080/customer/estimate/"+token {
		t.Fatalf("texts %+v", texts)
	}
}

func TestACustomerWithOnlyAPhoneForTextsIsOnlyTexted(t *testing.T) {
	f := setup(t)
	f.reach(t, nil, "614-555-0142", true)
	f.send(t).Want(t, 200, "send")
	if len(f.Emails()) != 0 || len(f.Texts()) != 1 {
		t.Fatalf("%d emails, %d texts", len(f.Emails()), len(f.Texts()))
	}
}

func TestACustomerWhoRepliedStopIsStillEmailed(t *testing.T) {
	f := setup(t)
	email := "dana@example.com"
	f.reach(t, &email, "614-555-0142", true)
	f.TextIn("+16145550142", "STOP")
	f.send(t).Want(t, 200, "send")
	if len(f.Emails()) != 1 || len(f.Texts()) != 0 {
		t.Fatalf("%d emails, %d texts", len(f.Emails()), len(f.Texts()))
	}
}

func TestACustomerWhoRepliedStopWithNoEmailAddressIsNotSentTo(t *testing.T) {
	f := setup(t)
	f.reach(t, nil, "614-555-0142", true)
	f.TextIn("+16145550142", "STOP")
	f.send(t).Want(t, 409, "Dana Diaz"+customers.RepliedStopSuffix)
	if len(f.Texts()) != 0 {
		t.Fatalf("texts %+v", f.Texts())
	}
}

func TestAPhoneWithoutTextsIsNoWayToSend(t *testing.T) {
	f := setup(t)
	f.reach(t, nil, "614-555-0142", false)
	f.send(t).Want(t, 409, "Dana Diaz"+customers.NoWayToSendSuffix)
}

func TestAnEstimateIsNotSentToACustomerWithNoEmailAddress(t *testing.T) {
	f := setup(t)
	id := f.id(t, "/api/commands/createEstimate", map[string]any{"customerId": f.marcus, "propertyId": f.other})
	f.line(t, id, f.untaxed, 1)

	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": id}).Want(t, 409,
		"Marcus Reed has no email address or phone for texts: add one on their page, then send")
	if e := f.get(t, f.owner, id); e.Status != estimates.EstimateStatusDraft || len(f.Emails()) != 0 {
		t.Fatalf("still a draft, nothing sent: %+v, %d emails", e, len(f.Emails()))
	}
}

func TestAPhoneTextsCannotGoToIsRefusedNamingTheCustomer(t *testing.T) {
	f := setup(t)
	email := "dana@example.com"
	f.reach(t, &email, "555-0142", true)
	f.send(t).Want(t, 409, "Dana Diaz"+customers.NotAPhoneSuffix)
	if len(f.Emails()) != 0 || len(f.Texts()) != 0 {
		t.Fatalf("%d emails, %d texts", len(f.Emails()), len(f.Texts()))
	}
}
