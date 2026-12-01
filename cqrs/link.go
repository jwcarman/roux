package cqrs

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"reflect"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/links"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/problem"
)

// tokenParam is the member that carries a link endpoint's token: a lookup's query parameter, a
// command's body member.
const tokenParam = "token"

// LinkQuery is a Query for whoever holds an emailed link (links.Issue), with no sign-in: the link's
// token is its token parameter, and Run gets the record the link opens, to page its rows (an
// estimate's lines). A token that opens nothing of the kind is a 410.
type LinkQuery[A, R any] struct {
	Name string
	// Link is the kind of link that opens it: links.Issue's kind ("estimate").
	Link      string
	DependsOn []string
	// Paging is the paginator's rules (list.Config()).
	Paging page.Config
	Run    func(ctx context.Context, db page.Querier, link links.Link, req page.Request, search string, args A) (page.Page[R], error)
}

func (q LinkQuery[A, R]) Describe() Description {
	return Description{Kind: KindQuery, Name: q.Name, Link: q.Link, Events: q.DependsOn,
		In: reflect.TypeFor[A](), Out: reflect.TypeFor[R]()}
}

func (q LinkQuery[A, R]) register(k *app.Kit) {
	k.HandlePublicOperation(app.Operation{Kind: "query", Name: q.Name}, "GET /api/queries/"+q.Name, func(w http.ResponseWriter, r *http.Request) error {
		req, err := api.PageRequest(r, q.Paging)
		if err != nil {
			return err
		}
		args, err := argsOf[A](r.URL.Query(), "pageIndex", "pageSize", "sortBy", "sortDirection", "search", tokenParam)
		if err != nil {
			return err
		}
		link, err := links.Open(r.Context(), k.Pool, k.Host.Now(), q.Link, r.URL.Query().Get(tokenParam))
		if err != nil {
			return err
		}
		out, err := q.Run(r.Context(), k.Pool, link, req, r.URL.Query().Get("search"), args)
		if err != nil {
			return err
		}
		return api.JSON(w, http.StatusOK, out)
	})
}

// LinkLookup is a Lookup for whoever holds an emailed link (links.Issue), with no sign-in: the
// link's token is its token parameter, and Run gets the record the link opens. A token that opens
// nothing of the kind is a 410, and the first opening is recorded.
type LinkLookup[A, R any] struct {
	Name string
	// Link is the kind of link that opens it: links.Issue's kind ("estimate").
	Link      string
	DependsOn []string
	Run       func(ctx context.Context, db page.Querier, link links.Link, args A) (R, error)
}

func (l LinkLookup[A, R]) Describe() Description {
	return Description{Kind: KindLookup, Name: l.Name, Link: l.Link, Events: l.DependsOn,
		In: reflect.TypeFor[A](), Out: reflect.TypeFor[R]()}
}

func (l LinkLookup[A, R]) register(k *app.Kit) {
	k.HandlePublicOperation(app.Operation{Kind: "query", Name: l.Name}, "GET /api/queries/"+l.Name, func(w http.ResponseWriter, r *http.Request) error {
		args, err := argsOf[A](r.URL.Query(), tokenParam)
		if err != nil {
			return err
		}
		link, err := links.Open(r.Context(), k.Pool, k.Host.Now(), l.Link, r.URL.Query().Get(tokenParam))
		if err != nil {
			return err
		}
		out, err := l.Run(r.Context(), k.Pool, link, args)
		if err != nil {
			return err
		}
		return api.JSON(w, http.StatusOK, out)
	})
}

// LinkCommand is a Command for whoever holds an emailed link (links.Issue), with no sign-in: the
// link's token is the body's token member, beside the input, and Run gets the record the link
// opens, in the transaction it runs in. A token that opens nothing of the kind is a 410. It keeps
// no command log, so an Idempotency-Key is ignored: a repeat is the command's own rules' to refuse
// (an estimate is accepted once), as the caller is no one the log could hold it for.
type LinkCommand[I Input[I], O any] struct {
	Name string
	// Link is the kind of link that opens it: links.Issue's kind ("estimate").
	Link  string
	Emits []string
	Run   func(ctx context.Context, tx pgx.Tx, link links.Link, in I) (O, error)
}

func (c LinkCommand[I, O]) Describe() Description {
	return Description{Kind: KindCommand, Name: c.Name, Link: c.Link, Events: c.Emits,
		In: reflect.TypeFor[I](), Out: reflect.TypeFor[O]()}
}

func (c LinkCommand[I, O]) register(k *app.Kit) {
	currency := Command[I, O]{Name: c.Name}.currency(k)
	k.HandlePublicOperation(app.Operation{Kind: "command", Name: c.Name}, "POST /api/commands/"+c.Name, func(w http.ResponseWriter, r *http.Request) error {
		token, err := takeToken(r)
		if err != nil {
			return err
		}
		var raw I
		if err := api.Decode(r, &raw); err != nil {
			return err
		}
		if priced, ok := any(&raw).(Priced); ok {
			priced.UseCurrency(currency)
		}
		in, err := raw.Validate()
		if err != nil {
			return err
		}
		ctx, afterCommit := pgdb.WithAfterCommit(r.Context())
		var answer Answer[O]
		err = pgx.BeginFunc(ctx, k.Pool, func(tx pgx.Tx) error {
			link, err := links.Open(ctx, tx, k.Host.Now(), c.Link, token)
			if err != nil {
				return err
			}
			out, err := c.Run(ctx, tx, link, in)
			answer = Answer[O]{Result: out, Events: c.Emits}
			return err
		})
		var p *problem.Problem
		if errors.As(err, &p) {
			return p
		}
		if err != nil {
			return err
		}
		afterCommit(ctx)
		return api.JSON(w, http.StatusOK, answer)
	})
}

// takeToken takes the token member out of the request's body, leaving the input to decode.
func takeToken(r *http.Request) (string, error) {
	body, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, 1<<20))
	if err != nil {
		return "", problem.New(http.StatusRequestEntityTooLarge, "Request body is too large.")
	}
	var members map[string]json.RawMessage
	if err := json.Unmarshal(body, &members); err != nil || members == nil {
		return "", problem.BadRequest("Request body is not valid JSON: it must be an object.")
	}
	var token string
	if err := json.Unmarshal(members[tokenParam], &token); err != nil || token == "" {
		return "", problem.InvalidField(tokenParam, "Must be the link's token")
	}
	delete(members, tokenParam)
	rest, err := json.Marshal(members)
	if err != nil {
		return "", err
	}
	r.Body = io.NopCloser(bytes.NewReader(rest))
	return token, nil
}
