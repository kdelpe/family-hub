// Package config loads and validates the app's settings from environment variables.
package config

import (
	"errors"
	"fmt"
	"net"
	netmail "net/mail"
	"net/netip"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/kdelpe/family-hub/internal/mail"
	"github.com/kdelpe/family-hub/internal/storage"
)

const (
	defaultMailFrom       = "Family Hub <noreply@family.example.com>"
	defaultTimezone       = "America/New_York"
	defaultMaxUploadBytes = 2 << 30
	// A single PUT; S3 allows up to 5 GiB (§9.1).
	maxUploadBytes  = 5 << 30
	implicitTLSPort = "465"
	maxHostLen      = 253
	maxLabelLen     = 63
)

var (
	defaultPorts = map[string]string{"http": "80", "https": "443"}
	errBaseURL   = errors.New("BASE_URL must be an origin like https://family.example.com, without a path")
)

type Config struct {
	DatabaseURL  string
	HTTPAddr     string
	AutoMigrate  bool
	CookieSecure bool
	TrustedProxy bool
	// Only serve loads these (LoadSMTP, LoadBaseURL), so a mistake in them never blocks migrate up or admin create.
	SMTP    mail.SMTPConfig
	BaseURL string
	// Timezone is the family's (APP_TIMEZONE): it sets "today" for upcoming birthdays (§5.3).
	Timezone *time.Location
	Media    Media
}

// Media is where photos go (§9.5) and how big one upload may be.
type Media struct {
	Storage        storage.Config
	MaxUploadBytes int64
}

// Load reads settings through getenv (os.Getenv outside tests) and reports every problem at once.
func Load(getenv func(string) string) (Config, error) {
	cfg := Config{
		DatabaseURL: strings.TrimSpace(getenv("DATABASE_URL")),
		HTTPAddr:    strings.TrimSpace(getenv("HTTP_ADDR")),
	}
	var errs []error

	if cfg.DatabaseURL == "" {
		errs = append(errs, errors.New("DATABASE_URL is required"))
	} else if !isPostgresURL(cfg.DatabaseURL) {
		errs = append(errs, errors.New("DATABASE_URL must be a postgres:// URL with a host or ?host= socket path"))
	}

	if cfg.HTTPAddr == "" {
		cfg.HTTPAddr = ":8080"
	} else if !validListenAddr(cfg.HTTPAddr) {
		errs = append(errs, fmt.Errorf("HTTP_ADDR must be host:port or :port with a port from 1 to 65535, got %q", cfg.HTTPAddr))
	}

	autoMigrate, err := parseBool("AUTO_MIGRATE", getenv("AUTO_MIGRATE"), false)
	if err != nil {
		errs = append(errs, err)
	}
	cfg.AutoMigrate = autoMigrate

	cookieSecure, err := parseBool("COOKIE_SECURE", getenv("COOKIE_SECURE"), true)
	if err != nil {
		errs = append(errs, err)
	}
	cfg.CookieSecure = cookieSecure

	trustedProxy, err := parseBool("TRUSTED_PROXY", getenv("TRUSTED_PROXY"), false)
	if err != nil {
		errs = append(errs, err)
	}
	cfg.TrustedProxy = trustedProxy

	if len(errs) > 0 {
		return Config{}, fmt.Errorf("invalid config: %w", errors.Join(errs...))
	}
	return cfg, nil
}

