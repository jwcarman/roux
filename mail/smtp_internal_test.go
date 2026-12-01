package mail

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"io"
	"math/big"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net"
	netmail "net/mail"
	"strings"
	"testing"
	"time"
)

func TestSMTPBuildIsMultipartAlternativeAndSafe(t *testing.T) {
	s := &SMTP{Addr: "localhost:1025", From: "no-reply@example.com"}
	msg := Message{To: "ada@example.com", Subject: "Sign in to Café Gym", Text: "plain ✓", HTML: "<p>html ✓</p>"}
	raw, _, err := s.build(msg)
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := netmail.ReadMessage(strings.NewReader(string(raw)))
	if err != nil {
		t.Fatal(err)
	}
	if got := parsed.Header.Get("To"); !strings.Contains(got, "ada@example.com") {
		t.Errorf("To = %q", got)
	}
	subject, _ := new(mime.WordDecoder).DecodeHeader(parsed.Header.Get("Subject"))
	if subject != "Sign in to Café Gym" {
		t.Errorf("Subject = %q", subject)
	}
	if parsed.Header.Get("Message-ID") == "" || parsed.Header.Get("Date") == "" || parsed.Header.Get("MIME-Version") != "1.0" {
		t.Errorf("headers: %v", parsed.Header)
	}
	mt, params, err := mime.ParseMediaType(parsed.Header.Get("Content-Type"))
	if err != nil || mt != "multipart/alternative" {
		t.Fatalf("Content-Type = %q %v", mt, err)
	}
	mr := multipart.NewReader(parsed.Body, params["boundary"])
	var types, bodies []string
	for {
		p, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		decoded, _ := io.ReadAll(quotedprintable.NewReader(p))
		pt, _, _ := mime.ParseMediaType(p.Header.Get("Content-Type"))
		types, bodies = append(types, pt), append(bodies, string(decoded))
	}
	if strings.Join(types, ",") != "text/plain,text/html" || bodies[0] != "plain ✓" || bodies[1] != "<p>html ✓</p>" {
		t.Errorf("parts: %v %q", types, bodies)
	}

	// Header injection is refused.
	for _, bad := range []Message{
		{To: "a@b.co\r\nBcc: x@y.z", Subject: "s", Text: "t"},
		{To: "a@b.co", Subject: "s\r\nBcc: x@y.z", Text: "t"},
		{To: "not an address", Subject: "s", Text: "t"},
	} {
		if _, _, err := s.build(bad); err == nil {
			t.Errorf("message %+v should be refused", bad)
		}
	}
	if _, _, err := (&SMTP{From: "a@b.co\r\nBcc: x"}).build(Message{To: "a@b.co", Subject: "s"}); err == nil {
		t.Error("a From with a line break should be refused")
	}
}

// fakeSMTP is just enough of an SMTP server to take one message.
func fakeSMTP(t *testing.T) (addr string, got chan string) {
	t.Helper()
	return fakeSMTPWith(t, fakeServer{})
}

// fakeSMTPOn is fakeSMTP on a listener of the test's, such as a TLS one.
func fakeSMTPOn(t *testing.T, ln net.Listener) (addr string, got chan string) {
	t.Helper()
	return fakeSMTPWith(t, fakeServer{listener: ln})
}

// fakeServer is how the fake SMTP server behaves.
type fakeServer struct {
	listener net.Listener      // default: plain TCP on a free port
	startTLS *tls.Config       // offers STARTTLS, upgrading with this
	refuse   map[string]string // a command (by its first word) answered with this reply
}

func fakeSMTPWith(t *testing.T, f fakeServer) (addr string, got chan string) {
	t.Helper()
	ln := f.listener
	if ln == nil {
		var err error
		if ln, err = net.Listen("tcp", "127.0.0.1:0"); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() { _ = ln.Close() })
	got = make(chan string, 1)
	go func() {
		conn, err := ln.Accept()
		if err != nil {
			return
		}
		c := &fakeConn{fakeServer: f, conn: conn, r: bufio.NewReader(conn)}
		defer func() { _ = c.conn.Close() }()
		defer func() { got <- c.log.String() }()
		c.reply("220 fake ESMTP")
		for {
			line, err := c.r.ReadString('\n')
			if err != nil || !c.answer(strings.TrimRight(line, "\r\n")) {
				return
			}
		}
	}()
	return ln.Addr().String(), got
}

