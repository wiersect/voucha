# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-06

### Added
- **Hybrid Verification Engine (`core/`)**: Adaptive SHA-256 Proof-of-Work checkbox with automatic step-up to a server-rendered RGBA PNG visual jigsaw slider puzzle when behavioral or rate-burst risk increases.
- **Zero-Dependency Server PNG Encoder (`core/puzzle.mjs`)**: Procedural jigsaw artwork and cutout layers rendered server-side via built-in `node:zlib`.
- **Dual-Mode Storage (`MemoryStore` & `RedisStore`)**: Single-node memory/JSON persistence plus a built-in zero-dependency RESP2 TCP/TLS Redis client (`redis://` & `rediss://`) and external `ioredis` / `node-redis` adapter support.
- **Embeddable Web Component (`widget/voucha-widget.js`)**: Isolated Shadow DOM `<voucha-widget>` (`9.00 KB` gzipped) with Web Worker SHA-256 PoW, Light DOM hidden form input, dark/light/auto themes, and keyboard controls.
- **Official Framework Wrappers (`integrations/`)**: Subpath exports `voucha/react` (with `forwardRef`) and `voucha/vue` (with `v-model`), plus full TypeScript declarations (`types/`).
- **Self-Hosted Server, Playground & Admin Dashboard (`server/`, `dashboard/`)**: Turnstile/reCAPTCHA-compatible `/api/v1/siteverify`, live protocol inspector playground (`/`), and sitekey/analytics dashboard (`/admin`).
- **Production Deployment & CI**: Non-root `Dockerfile`, `docker-compose.yml` (Voucha + Redis 7), and GitHub Actions CI & Release workflows.

### Security
- Sealed all challenge parameters (including `expectedSliderX`) using authenticated **AES-256-GCM** so puzzle target coordinates never leave the server in plaintext.
- Signed verification tokens with **HMAC-SHA256** checked via `crypto.timingSafeEqual`.
- Enforced single-attempt challenge redemption and atomic single-use token replay protection (`SET ... PX ... NX` in Redis).