// URL form only, one format for the pool and migrations. The prefix check is case-sensitive
// like pgx's. url.Parse errors are never returned: they quote the raw URL, password included.
func isPostgresURL(raw string) bool {
	if !strings.HasPrefix(raw, "postgres://") && !strings.HasPrefix(raw, "postgresql://") {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	// u.Query() silently drops badly encoded parameters, so parse strictly.
	query, err := url.ParseQuery(u.RawQuery)
	if err != nil {
		return false
	}
	return u.Hostname() != "" || query.Get("host") != ""
}

// LoadSMTP reads the mail settings. Host and port have no default, so a server deployed without
// them fails at startup, not at its first invite. Errors never quote a value: it may hold a secret.
func LoadSMTP(getenv func(string) string) (mail.SMTPConfig, error) {
	cfg := mail.SMTPConfig{
		Host:     strings.ToLower(strings.TrimSpace(getenv("SMTP_HOST"))),
		Port:     strings.TrimSpace(getenv("SMTP_PORT")),
		Username: strings.TrimSpace(getenv("SMTP_USER")),
		Password: getenv("SMTP_PASS"),
	}
	var errs []error
	switch {
	case cfg.Host == "":
		errs = append(errs, errors.New("SMTP_HOST is required"))
	case net.ParseIP(cfg.Host) == nil && !hostName(cfg.Host):
		errs = append(errs, errors.New("SMTP_HOST must be a bare host name or IP address, without scheme, credentials or port"))
	}
	switch {
	case cfg.Port == "":
		errs = append(errs, errors.New("SMTP_PORT is required"))
	case cfg.Port == implicitTLSPort:
		errs = append(errs, errors.New("SMTP_PORT 465 (implicit TLS) isn't supported; use the provider's STARTTLS port, usually 587"))
	case !validListenAddr(":" + cfg.Port):
		errs = append(errs, errors.New("SMTP_PORT must be a port from 1 to 65535"))
	}
	if (cfg.Username == "") != (cfg.Password == "") {
		errs = append(errs, errors.New("SMTP_USER and SMTP_PASS must be set together"))
	}
	rawFrom := strings.TrimSpace(getenv("MAIL_FROM"))
	if rawFrom == "" {
		rawFrom = defaultMailFrom
	}
	from, err := netmail.ParseAddress(rawFrom)
	if err != nil {
		errs = append(errs, errors.New(`MAIL_FROM must be an address like "Family Hub <noreply@family.example.com>"`))
	} else {
		cfg.From = *from
	}
	if len(errs) > 0 {
		return mail.SMTPConfig{}, fmt.Errorf("invalid mail config: %w", errors.Join(errs...))
	}
	return cfg, nil
}

// LoadBaseURL reads BASE_URL, the origin the app is reached at, for links in emails.
func LoadBaseURL(getenv func(string) string) (string, error) {
	raw := strings.TrimSpace(getenv("BASE_URL"))
	if raw == "" {
		return "", errors.New("BASE_URL is required")
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", errBaseURL
	}
	host, port := strings.ToLower(u.Hostname()), u.Port()
	ip, ipErr := netip.ParseAddr(host)
	// Browsers rewrite these (an IPv4-mapped IPv6, or a name ending in a number) in Origin.
	validHost := (ipErr == nil && !ip.Is4In6() && ip.Zone() == "") || (hostName(host) && !endsInNumber(host))
	validPort := (port == "" && !strings.HasSuffix(u.Host, ":")) || (port != "" && validListenAddr(":"+port))
	if (u.Scheme != "http" && u.Scheme != "https") || !validHost || !validPort || u.User != nil ||
		(u.Path != "" && u.Path != "/") || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" {
		return "", errBaseURL
	}
	// Browsers leave a default port out of Origin, so the origin must too.
	if port == defaultPorts[u.Scheme] {
		port = ""
	}
	if ipErr == nil {
		host = ip.String()
		if ip.Is6() {
			host = "[" + host + "]"
		}
	}
	origin := u.Scheme + "://" + host
	if port != "" {
		origin += ":" + port
	}
	return origin, nil
}