// fakeConn is one conversation with the fake SMTP server, logging what the test asserts on.
type fakeConn struct {
	fakeServer
	conn net.Conn
	r    *bufio.Reader
	log  strings.Builder
}

func (c *fakeConn) reply(s string) { _, _ = fmt.Fprintf(c.conn, "%s\r\n", s) }

// answer replies to one command line; false ends the conversation.
func (c *fakeConn) answer(line string) bool {
	cmd := strings.ToUpper(line)
	if answer, ok := c.refuse[strings.Fields(cmd + " ")[0]]; ok {
		c.log.WriteString("refused " + line + "\n")
		c.reply(answer)
		return true
	}
	switch {
	case strings.HasPrefix(cmd, "EHLO"), strings.HasPrefix(cmd, "HELO"):
		c.hello()
	case cmd == "STARTTLS":
		return c.upgrade()
	case strings.HasPrefix(cmd, "AUTH"):
		c.log.WriteString("AUTH\n")
		c.reply("235 accepted")
	case strings.HasPrefix(cmd, "MAIL FROM"), strings.HasPrefix(cmd, "RCPT TO"):
		c.log.WriteString(line + "\n")
		c.reply("250 ok")
	case cmd == "DATA":
		c.data()
	case cmd == "QUIT":
		c.reply("221 bye")
		return false
	default:
		c.reply("250 ok")
	}
	return true
}

// hello offers STARTTLS until the connection is secured, when the server has it.
func (c *fakeConn) hello() {
	if _, secured := c.conn.(*tls.Conn); c.startTLS != nil && !secured {
		c.reply("250-fake")
		c.reply("250 STARTTLS")
		return
	}
	c.reply("250 fake")
}

func (c *fakeConn) upgrade() bool {
	c.reply("220 go ahead")
	secured := tls.Server(c.conn, c.startTLS)
	if err := secured.Handshake(); err != nil {
		c.log.WriteString("handshake failed\n")
		return false
	}
	c.log.WriteString("STARTTLS\n")
	c.conn, c.r = secured, bufio.NewReader(secured)
	return true
}

// data logs the message up to its closing dot.
func (c *fakeConn) data() {
	c.reply("354 go ahead")
	for {
		l, err := c.r.ReadString('\n')
		if err != nil || l == ".\r\n" {
			break
		}
		c.log.WriteString(l)
	}
	c.reply("250 queued")
}

func TestSMTPSendSpeaksSMTP(t *testing.T) {
	addr, got := fakeSMTP(t)
	s := &SMTP{Addr: addr, From: "no-reply@example.com", Timeout: 5 * time.Second}
	_, err := s.SendEmail(context.Background(), Message{To: "ada@example.com", Subject: "Hi", Text: "hello", HTML: "<p>hello</p>"})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case log := <-got:
		for _, want := range []string{"MAIL FROM:<no-reply@example.com>", "RCPT TO:<ada@example.com>", "Subject: Hi", "multipart/alternative"} {
			if !strings.Contains(log, want) {
				t.Errorf("server saw no %q:\n%s", want, log)
			}
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the server never finished the conversation")
	}

	// A server off this machine that offers no STARTTLS is refused, unless the network is trusted.
	if !loopback("::1") || loopback("mail.example.com") || loopback("10.0.0.5") {
		t.Error("loopback")
	}

	// A server that is not there is an error, not a hang.
	dead := &SMTP{Addr: "127.0.0.1:1", From: "a@b.co", Timeout: time.Second}
	if _, err := dead.SendEmail(context.Background(), Message{To: "a@b.co", Subject: "s", Text: "t"}); err == nil {
		t.Error("sending to nothing must fail")
	}
}

// A relay elsewhere: the fake server, reached as if it were mail.example.com.
func remote(addr string, allow bool) *SMTP {
	return &SMTP{
		Addr: "mail.example.com:25", From: "no-reply@example.com", Timeout: 5 * time.Second, AllowPlaintext: allow,
		dial: func(ctx context.Context, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "tcp", addr)
		},
	}
}

func TestSMTPRefusesPlainTextToAServerElsewhere(t *testing.T) {
	addr, _ := fakeSMTP(t)
	_, err := remote(addr, false).SendEmail(context.Background(), Message{To: "ada@example.com", Subject: "Hi", Text: "hello"})
	if err == nil || !strings.Contains(err.Error(), "offers no STARTTLS") {
		t.Fatalf("%v", err)
	}
}

