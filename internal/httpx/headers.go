// Package httpx holds HTTP helpers shared by the router and handlers.
package httpx

import "net/http"

// SecurityHeaders sets the headers every answer carries. Pages may load and upload photos from mediaOrigin, the
// bucket's (§12), and preview one picked on the device (blob:); default-src doesn't cover framing.
func SecurityHeaders(mediaOrigin string) func(http.Handler) http.Handler {
	policy := "default-src 'self'; img-src 'self' blob: " + mediaOrigin + "; connect-src 'self' " + mediaOrigin + "; frame-ancestors 'none'"
	return func(next http.Handler) http.Handler {
		return securityHeaders(policy, next)
	}
}

func securityHeaders(policy string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", policy)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "same-origin")
		h.Set("X-Robots-Tag", "noindex")
		next.ServeHTTP(w, r)
	})
}

// NoStore keeps API answers out of every cache: they depend on who is signed in, and contacts must
// be fetched fresh each time (§5.2).
func NoStore(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}
