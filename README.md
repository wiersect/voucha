<p align="center">
  <img src="./assets/banner.svg" alt="Voucha — Hybrid Proof-of-Work & Zero-Leak Visual Jigsaw CAPTCHA" width="760" />
</p>

<p align="center">
  <a href="https://github.com/wiersect/voucha/actions/workflows/ci.yml"><img src="https://github.com/wiersect/voucha/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/wiersect/voucha/releases/latest"><img src="https://img.shields.io/github/v/release/wiersect/voucha?color=6366f1" alt="Release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-10b981.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-339933.svg" alt="Node >=20" />
  <img src="https://img.shields.io/badge/dependencies-0-22d3ee.svg" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/widget-9.0%20KB%20gzip-4f46e5.svg" alt="Widget Size" />
</p>

<p align="center">
  <a href="#why-voucha">Why Voucha</a> ·
  <a href="#protocol-architecture">Architecture</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#integration-guide">Integrations</a> ·
  <a href="#deploy-with-docker--redis">Docker &amp; Redis</a> ·
  <a href="#project-layout">Layout</a> ·
  <a href="./SECURITY.md">Security</a>
</p>

---

**Voucha** is a privacy-first, self-hostable **Hybrid Proof-of-Work & Adaptive Visual Jigsaw CAPTCHA** platform built with **zero external runtime dependencies**.

Normal visitors pass seamlessly via a fast **SHA-256 Proof-of-Work** Web Worker (~60–180 ms). When behavioral signals or IP burst rates look suspicious, Voucha automatically steps up to a **server-rendered PNG jigsaw puzzle** whose target coordinate is sealed in **AES-256-GCM** and never exposed to the client.

---

## Why Voucha?

| Capability | Voucha | Cloud CAPTCHAs (reCAPTCHA / hCaptcha) | PoW-Only CAPTCHAs |
| --- | :---: | :---: | :---: |
| **Zero Tracking Cookies / PII** | Yes | No | Yes |
| **Self-Hosted & Open Source (MIT)** | Yes | No | Yes |
| **Zero External Runtime Dependencies** | **Yes** | N/A | Varies |
| **Adaptive Visual Jigsaw Step-Up** | **Yes** | Yes | No |
| **Zero Client Target Coordinate Leak** | **AES-256-GCM + Server PNG** | Cloud-side | N/A |
| **Distributed Redis Anti-Replay** | **Built-in RESP2 + Adapter** | Cloud-side | External |
| **Drop-in `/siteverify` Pattern** | **Yes** | Yes | Partial |

---

## Protocol Architecture

```mermaid
sequenceDiagram
    participant U as Browser (<voucha-widget>)
    participant V as Voucha Server / SDK
    participant R as MemoryStore / RedisStore
    participant B as App Backend

    U->>V: POST /api/v1/challenge (sitekey + privacy-safe signals)
    V->>R: Increment sliding IP rate counter
    V->>V: Risk Engine scores interaction
    Note over V: Low risk -> PoW only<br/>Suspicious -> PoW + Server RGBA PNG Jigsaw<br/>Target X sealed inside AES-256-GCM challengeToken
    V-->>U: { salt, difficulty, requirePuzzle, challengeToken, puzzle? }
    U->>U: Web Worker computes SHA-256 PoW (+ user slides puzzle if step-up)
    U->>V: POST /api/v1/challenge/verify { challengeToken, powNonce, puzzleSolution? }
    V->>R: Atomic consumeOnce(challengeId)
    V->>V: O(1) SHA-256 verify + AES-GCM unseal + alignment check
    V-->>U: Signed single-use HMAC-SHA256 voucha-token
    U->>B: Submit form (auto-injected hidden voucha-token)
    B->>V: POST /api/v1/siteverify { secret, response } (or in-process SDK)
    V->>R: Atomic consumeOnce(tokenJti)
    V-->>B: { success: true, mode, riskScore, challengeTs }
```

---

## Footprint & Performance

| Metric | Value |
| --- | --- |
| Browser widget (`dist/voucha-widget.min.js`) | **9.00 KB gzip** (`30.2 KB` raw) |
| External runtime dependencies | **0** (Node.js 20+ built-ins only) |
| Server PoW verification cost | **O(1)** — 1 SHA-256 hash (`< 0.02 ms`) |
| Server RGBA PNG jigsaw generation | `~3 ms` (`300x150` bg + `62x150` piece via `node:zlib`) |
| Token & challenge cryptography | `AES-256-GCM` + `HMAC-SHA256` (`crypto.timingSafeEqual`) |

---

## Quick Start

Requirement: **Node.js 20+** (zero `npm install` needed).

```bash
git clone https://github.com/wiersect/voucha.git
cd voucha

# 1. Build widget bundles & verify syntax via node:vm
npm run build

# 2. Run unit, Redis RESP2, wrapper & HTTP integration tests
npm test

# 3. Start self-hosted server + Playground + Admin Dashboard
npm start
```

Local URLs:
- **Interactive Playground**: `http://127.0.0.1:3000/`
- **Admin Dashboard**: `http://127.0.0.1:3000/admin`
- **Widget Bundle**: `http://127.0.0.1:3000/dist/voucha-widget.min.js`
- **Health Endpoint**: `http://127.0.0.1:3000/api/v1/health`

---

## Integration Guide

### 1. HTML Web Component (`<voucha-widget>`)