func TestSMTPSendsPlainTextToATrustedRelay(t *testing.T) {
	addr, got := fakeSMTP(t)
	if _, err := remote(addr, true).SendEmail(context.Background(), Message{To: "ada@example.com", Subject: "Hi", Text: "hello"}); err != nil {
		t.Fatal(err)
	}
	select {
	case log := <-got:
		if !strings.Contains(log, "RCPT TO:<ada@example.com>") {
			t.Errorf("%s", log)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the server never finished the conversation")
	}
}

// selfSigned is a certificate for host, and a pool that trusts it.
func selfSigned(t *testing.T, host string) (tls.Certificate, *x509.CertPool) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		DNSNames:     []string{host},
		NotBefore:    time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC),
		NotAfter:     time.Date(2100, 1, 1, 0, 0, 0, 0, time.UTC),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	cert, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AddCert(cert)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}, roots
}

func TestSMTPSpeaksTLSFromTheFirstByteOnPort465(t *testing.T) {
	cert, roots := selfSigned(t, "mail.example.com")
	ln, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12})
	if err != nil {
		t.Fatal(err)
	}
	addr, got := fakeSMTPOn(t, ln)
	s := &SMTP{
		Addr: "mail.example.com:465", From: "no-reply@example.com", Username: "u", Password: "p",
		Timeout: 5 * time.Second, roots: roots,
		dial: func(ctx context.Context, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "tcp", addr)
		},
	}
	if _, err := s.SendEmail(context.Background(), Message{To: "ada@example.com", Subject: "Hi", Text: "hello"}); err != nil {
		t.Fatal(err)
	}
	select {
	case log := <-got:
		if !strings.Contains(log, "AUTH\n") || !strings.Contains(log, "RCPT TO:<ada@example.com>") {
			t.Errorf("signed in and sent over TLS: %s", log)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the server never finished the conversation")
	}
}

func TestSMTPOnPort465RefusesACertificateItCannotTrust(t *testing.T) {
	cert, _ := selfSigned(t, "mail.example.com")
	ln, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12})
	if err != nil {
		t.Fatal(err)
	}
	addr, _ := fakeSMTPOn(t, ln)
	s := &SMTP{
		Addr: "mail.example.com:465", From: "no-reply@example.com", Timeout: 5 * time.Second,
		dial: func(ctx context.Context, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "tcp", addr)
		},
	}
	_, err = s.SendEmail(context.Background(), Message{To: "ada@example.com", Subject: "Hi", Text: "hello"})
	if err == nil || !strings.Contains(err.Error(), "smtp: TLS on port 465:") {
		t.Fatalf("%v", err)
	}
}

// toFake is a sender for host:port that reaches the fake server at addr.
func toFake(hostPort, addr string, roots *x509.CertPool) *SMTP {
	return &SMTP{
		Addr: hostPort, From: "no-reply@example.com", Username: "u", Password: "p",
		Timeout: 5 * time.Second, roots: roots,
		dial: func(ctx context.Context, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "tcp", addr)
		},
	}
}

func TestSMTPUpgradesWithSTARTTLSBeforeSigningIn(t *testing.T) {
	cert, roots := selfSigned(t, "mail.example.com")
	addr, got := fakeSMTPWith(t, fakeServer{startTLS: &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}})
	if _, err := toFake("mail.example.com:587", addr, roots).SendEmail(context.Background(), Message{To: "ada@example.com", Subject: "Hi", Text: "hello"}); err != nil {
		t.Fatal(err)
	}
	log := <-got
	tlsAt, authAt := strings.Index(log, "STARTTLS\n"), strings.Index(log, "AUTH\n")
	if tlsAt < 0 || authAt < tlsAt || !strings.Contains(log, "RCPT TO:<ada@example.com>") {
		t.Errorf("the login went before the upgrade, or never:\n%s", log)
	}
}

func TestSMTPRefusesASTARTTLSCertificateItCannotTrust(t *testing.T) {
	cert, _ := selfSigned(t, "mail.example.com")
	addr, _ := fakeSMTPWith(t, fakeServer{startTLS: &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}})
	_, err := toFake("mail.example.com:587", addr, nil).SendEmail(context.Background(), Message{To: "ada@example.com", Subject: "Hi", Text: "hello"})
	if err == nil || !strings.Contains(err.Error(), "smtp: starttls:") {
		t.Fatalf("%v", err)
	}
}

