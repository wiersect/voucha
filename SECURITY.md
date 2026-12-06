# Security Policy

## Security Model
- **AES-256-GCM Authenticated Challenge Sealing**: Challenge state (including `expectedSliderX` for jigsaw puzzles) is encrypted with `AES-256-GCM` on the server so clients never receive answers in plaintext.
- **HMAC-SHA256 Signed Verification Tokens**: Verification tokens (`vt_v1.<payload>.<sig>`) are signed with `HMAC-SHA256` and verified using `crypto.timingSafeEqual`.
- **Single-Attempt & Anti-Replay Enforcement**: Each `challengeId` allows only one verification attempt, and each `voucha-token` can only be redeemed once on `/api/v1/siteverify`.

## Production Recommendations
- Set `VOUCHA_SECRET` and `VOUCHA_ADMIN_KEY` to random values of at least 32 bytes.
- Run behind an HTTPS reverse proxy (Nginx, Caddy, or Cloudflare).
- Keep `allowDemoOverride` disabled on production sitekeys.

## Reporting a Vulnerability
Please report security issues privately via GitHub Security Advisories before disclosing details publicly.
