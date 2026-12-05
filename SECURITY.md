# Security

## Threat model (short)

Hookline receives event payloads and delivers them to configured endpoints. Main risks:

- **SSRF**: an attacker configures an endpoint URL pointing to internal services or metadata addresses. Mitigation: URL validation, DNS resolution checks, blocking private/loopback/link-local/metadata ranges in production, no redirect following, explicit dev flag for private networks.
- **Signature forgery / replay**: an attacker modifies payloads or replays old deliveries. Mitigation: Standard Webhooks HMAC-SHA256 signatures (`webhook-id`, `webhook-timestamp`, `webhook-signature`), 5-minute timestamp tolerance, constant-time comparison.
- **Credential leakage**: API keys or endpoint secrets exposed. Mitigation: API keys stored as hashes (only prefix shown), endpoint secrets shown once at creation, session cookies HttpOnly/SameSite=Lax.
- **Cross-tenant access (IDOR)**: a user reads or mutates another organization's resources. Mitigation: all queries scoped by organization id; tests cover cross-org access.
- **Abuse / DoS**: excessive ingest or auth attempts. Mitigation: rate limit on auth routes and on ingest (`POST /v1/messages`) only; no global rate limit.
- **Payload/response abuse**: oversized payloads or large responses. Mitigation: payload limit 256 KB, response body captured up to 2 KB, request timeout 15s.
- **Header injection / unsafe redirects**: destination redirects to internal targets. Mitigation: redirects are not followed.

## Reporting

If you find a security issue, report it privately to the maintainers before public disclosure.