// LoadMedia reads the bucket settings. The endpoints stay empty on AWS; locally they name the Garage from compose.
func LoadMedia(getenv func(string) string) (Media, error) {
	cfg := Media{Storage: storage.Config{
		Endpoint:        strings.TrimSpace(getenv("S3_ENDPOINT")),
		PublicEndpoint:  strings.TrimSpace(getenv("S3_PUBLIC_ENDPOINT")),
		Region:          strings.TrimSpace(getenv("S3_REGION")),
		Bucket:          strings.TrimSpace(getenv("S3_BUCKET")),
		AccessKeyID:     strings.TrimSpace(getenv("S3_ACCESS_KEY_ID")),
		SecretAccessKey: getenv("S3_SECRET_ACCESS_KEY"),
	}}
	var errs []error
	for name, value := range map[string]string{
		"S3_REGION": cfg.Storage.Region, "S3_BUCKET": cfg.Storage.Bucket,
		"S3_ACCESS_KEY_ID": cfg.Storage.AccessKeyID, "S3_SECRET_ACCESS_KEY": cfg.Storage.SecretAccessKey,
	} {
		if value == "" {
			errs = append(errs, fmt.Errorf("%s is required", name))
		}
	}
	for name, value := range map[string]string{"S3_ENDPOINT": cfg.Storage.Endpoint, "S3_PUBLIC_ENDPOINT": cfg.Storage.PublicEndpoint} {
		if value != "" && !endpointURL(value) {
			errs = append(errs, fmt.Errorf("%s must be an http(s) origin like http://localhost:3900, without a path", name))
		}
	}
	pathStyle, err := parseBool("S3_PATH_STYLE", getenv("S3_PATH_STYLE"), false)
	if err != nil {
		errs = append(errs, err)
	}
	cfg.Storage.PathStyle = pathStyle
	cfg.MaxUploadBytes = defaultMaxUploadBytes
	if raw := strings.TrimSpace(getenv("MAX_UPLOAD_BYTES")); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 || n > maxUploadBytes {
			errs = append(errs, fmt.Errorf("MAX_UPLOAD_BYTES must be a whole number of bytes from 1 to %d (5 GiB)", maxUploadBytes))
		} else {
			cfg.MaxUploadBytes = n
		}
	}
	if len(errs) > 0 {
		slices.SortFunc(errs, func(a, b error) int { return strings.Compare(a.Error(), b.Error()) })
		return Media{}, fmt.Errorf("invalid media config: %w", errors.Join(errs...))
	}
	return cfg, nil
}

func endpointURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != "" && u.User == nil &&
		(u.Path == "" || u.Path == "/") && u.RawQuery == "" && u.Fragment == ""
}

// LoadTimezone reads APP_TIMEZONE, an IANA name like America/New_York (the default).
func LoadTimezone(getenv func(string) string) (*time.Location, error) {
	name := strings.TrimSpace(getenv("APP_TIMEZONE"))
	if name == "" {
		name = defaultTimezone
	}
	// LoadLocation also takes "Local" and "", which would follow the server's own setting.
	loc, err := time.LoadLocation(name)
	if err != nil || strings.EqualFold(name, "Local") {
		return nil, fmt.Errorf("APP_TIMEZONE must be an IANA timezone like America/New_York, got %q", name)
	}
	return loc, nil
}

func endsInNumber(host string) bool {
	last := host[strings.LastIndex(host, ".")+1:]
	hex, isHex := strings.CutPrefix(last, "0x")
	return strings.Trim(last, "0123456789") == "" || (isHex && strings.Trim(hex, "0123456789abcdef") == "")
}

// A DNS name (RFC 1123): dot-separated labels of lowercase letters, digits and inner hyphens.
func hostName(host string) bool {
	if len(host) > maxHostLen {
		return false
	}
	for label := range strings.SplitSeq(host, ".") {
		if label == "" || len(label) > maxLabelLen || label[0] == '-' || label[len(label)-1] == '-' ||
			strings.Trim(label, "abcdefghijklmnopqrstuvwxyz0123456789-") != "" {
			return false
		}
	}
	return true
}

func validListenAddr(addr string) bool {
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return false
	}
	// Round-trip so "+8080" and "08080" fail here rather than at net.Listen.
	n, err := strconv.Atoi(port)
	return err == nil && strconv.Itoa(n) == port && n >= 1 && n <= 65535
}

func parseBool(name, raw string, unset bool) (bool, error) {
	switch v := strings.ToLower(strings.TrimSpace(raw)); v {
	case "":
		return unset, nil
	case "false":
		return false, nil
	case "true":
		return true, nil
	default:
		return false, fmt.Errorf("%s must be true or false, got %q", name, raw)
	}
}
