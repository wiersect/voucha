import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const banner = `/*! Voucha v${pkg.version} | MIT License */\n`;

function safeMinifyJs(src) {
  let out = '';
  let i = 0;
  const len = src.length;
  let lastNonWs = '';

  const canStartRegex = (prev) => !prev || '([,=!:;{?+-*%&|^~<>'.includes(prev) || prev === '\n';

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    // String
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const c = src[i];
        out += c;
        i++;
        if (c === '\\' && i < len) {
          out += src[i];
          i++;
          continue;
        }
        if (c === quote) break;
      }
      lastNonWs = quote;
      continue;
    }

    // Template
    if (ch === '`') {
      out += ch;
      i++;
      let exprDepth = 0;
      while (i < len) {
        const c = src[i];
        out += c;
        i++;
        if (c === '\\' && i < len) {
          out += src[i];
          i++;
          continue;
        }
        if (c === '$' && src[i] === '{') {
          out += '{';
          i++;
          exprDepth++;
          continue;
        }
        if (exprDepth > 0) {
          if (c === '{') exprDepth++;
          else if (c === '}') exprDepth--;
          continue;
        }
        if (c === '`') break;
      }
      lastNonWs = '`';
      continue;
    }

    // Regex
    if (ch === '/' && next !== '/' && next !== '*' && canStartRegex(lastNonWs)) {
      out += ch;
      i++;
      let inClass = false;
      while (i < len) {
        const c = src[i];
        out += c;
        i++;
        if (c === '\\' && i < len) {
          out += src[i];
          i++;
          continue;
        }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) break;
      }
      while (i < len && /[a-z]/i.test(src[i])) {
        out += src[i];
        i++;
      }
      lastNonWs = '/';
      continue;
    }

    out += ch;
    if (ch !== ' ' && ch !== '\t' && ch !== '\r') lastNonWs = ch;
    i++;
  }

  const compact = [];
  for (const rawLine of out.split('\n')) {
    const trimmed = rawLine.trim();
    if (trimmed.length > 0) compact.push(trimmed);
  }
  return compact.join('\n');
}

function formatSize(bytes) {
  return `${(bytes / 1024).toFixed(2)} KB (${bytes} B)`;
}

fs.mkdirSync(DIST, { recursive: true });

const widgetSrc = fs.readFileSync(path.join(ROOT, 'widget', 'voucha-widget.js'), 'utf8');
const devBundle = banner + widgetSrc;
const minBundle = banner + safeMinifyJs(widgetSrc) + '\n';

new vm.Script(devBundle, { filename: 'dist/voucha-widget.js' });
new vm.Script(minBundle, { filename: 'dist/voucha-widget.min.js' });

fs.writeFileSync(path.join(DIST, 'voucha-widget.js'), devBundle, 'utf8');
fs.writeFileSync(path.join(DIST, 'voucha-widget.min.js'), minBundle, 'utf8');

const dtsSrc = path.join(ROOT, 'types', 'index.d.ts');
if (fs.existsSync(dtsSrc)) {
  fs.copyFileSync(dtsSrc, path.join(DIST, 'index.d.ts'));
}

const devGzip = zlib.gzipSync(Buffer.from(devBundle, 'utf8')).length;
const minGzip = zlib.gzipSync(Buffer.from(minBundle, 'utf8')).length;

console.log(`Built Voucha v${pkg.version} artifacts (syntax verified via node:vm):`);
console.log(`  • dist/voucha-widget.js     : ${formatSize(Buffer.byteLength(devBundle))} | gzip: ${formatSize(devGzip)}`);
console.log(`  • dist/voucha-widget.min.js : ${formatSize(Buffer.byteLength(minBundle))} | gzip: ${formatSize(minGzip)}`);
console.log(`  • dist/index.d.ts           : copied`);
