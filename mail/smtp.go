package mail

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net"
	netmail "net/mail"
	"net/smtp"
	"net/textproto"
	"strings"
	"time"

	"github.com/google/uuid"
)

// SMTP delivers email over SMTP, encrypted, authenticating when Username is set. On port
// 465 it speaks TLS from the first byte (implicit TLS, RFC 8314); on any other port (587, the
// usual submission port) it upgrades with STARTTLS. Without either it sends only to a server on
// this machine (Mailpit, on localhost:1025 for local development, offers neither), unless
// AllowPlaintext says the network between is trusted: a sign-in link sent in the clear can be
// read and used.
type SMTP struct {
	// Addr is host:port of the SMTP server.
	Addr string
	// From is the sender's address.
	From string
	// Username and Password enable PLAIN authentication (only sent over TLS, or to localhost).
	Username, Password string
	// Timeout bounds connecting and the whole conversation; default 30 seconds.
	Timeout time.Duration
	// AllowPlaintext sends to a server off this machine that offers no STARTTLS, for a
	// relay on a network you trust.
	AllowPlaintext bool

	dial  func(ctx context.Context, addr string) (net.Conn, error) // tests reach a fake server by another name
	roots *x509.CertPool                                           // tests trust their own certificate; nil is the system's
}

// implicitTLSPort is SMTP's port for TLS from the first byte (RFC 8314).
const implicitTLSPort = "465"

// loopback reports whether host is this machine.
func loopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// Name is the provider's name in roux_message.
func (*SMTP) Name() string { return "smtp" }

// SendEmail delivers one message and returns its Message-ID. The server reports nothing after it
// accepts the message, so an email sent by SMTP stays "sent".
func (s *SMTP) SendEmail(ctx context.Context, m Message) (string, error) {
	body, id, err := s.build(m)
	if err != nil {
		return "", err
	}
	return id, s.deliver(ctx, m, body)
}

func (s *SMTP) deliver(ctx context.Context, m Message, body []byte) error {
	c, err := s.open(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = c.Close() }() // after Quit this only reports the connection already closed
	if err := c.Mail(s.From); err != nil {
		return fmt.Errorf("smtp: MAIL FROM: %w", err)
	}
	if err := c.Rcpt(m.To); err != nil {
		return fmt.Errorf("smtp: RCPT TO: %w", err)
	}
	w, err := c.Data()
	if err != nil {
		return fmt.Errorf("smtp: DATA: %w", err)
	}
	if _, err := w.Write(body); err != nil {
		return fmt.Errorf("smtp: write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp: send: %w", err)
	}
	return c.Quit()
}

// Check does everything Send does before the message, connecting, securing the connection and
// signing in, then says goodbye without sending anything. An error names the step that failed.
func (s *SMTP) Check(ctx context.Context) error {
	c, err := s.open(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = c.Close() }()
	return c.Quit()
}

// open connects, secures the connection (TLS from the first byte on port 465, else STARTTLS) and
// signs in: a client ready for MAIL FROM.
func (s *SMTP) open(ctx context.Context) (*smtp.Client, error) {
	timeout := s.Timeout
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	host, port, err := net.SplitHostPort(s.Addr)
	if err != nil {
		return nil, fmt.Errorf("smtp: bad address %q: %w", s.Addr, err)
	}

	dialer := net.Dialer{Timeout: timeout}
	dial := s.dial
	if dial == nil {
		dial = func(ctx context.Context, addr string) (net.Conn, error) { return dialer.DialContext(ctx, "tcp", addr) }
	}
	conn, err := dial(ctx, s.Addr)
	if err != nil {
		return nil, fmt.Errorf("smtp: connect to %s: %w", s.Addr, err)
	}
	deadline := time.Now().Add(timeout)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	_ = conn.SetDeadline(deadline)
	tlsConfig := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12, RootCAs: s.roots}
	implicit := port == implicitTLSPort
	if implicit {
		secured := tls.Client(conn, tlsConfig)
		if err := secured.HandshakeContext(ctx); err != nil {
			_ = conn.Close()
			return nil, fmt.Errorf("smtp: TLS on port %s: %w", port, err)
		}
		conn = secured
	}

	c, err := smtp.NewClient(conn, host)
	if err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("smtp: greeting: %w", err)
	}
	if !implicit {
		if err := s.startTLS(c, host, tlsConfig); err != nil {
			_ = c.Close()
			return nil, err
		}
	}
	if s.Username != "" {
		if err := c.Auth(smtp.PlainAuth("", s.Username, s.Password, host)); err != nil {
			_ = c.Close()
			return nil, fmt.Errorf("smtp: auth: the server refused SMTP_USERNAME and SMTP_PASSWORD: %w", err)
		}
	}
	return c, nil
}