```html
<script src="https://captcha.example.com/dist/voucha-widget.min.js" defer></script>

<form action="/register" method="POST">
  <input type="email" name="email" required />
  <voucha-widget
    sitekey="vk_demo_public"
    endpoint="https://captcha.example.com/api/v1"
    theme="auto"
  ></voucha-widget>
  <button type="submit">Sign Up</button>
</form>
```

- **Element API**: `getResponse()`, `isVerified()`, `execute()`, `reset()`
- **DOM Events** (`bubbles: true, composed: true`): `voucha:verified`, `voucha:stepup`, `voucha:error`, `voucha:expired`, `voucha:reset`

### 2. React (`voucha/react`) & Vue 3 (`voucha/vue`)

React and Vue are optional `peerDependencies` — backend installs stay completely zero-dependency.

**React / Next.js:**
```jsx
import { useRef, useState } from 'react';
import { VouchaCaptcha } from 'voucha/react';

export function SignUpForm() {
  const captchaRef = useRef(null);
  const [token, setToken] = useState('');

  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <VouchaCaptcha
        ref={captchaRef}
        sitekey="vk_demo_public"
        endpoint="/api/v1"
        theme="auto"
        onVerify={(tok) => setToken(tok)}
        onExpire={() => setToken('')}
      />
      <button type="submit" disabled={!token}>Sign Up</button>
    </form>
  );
}
```

**Vue 3 / Nuxt (`v-model`):**
```vue
<script setup>
import { ref } from 'vue';
import { VouchaCaptcha } from 'voucha/vue';

const token = ref('');
</script>

<template>
  <VouchaCaptcha v-model="token" sitekey="vk_demo_public" endpoint="/api/v1" />
</template>
```

### 3. Node.js / Express / Edge SDK (`MemoryStore` & `RedisStore`)

```js
import { Voucha, RedisStore } from 'voucha';

const voucha = new Voucha({
  secret: process.env.VOUCHA_SECRET,
  store: new RedisStore({ url: process.env.REDIS_URL }), // or { client: ioredisClient }
});

// Direct async verification
const verdict = await voucha.siteverifyAsync({
  token: req.body['voucha-token'],
  secret: process.env.VOUCHA_SECRET,
});

// Express / Connect middleware
app.post('/api/register', voucha.middlewareAsync(), (req, res) => {
  res.json({ ok: true, verification: req.voucha });
});

// Web Standard Request (Next.js App Router / Hono / Bun / Deno)
const edgeVerdict = await voucha.fetchVerify(request);
```

### 4. Polyglot HTTP API (`/api/v1/siteverify`)

Accepts both `application/json` and `application/x-www-form-urlencoded` (drop-in pattern for Go, Rust, PHP, Python, Ruby, Java):

```bash
curl -X POST http://127.0.0.1:3000/api/v1/siteverify \
  -H "Content-Type: application/json" \
  -d '{
    "secret": "sk_demo_secret_change_me",
    "response": "<voucha-token>"
  }'
```

```json
{
  "success": true,
  "challengeTs": "2026-12-06T00:00:00.000Z",
  "sitekey": "vk_demo_public",
  "mode": "hybrid-stepup",
  "riskScore": 55,
  "errorCodes": []
}
```

---

## Deploy with Docker & Redis

Run Voucha + persistent Redis 7 with a single command:

```bash
VOUCHA_SECRET="$(openssl rand -hex 32)" \
VOUCHA_ADMIN_KEY="$(openssl rand -hex 24)" \
docker compose up -d --build
```

Standalone container:
```bash
docker build -t voucha:latest .
docker run -p 3000:3000 -e VOUCHA_SECRET="your-32-byte-secret" voucha:latest
```

---

## Project Layout

Every root directory has a dedicated purpose:

```text
voucha/
├── .github/                 # CI/Release workflows & issue/PR templates
├── assets/                  # Branding & documentation vector assets
├── core/                    # Crypto, risk engine, PNG jigsaw generator, stores & SDK entry
├── dashboard/               # Interactive Playground & Admin Dashboard UI
├── dist/                    # Built widget bundles & distributed TypeScript declarations
├── integrations/            # Official React (voucha/react) & Vue 3 (voucha/vue) wrappers
├── scripts/                 # Zero-dependency bundler, minifier & syntax verifier
├── server/                  # Self-hosted HTTP API server & CLI entrypoint
├── test/                    # Deterministic unit, RESP2 Redis, wrapper & HTTP tests
├── types/                   # TypeScript definitions (core, react, vue)
├── widget/                  # <voucha-widget> Web Component source
├── CHANGELOG.md
├── Dockerfile
└── docker-compose.yml
```

---

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP server port |
| `HOST` | `127.0.0.1` | Bind address (`0.0.0.0` in Docker/VPS) |
| `VOUCHA_SECRET` | dev fallback | Master secret for AES-256-GCM challenge sealing |
| `VOUCHA_ADMIN_KEY` | *(loopback only)* | Required `x-admin-key` header for `/api/v1/admin/*` |
| `VOUCHA_DATA_FILE` | `./.voucha-data.json` | Local JSON persistence path (memory mode) |
| `REDIS_URL` | *(disabled)* | Redis connection URL (`redis://` or `rediss://`) |

---

## Security & License

- See [SECURITY.md](./SECURITY.md) for the cryptographic threat model and disclosure policy.
- See [CONTRIBUTING.md](./CONTRIBUTING.md) for contribution guidelines and [CHANGELOG.md](./CHANGELOG.md) for release history.
- Released under the [MIT](./LICENSE) license.