func TestSMTPSaysWhichStepTheServerRefused(t *testing.T) {
	for command, want := range map[string]string{
		"AUTH": "smtp: auth: the server refused SMTP_USERNAME and SMTP_PASSWORD: 535 \"5.7.8 refused\"",
		"MAIL": "smtp: MAIL FROM: 535 \"5.7.8 refused\"",
		"RCPT": "smtp: RCPT TO: 535 \"5.7.8 refused\"",
		"DATA": "smtp: DATA: 535 \"5.7.8 refused\"",
	} {
		addr, _ := fakeSMTPWith(t, fakeServer{refuse: map[string]string{command: "535 5.7.8 refused"}})
		s := &SMTP{Addr: addr, From: "no-reply@example.com", Username: "u", Password: "p", Timeout: 5 * time.Second}
		_, err := s.SendEmail(context.Background(), Message{To: "ada@example.com", Subject: "Hi", Text: "hello"})
		if err == nil || err.Error() != want {
			t.Errorf("%s: got %v, want %q", command, err, want)
		}
	}
}

func TestSMTPRefusesABadAddressOrSender(t *testing.T) {
	m := Message{To: "ada@example.com", Subject: "Hi", Text: "hello"}
	if _, err := (&SMTP{Addr: "no-port", From: "a@b.co"}).SendEmail(context.Background(), m); err == nil ||
		!strings.Contains(err.Error(), `smtp: bad address "no-port"`) {
		t.Errorf("address: %v", err)
	}
	if _, err := (&SMTP{Addr: "localhost:1025", From: "not an address"}).SendEmail(context.Background(), m); err == nil ||
		!strings.Contains(err.Error(), `smtp: bad From "not an address"`) {
		t.Errorf("sender: %v", err)
	}
	if !loopback("localhost") || !loopback("127.0.0.1") {
		t.Error("loopback")
	}
}

func TestCheckSignsInAndSendsNothing(t *testing.T) {
	cert, roots := selfSigned(t, "mail.example.com")
	addr, got := fakeSMTPWith(t, fakeServer{startTLS: &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}})
	if err := toFake("mail.example.com:587", addr, roots).Check(context.Background()); err != nil {
		t.Fatal(err)
	}
	log := <-got
	if !strings.Contains(log, "STARTTLS\n") || !strings.Contains(log, "AUTH\n") || strings.Contains(log, "MAIL") {
		t.Errorf("want an upgrade and a login, and no message:\n%s", log)
	}
}

func TestCheckNamesWhatIsWrong(t *testing.T) {
	addr, _ := fakeSMTPWith(t, fakeServer{refuse: map[string]string{"AUTH": "535 5.7.8 refused"}})
	s := &SMTP{Addr: addr, From: "no-reply@example.com", Username: "u", Password: "p", Timeout: 5 * time.Second}
	if err := s.Check(context.Background()); err == nil || !strings.Contains(err.Error(), "SMTP_USERNAME and SMTP_PASSWORD") {
		t.Errorf("login: %v", err)
	}

	addr, _ = fakeSMTPWith(t, fakeServer{})
	err := toFake("mail.example.com:25", addr, nil).Check(context.Background())
	if err == nil || !strings.Contains(err.Error(), "SMTP_ALLOW_PLAINTEXT=true for a relay") || strings.Contains(err.Error(), "AllowPlaintext") {
		t.Errorf("plaintext: %v", err)
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	closed := ln.Addr().String()
	_ = ln.Close()
	err = (&SMTP{Addr: closed, From: "no-reply@example.com", Timeout: 5 * time.Second}).Check(context.Background())
	if err == nil || !strings.Contains(err.Error(), "smtp: connect to "+closed) {
		t.Errorf("connect: %v", err)
	}
}

func TestSMTPReturnsItsMessageID(t *testing.T) {
	addr, got := fakeSMTP(t)
	s := &SMTP{Addr: addr, From: "no-reply@example.com", Timeout: 5 * time.Second}
	id, err := s.SendEmail(context.Background(), Message{To: "ada@example.com", Subject: "Hi", Text: "hello"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(id, "<") || !strings.HasSuffix(id, "@example.com>") {
		t.Fatalf("id %q", id)
	}
	select {
	case log := <-got:
		if !strings.Contains(log, "Message-ID: "+id) {
			t.Fatalf("the server saw no Message-ID %s:\n%s", id, log)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the server never finished the conversation")
	}
}
