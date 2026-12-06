#!/usr/bin/env node
import path from 'node:path';
import { createVouchaServer } from './app.mjs';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' || arg === '-p') out.port = Number(argv[++i]);
    else if (arg === '--host' || arg === '-h') out.host = argv[++i];
    else if (arg === '--persist') out.persistPath = argv[++i];
    else if (arg === '--redis') out.redisUrl = argv[++i];
    else if (arg === '--help') out.help = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

if (args.help) {
  console.log(`
Voucha — Open-Source Hybrid CAPTCHA Server

Usage:
  voucha [--port 3000] [--host 127.0.0.1] [--persist ./.voucha-data.json] [--redis redis://127.0.0.1:6379]

Environment variables:
  PORT               HTTP listen port (default: 3000)
  HOST               Bind host (default: 127.0.0.1)
  VOUCHA_SECRET      Master secret for AES-256-GCM challenge sealing
  VOUCHA_ADMIN_KEY   Optional admin key for /api/v1/admin/* endpoints
  VOUCHA_DATA_FILE   Optional path for local JSON persistence (memory mode)
  REDIS_URL          Optional Redis URL (redis:// or rediss://) for distributed store
`);
  process.exit(0);
}

const port = Number.isFinite(args.port) ? args.port : Number(process.env.PORT || 3000);
const host = args.host || process.env.HOST || '127.0.0.1';
const redisUrl = args.redisUrl || process.env.REDIS_URL || null;
const persistPath = args.persistPath || process.env.VOUCHA_DATA_FILE || path.resolve(process.cwd(), '.voucha-data.json');

const app = createVouchaServer({
  port,
  host,
  redisUrl,
  persistPath: redisUrl ? null : persistPath,
});

const bound = await app.listen(port, host);
console.log('');
console.log('  Voucha Hybrid CAPTCHA Server is running!');
console.log(`  • Storage    : ${redisUrl ? 'Redis (Distributed)' : 'Memory + Local JSON'}`);
console.log(`  • Playground : http://${bound.host}:${bound.port}/`);
console.log(`  • Admin UI   : http://${bound.host}:${bound.port}/admin`);
console.log(`  • Widget JS  : http://${bound.host}:${bound.port}/dist/voucha-widget.min.js`);
console.log(`  • Health API : http://${bound.host}:${bound.port}/api/v1/health`);
console.log('');