// startTLS upgrades the conversation to TLS, or refuses to go on in the clear to a server off this
// machine unless the network is trusted.
func (s *SMTP) startTLS(c *smtp.Client, host string, config *tls.Config) error {
	if ok, _ := c.Extension("STARTTLS"); ok {
		if err := c.StartTLS(config); err != nil {
			return fmt.Errorf("smtp: starttls: %w", err)
		}
		return nil
	}
	if !loopback(host) && !s.AllowPlaintext {
		return fmt.Errorf("smtp: %s offers no STARTTLS, and is not on this machine: refusing to send a sign-in link in the clear (use port 465 if the server speaks TLS there, or set SMTP_ALLOW_PLAINTEXT=true for a relay on a network you trust)", s.Addr)
	}
	return nil
}

// build writes the message as MIME: multipart/alternative, text first, then HTML. It returns the
// message and its Message-ID.
func (s *SMTP) build(m Message) ([]byte, string, error) {
	for _, v := range []string{s.From, m.To, m.Subject} {
		if strings.ContainsAny(v, "\r\n") {
			return nil, "", errors.New("smtp: header value contains a line break")
		}
	}
	from, err := netmail.ParseAddress(s.From)
	if err != nil {
		return nil, "", fmt.Errorf("smtp: bad From %q: %w", s.From, err)
	}
	to, err := netmail.ParseAddress(m.To)
	if err != nil {
		return nil, "", fmt.Errorf("smtp: bad recipient: %w", err)
	}
	domain := from.Address[strings.LastIndex(from.Address, "@")+1:]
	local := m.ID.String()
	if m.ID == uuid.Nil {
		local = uuid.NewString()
	}
	id := "<" + local + "@" + domain + ">"

	// The headers must precede the body but name its boundary, so write the body to
	// a scratch buffer first, then the headers, then the body.
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	for _, part := range []struct{ typ, content string }{{"text/plain", m.Text}, {"text/html", m.HTML}} {
		if part.content == "" {
			continue
		}
		pw, err := mw.CreatePart(textproto.MIMEHeader{
			"Content-Type":              {part.typ + "; charset=utf-8"},
			"Content-Transfer-Encoding": {"quoted-printable"},
		})
		if err != nil {
			return nil, "", err
		}
		qp := quotedprintable.NewWriter(pw)
		if _, err := qp.Write([]byte(part.content)); err != nil {
			return nil, "", err
		}
		if err := qp.Close(); err != nil {
			return nil, "", err
		}
	}
	if err := mw.Close(); err != nil {
		return nil, "", err
	}

	var buf bytes.Buffer
	header := func(k, v string) { fmt.Fprintf(&buf, "%s: %s\r\n", k, v) }
	header("From", from.String())
	header("To", to.String())
	header("Subject", mime.QEncoding.Encode("utf-8", m.Subject))
	header("Date", time.Now().Format(time.RFC1123Z))
	header("Message-ID", id)
	header("MIME-Version", "1.0")
	header("Content-Type", `multipart/alternative; boundary="`+mw.Boundary()+`"`)
	buf.WriteString("\r\n")
	buf.Write(body.Bytes())
	return buf.Bytes(), id, nil
}
