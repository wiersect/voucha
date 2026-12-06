# Contributing to Voucha

Thank you for contributing to **Voucha**!

## Design Principles
1. **Zero External Runtime Dependencies**: Keep the core library, Redis client, widget, and server dependency-free using native Node.js 20+ and Browser Web APIs.
2. **Privacy-First**: Do not add tracking cookies, cross-site fingerprinting, or PII storage.
3. **Security by Default**: Keep all challenge secrets (including jigsaw coordinates) encrypted server-side with single-use replay protection.

## Local Development
```bash
npm run build
npm test
npm run dev
```

## Pull Request Checklist
- Add or update unit tests in `test/` for every feature or bug fix.
- Ensure `npm run build` and `npm test` pass cleanly.
- Update `types/*.d.ts` when changing any public API.
