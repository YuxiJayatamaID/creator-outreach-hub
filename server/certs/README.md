# Supabase database trust anchor

`supabase-prod-ca-2021.crt` is a public CA certificate, not a private key or
database credential. The Rust email reader adds it to its own TLS connector.
Certificate chain and hostname verification remain enabled. Entra and other
HTTP clients keep their existing trust configuration.

Source: https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt

Downloaded on 2026-12-15. File SHA-256:
`700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`.

The URL is the certificate download used by the official Supabase Studio
SSLConfiguration component (prior to its configurable URL template). Supabase's
[SSL guide](https://supabase.com/docs/guides/platform/ssl-enforcement) describes
adding this CA for verified database connections.

The isolated CI test creates its own temporary CA and server key. It verifies
acceptance of a valid chain/hostname and rejection of a wrong hostname and an
untrusted CA. Company database credentials and data are not used in that test.
