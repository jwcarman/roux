package cqrs_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/links"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/problem"
)

type opened struct {
	Subject string `json:"subject"`
	Kind    string `json:"kind"`
}

type answer struct {
	Reason string `json:"reason"`
}

func (a answer) Validate() (answer, error) {
	if a.Reason == "" {
		return a, problem.InvalidField("reason", "Required")
	}
	return a, nil
}

// linkWorld serves a link lookup and a link command, both opened by an "estimate" link, and issues
// one for subject.
func linkWorld(t *testing.T, did *[]string) (*world, uuid.UUID, string) {
	t.Helper()
	w := setup(t,
		cqrs.LinkQuery[cqrs.NoArgs, opened]{
			Name: "customerEstimateLines", Link: "estimate",
			Paging: page.Config{DefaultSize: 2, MaxSize: 10},
			Run: func(_ context.Context, _ page.Querier, link links.Link, req page.Request, _ string, _ cqrs.NoArgs) (page.Page[opened], error) {
				rows := []opened{{Subject: link.Subject.String(), Kind: "1"}, {Subject: link.Subject.String(), Kind: "2"}, {Subject: link.Subject.String(), Kind: "3"}}
				return page.Of(rows[req.Offset():min(req.Offset()+req.Size, len(rows))], req, int64(len(rows))), nil
			},
		},
		cqrs.LinkLookup[cqrs.NoArgs, opened]{
			Name: "customerEstimate", Link: "estimate",
			Run: func(_ context.Context, _ page.Querier, link links.Link, _ cqrs.NoArgs) (opened, error) {
				return opened{Subject: link.Subject.String(), Kind: link.Kind}, nil
			},
		},
		cqrs.LinkCommand[answer, opened]{
			Name: "declineEstimate", Link: "estimate", Emits: []string{"estimatesChanged"},
			Run: func(ctx context.Context, _ pgxTx, link links.Link, in answer) (opened, error) {
				if err := pgdb.AfterCommit(ctx, func(context.Context) { *did = append(*did, in.Reason) }); err != nil {
					return opened{}, err
				}
				if in.Reason == "fail" {
					return opened{}, problem.Conflict("No")
				}
				return opened{Subject: link.Subject.String(), Kind: link.Kind}, nil
			},
		},
	)
	subject := uuid.New()
	token, err := links.Issue(context.Background(), w.Pool, w.Clock.Now(), "estimate", subject)
	if err != nil {
		t.Fatal(err)
	}
	return w, subject, token
}

func TestALinkLookupOpensItsRecordForSomeoneNotSignedIn(t *testing.T) {
	w, subject, token := linkWorld(t, &[]string{})
	stranger := w.Browser()

	stranger.Get("/api/queries/customerEstimate?token="+token).Want(t, http.StatusOK, subject.String())
	stranger.Get("/api/queries/customerEstimate?token=nope").Want(t, http.StatusGone, "no longer works")
	stranger.Get("/api/queries/customerEstimate?token="+token+"&other=1").Want(t, http.StatusBadRequest, "other")
}

func TestALinkQueryPagesTheRowsOfTheRecordItsLinkOpens(t *testing.T) {
	w, subject, token := linkWorld(t, &[]string{})
	stranger := w.Browser()

	got := stranger.Get("/api/queries/customerEstimateLines?token="+token+"&pageIndex=1").Want(t, http.StatusOK, subject.String()).JSON(t)
	if data := got["data"].([]any); len(data) != 1 || data[0].(map[string]any)["kind"] != "3" {
		t.Fatalf("page 2 = %v", got)
	}
	stranger.Get("/api/queries/customerEstimateLines?token=nope").Want(t, http.StatusGone, "no longer works")
	stranger.Get("/api/queries/customerEstimateLines?token="+token+"&pageSize=99").Want(t, http.StatusOK, `"pageSize":10`)
	stranger.Get("/api/queries/customerEstimateLines?token="+token+"&pageIndex=x").Want(t, http.StatusBadRequest, "pageIndex")
	stranger.Get("/api/queries/customerEstimateLines?token="+token+"&size=1").Want(t, http.StatusBadRequest, "size")
}

func TestALinkCommandRunsForTheRecordItsLinkOpens(t *testing.T) {
	var did []string
	w, subject, token := linkWorld(t, &did)
	stranger := w.Browser()

	stranger.Post("/api/commands/declineEstimate", map[string]string{"token": token, "reason": "Too dear"}).
		Want(t, http.StatusOK, subject.String())
	if len(did) != 1 || did[0] != "Too dear" {
		t.Fatalf("after commit: %v", did)
	}
}

func TestALinkCommandThatFailsRunsNothingAfter(t *testing.T) {
	var did []string
	w, _, token := linkWorld(t, &did)
	w.Browser().Post("/api/commands/declineEstimate", map[string]string{"token": token, "reason": "fail"}).
		Want(t, http.StatusConflict, "No")
	if len(did) != 0 {
		t.Fatalf("a refused command's work ran: %v", did)
	}
}

func TestALinkCommandRefusesWhatItCannotUse(t *testing.T) {
	w, _, token := linkWorld(t, &[]string{})
	b := w.Browser()

	b.Post("/api/commands/declineEstimate", map[string]string{"token": "nope", "reason": "x"}).Want(t, http.StatusGone, "no longer works")
	b.Post("/api/commands/declineEstimate", map[string]string{"reason": "x"}).Want(t, http.StatusBadRequest, "token")
	b.Post("/api/commands/declineEstimate", map[string]string{"token": token, "reason": "x", "extra": "y"}).Want(t, http.StatusBadRequest, "extra")
	b.Post("/api/commands/declineEstimate", "not an object").Want(t, http.StatusBadRequest, "object")
	b.Post("/api/commands/declineEstimate", map[string]string{"token": token}).Want(t, http.StatusBadRequest, "reason")
}

func TestALinkCommandIgnoresAnIdempotencyKey(t *testing.T) {
	var did []string
	w, _, token := linkWorld(t, &did)
	b := w.Browser()
	b.Post("/api/commands/declineEstimate", map[string]string{"token": token}) // fetches the CSRF cookie
	key := map[string]string{cqrs.IdempotencyKey: uuid.NewString(), "X-XSRF-TOKEN": b.Cookie("XSRF-TOKEN")}
	for range 2 {
		b.DoJSONWith("POST", "/api/commands/declineEstimate", map[string]string{"token": token, "reason": "x"}, key).
			Want(t, http.StatusOK, "declined")
	}
	if len(did) != 2 {
		t.Fatalf("each request ran: %v", did)
	}
}

func TestALinkEndpointDescribesItsLink(t *testing.T) {
	q := cqrs.LinkQuery[cqrs.NoArgs, opened]{Name: "customerEstimateLines", Link: "estimate"}.Describe()
	if q.Link != "estimate" || q.Kind != cqrs.KindQuery {
		t.Fatalf("%+v", q)
	}
	d := cqrs.LinkLookup[cqrs.NoArgs, opened]{Name: "customerEstimate", Link: "estimate"}.Describe()
	if d.Link != "estimate" || d.Permission != "" || d.Kind != cqrs.KindLookup {
		t.Fatalf("%+v", d)
	}
	c := cqrs.LinkCommand[answer, opened]{Name: "declineEstimate", Link: "estimate"}.Describe()
	if c.Link != "estimate" || c.Kind != cqrs.KindCommand {
		t.Fatalf("%+v", c)
	}
}
