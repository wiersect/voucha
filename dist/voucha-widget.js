/*! Voucha v0.1.0 | MIT License */
// <voucha-widget> Web Component
(function (global) {
  'use strict';

  if (typeof window === 'undefined' || typeof customElements === 'undefined') {
    return;
  }

  const STRINGS = {
    en: {
      prompt: 'I am human',
      verifying: 'Verifying...',
      verified: 'Verified',
      stepupTitle: 'Additional Verification',
      stepupHint: 'Slide the puzzle piece into place',
      checking: 'Checking alignment...',
      mismatch: 'Not aligned, please try again',
      expired: 'Verification expired, click again',
      blocked: 'Interaction temporarily blocked',
      error: 'Connection failed, click to retry',
      refreshLabel: 'Refresh puzzle',
      sliderAria: 'Slide puzzle piece right',
      bgAlt: 'Puzzle background',
      pieceAlt: 'Puzzle piece',
      hybridTag: 'Hybrid Puzzle',
      brand: 'Protected by',
    },
  };

  // SHA-256 PoW core
  const POW_CORE_SOURCE = `
    var K = new Uint32Array([
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ]);
    var W = new Int32Array(64);
    var encoder = new TextEncoder();

    function sha256FirstWord(str) {
      var bytes = encoder.encode(str);
      var len = bytes.length;
      var totalLen = ((len + 9 + 63) & ~63);
      var padded = new Uint8Array(totalLen);
      padded.set(bytes);
      padded[len] = 0x80;
      var bitLenHi = Math.floor((len * 8) / 4294967296);
      var bitLenLo = (len * 8) >>> 0;
      var dv = new DataView(padded.buffer);
      dv.setUint32(totalLen - 8, bitLenHi, false);
      dv.setUint32(totalLen - 4, bitLenLo, false);

      var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
      var h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

      for (var off = 0; off < totalLen; off += 64) {
        for (var i = 0; i < 16; i++) {
          W[i] = dv.getInt32(off + i * 4, false);
        }
        for (var i = 16; i < 64; i++) {
          var w15 = W[i - 15];
          var w2 = W[i - 2];
          var s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
          var s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
          W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
        }

        var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
        for (var i = 0; i < 64; i++) {
          var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
          var ch = (e & f) ^ (~e & g);
          var t1 = (h + S1 + ch + K[i] + W[i]) | 0;
          var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
          var maj = (a & b) ^ (a & c) ^ (b & c);
          var t2 = (S0 + maj) | 0;
          h = g; g = f; f = e; e = (d + t1) | 0;
          d = c; c = b; b = a; a = (t1 + t2) | 0;
        }

        h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
        h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
      }

      return h0 >>> 0;
    }

    function matchesDifficulty(firstWord, difficulty) {
      if (difficulty <= 0) return true;
      if (difficulty >= 32) return firstWord === 0;
      return (firstWord >>> (32 - difficulty)) === 0;
    }
  `;

  const WORKER_SCRIPT = `
    ${POW_CORE_SOURCE}
    self.onmessage = function (ev) {
      var salt = ev.data.salt;
      var difficulty = ev.data.difficulty;
      var start = Date.now();
      var prefix = salt + ':';
      var nonce = 0;
      while (true) {
        if (matchesDifficulty(sha256FirstWord(prefix + nonce), difficulty)) {
          self.postMessage({ nonce: nonce, hashes: nonce + 1, durationMs: Date.now() - start });
          return;
        }
        nonce++;
      }
    };
  `;

  const runFallbackPow = (function () {
    const factory = new Function(POW_CORE_SOURCE + 'return { sha256FirstWord: sha256FirstWord, matchesDifficulty: matchesDifficulty };');
    const helpers = factory();
    return function solveMainThread(salt, difficulty, signal) {
      return new Promise(function (resolve, reject) {
        const start = Date.now();
        const prefix = salt + ':';
        let nonce = 0;
        function chunk() {
          if (signal && signal.aborted) {
            reject(new Error('ABORTED'));
            return;
          }
          const limit = nonce + 2500;
          while (nonce < limit) {
            if (helpers.matchesDifficulty(helpers.sha256FirstWord(prefix + nonce), difficulty)) {
              resolve({ nonce: nonce, hashes: nonce + 1, durationMs: Date.now() - start });
              return;
            }
            nonce++;
          }
          setTimeout(chunk, 0);
        }
        chunk();
      });
    };
  })();

  function computePow(salt, difficulty, abortSignal) {
    return new Promise(function (resolve, reject) {
      if (abortSignal && abortSignal.aborted) {
        reject(new Error('ABORTED'));
        return;
      }
      if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
        let workerUrl = null;
        let worker = null;
        try {
          const blob = new Blob([WORKER_SCRIPT], { type: 'application/javascript' });
          workerUrl = URL.createObjectURL(blob);
          worker = new Worker(workerUrl);
          const cleanup = function () {
            if (worker) {
              worker.terminate();
              worker = null;
            }
            if (workerUrl) {
              URL.revokeObjectURL(workerUrl);
              workerUrl = null;
            }
          };
          if (abortSignal) {
            abortSignal.addEventListener('abort', function () {
              cleanup();
              reject(new Error('ABORTED'));
            }, { once: true });
          }
          worker.onmessage = function (ev) {
            cleanup();
            resolve(ev.data);
          };
          worker.onerror = function () {
            cleanup();
            runFallbackPow(salt, difficulty, abortSignal).then(resolve, reject);
          };
          worker.postMessage({ salt: salt, difficulty: difficulty });
          return;
        } catch (_err) {
          if (worker) worker.terminate();
          if (workerUrl) URL.revokeObjectURL(workerUrl);
        }
      }
      runFallbackPow(salt, difficulty, abortSignal).then(resolve, reject);
    });
  }

  function buildStyles() {
    return `
      :host {
        --vc-bg: #ffffff;
        --vc-surface: #f8fafc;
        --vc-border: #cbd5e1;
        --vc-border-hover: #6366f1;
        --vc-text: #0f172a;
        --vc-muted: #64748b;
        --vc-accent: #4f46e5;
        --vc-accent-soft: rgba(79, 70, 229, 0.12);
        --vc-success: #10b981;
        --vc-danger: #ef4444;
        --vc-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
        --vc-track: #e2e8f0;
        display: inline-block;
        width: 304px;
        max-width: 100%;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        color: var(--vc-text);
        box-sizing: border-box;
        user-select: none;
        -webkit-user-select: none;
      }
      :host([theme="dark"]) {
        --vc-bg: #111827;
        --vc-surface: #1e293b;
        --vc-border: #334155;
        --vc-border-hover: #818cf8;
        --vc-text: #f8fafc;
        --vc-muted: #94a3b8;
        --vc-accent: #6366f1;
        --vc-accent-soft: rgba(99, 102, 241, 0.18);
        --vc-success: #10b981;
        --vc-danger: #f87171;
        --vc-shadow: 0 8px 24px rgba(2, 6, 23, 0.45);
        --vc-track: #0f172a;
      }
      @media (prefers-color-scheme: dark) {
        :host([theme="auto"]), :host(:not([theme])) {
          --vc-bg: #111827;
          --vc-surface: #1e293b;
          --vc-border: #334155;
          --vc-border-hover: #818cf8;
          --vc-text: #f8fafc;
          --vc-muted: #94a3b8;
          --vc-accent: #6366f1;
          --vc-accent-soft: rgba(99, 102, 241, 0.18);
          --vc-success: #10b981;
          --vc-danger: #f87171;
          --vc-shadow: 0 8px 24px rgba(2, 6, 23, 0.45);
          --vc-track: #0f172a;
        }
      }
      *, *::before, *::after { box-sizing: border-box; }
      .vc-wrap { position: relative; width: 100%; }
      .vc-hp { position: absolute; left: -9999px; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
      .vc-card {
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        min-height: 66px; padding: 12px 14px; background: var(--vc-bg);
        border: 1.5px solid var(--vc-border); border-radius: 12px; box-shadow: var(--vc-shadow);
        transition: border-color 0.2s ease, box-shadow 0.2s ease;
      }
      .vc-card:hover { border-color: var(--vc-border-hover); }
      .vc-card.is-verified { border-color: var(--vc-success); }
      .vc-card.is-error { border-color: var(--vc-danger); }
      .vc-trigger {
        display: flex; align-items: center; gap: 12px; background: transparent; border: 0;
        padding: 0; margin: 0; color: inherit; font: inherit; cursor: pointer; text-align: left; flex: 1; outline: none;
      }
      .vc-trigger:focus-visible .vc-box { box-shadow: 0 0 0 3px var(--vc-accent-soft); border-color: var(--vc-accent); }
      .vc-box {
        width: 26px; height: 26px; border-radius: 7px; border: 2px solid var(--vc-border);
        background: var(--vc-surface); display: flex; align-items: center; justify-content: center;
        flex-shrink: 0; transition: all 0.2s ease;
      }
      .vc-card.is-verifying .vc-box { border-color: var(--vc-accent); background: var(--vc-accent-soft); }
      .vc-card.is-verified .vc-box { border-color: var(--vc-success); background: var(--vc-success); color: #ffffff; }
      .vc-card.is-error .vc-box { border-color: var(--vc-danger); color: var(--vc-danger); }
      .vc-spinner {
        width: 14px; height: 14px; border: 2.2px solid transparent; border-top-color: var(--vc-accent);
        border-right-color: var(--vc-accent); border-radius: 50%; animation: vc-spin 0.65s linear infinite;
      }
      @keyframes vc-spin { to { transform: rotate(360deg); } }
      @keyframes vc-shake {
        0%, 100% { transform: translateX(0); }
        20% { transform: translateX(-6px); }
        40% { transform: translateX(6px); }
        60% { transform: translateX(-4px); }
        80% { transform: translateX(4px); }
      }
      .vc-shake { animation: vc-shake 0.36s ease; }
      .vc-label { font-size: 14px; font-weight: 600; line-height: 1.25; }
      .vc-sub { font-size: 11px; color: var(--vc-muted); margin-top: 2px; }
      .vc-brand { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; flex-shrink: 0; }
      .vc-brand-row { display: flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; letter-spacing: 0.02em; color: var(--vc-text); }
      .vc-brand-sub { font-size: 9.5px; color: var(--vc-muted); }
      .vc-puzzle {
        margin-top: 10px; padding: 12px; background: var(--vc-bg);
        border: 1.5px solid var(--vc-border); border-radius: 12px; box-shadow: var(--vc-shadow); display: none;
      }
      .vc-puzzle.is-open { display: block; }
      .vc-puzzle-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
      .vc-puzzle-title { font-size: 12.5px; font-weight: 700; }
      .vc-refresh {
        background: var(--vc-surface); border: 1px solid var(--vc-border); color: var(--vc-muted);
        border-radius: 6px; width: 26px; height: 26px; display: flex; align-items: center; justify-content: center;
        cursor: pointer; transition: color 0.15s ease, border-color 0.15s ease;
      }
      .vc-refresh:hover { color: var(--vc-text); border-color: var(--vc-border-hover); }
      .vc-stage {
        position: relative; width: 100%; aspect-ratio: 2 / 1; border-radius: 8px;
        overflow: hidden; background: var(--vc-surface); border: 1px solid var(--vc-border);
      }
      .vc-bg-img { display: block; width: 100%; height: 100%; object-fit: fill; pointer-events: none; user-select: none; }
      .vc-piece-img { position: absolute; top: 0; left: 0; height: 100%; width: auto; pointer-events: none; user-select: none; will-change: transform; }
      .vc-slider-wrap {
        position: relative; margin-top: 10px; height: 38px; border-radius: 19px; background: var(--vc-track);
        border: 1px solid var(--vc-border); display: flex; align-items: center; justify-content: center; overflow: hidden; touch-action: none;
      }
      .vc-slider-fill { position: absolute; left: 0; top: 0; bottom: 0; width: 0; background: var(--vc-accent-soft); pointer-events: none; }
      .vc-slider-hint { font-size: 12px; color: var(--vc-muted); pointer-events: none; z-index: 1; transition: opacity 0.15s ease; }
      .vc-knob {
        position: absolute; left: 2px; top: 2px; width: 44px; height: 32px; border-radius: 16px; border: 0;
        background: var(--vc-accent); color: #ffffff; display: flex; align-items: center; justify-content: center;
        cursor: grab; z-index: 2; box-shadow: 0 2px 8px rgba(79, 70, 229, 0.35); outline: none; touch-action: none;
      }
      .vc-knob:active { cursor: grabbing; }
      .vc-knob:focus-visible { box-shadow: 0 0 0 3px var(--vc-accent-soft), 0 2px 8px rgba(79, 70, 229, 0.35); }
      .vc-puzzle-msg { margin-top: 7px; min-height: 16px; font-size: 11.5px; color: var(--vc-muted); }
      .vc-puzzle-msg.is-err { color: var(--vc-danger); }
    `;
  }

  class VouchaWidgetElement extends HTMLElement {
    static get observedAttributes() {
      return ['sitekey', 'endpoint', 'theme', 'lang', 'name', 'demo-risk'];
    }

    constructor() {
      super();
      this._shadow = this.attachShadow({ mode: 'open' });
      this._state = 'idle';
      this._token = '';
      this._expiryTimer = null;
      this._abortController = null;
      this._activeChallenge = null;
      this._activePow = null;
      this._mountedAt = Date.now();
      this._hiddenInput = null;
      this._boundForm = null;
      this._sliderLogicalX = 0;

      this._telemetry = {
        pointerEvents: 0,
        angles: [],
        lastPt: null,
        touchUsed: false,
        keyboardUsed: false,
      };

      this._onPointerMove = this._handleGlobalPointerMove.bind(this);
      this._onTouchStart = () => {
        this._telemetry.touchUsed = true;
      };
      this._onKeyDown = () => {
        this._telemetry.keyboardUsed = true;
      };
      this._onFormReset = () => {
        this.reset();
      };
    }

    connectedCallback() {
      this._mountedAt = Date.now();
      this._ensureHiddenInput();
      this._bindParentForm();
      this._render();
      window.addEventListener('pointermove', this._onPointerMove, { passive: true });
      window.addEventListener('touchstart', this._onTouchStart, { passive: true });
      window.addEventListener('keydown', this._onKeyDown, { passive: true });
    }

    disconnectedCallback() {
      window.removeEventListener('pointermove', this._onPointerMove);
      window.removeEventListener('touchstart', this._onTouchStart);
      window.removeEventListener('keydown', this._onKeyDown);
      if (this._boundForm) {
        this._boundForm.removeEventListener('reset', this._onFormReset);
        this._boundForm = null;
      }
      this._clearTimers();
      if (this._abortController) {
        this._abortController.abort();
      }
    }

    attributeChangedCallback(name, oldVal, newVal) {
      if (oldVal === newVal) return;
      if (name === 'name' && this._hiddenInput) {
        this._hiddenInput.name = newVal || 'voucha-token';
      }
      if (name === 'lang') {
        this._syncTexts();
      }
    }

    get sitekey() {
      return this.getAttribute('sitekey') || 'vk_demo_public';
    }

    get endpoint() {
      const ep = this.getAttribute('endpoint') || '/api/v1';
      return ep.replace(/\/+$/, '');
    }

    get lang() {
      const l = (this.getAttribute('lang') || 'en').toLowerCase();
      return STRINGS[l] ? l : 'en';
    }

    get demoRisk() {
      return (this.getAttribute('demo-risk') || 'auto').toLowerCase();
    }

    get _t() {
      return STRINGS[this.lang];
    }

    getResponse() {
      return this._state === 'verified' ? this._token : '';
    }

    isVerified() {
      return this._state === 'verified' && Boolean(this._token);
    }

    execute() {
      if (this._state === 'verifying' || this._state === 'verified') return;
      this._startChallenge({ syntheticClick: false });
    }

    reset() {
      this._clearTimers();
      if (this._abortController) {
        this._abortController.abort();
        this._abortController = null;
      }
      this._activeChallenge = null;
      this._activePow = null;
      this._token = '';
      this._sliderLogicalX = 0;
      if (this._hiddenInput) this._hiddenInput.value = '';
      this._setState('idle');
      this._closePuzzle();
      this._emit('voucha:reset', {});
    }

    _ensureHiddenInput() {
      const fieldName = this.getAttribute('name') || 'voucha-token';
      let existing = this.querySelector('input[data-voucha-token="1"]');
      if (!existing) {
        existing = document.createElement('input');
        existing.type = 'hidden';
        existing.setAttribute('data-voucha-token', '1');
        existing.style.display = 'none';
        this.appendChild(existing);
      }
      existing.name = fieldName;
      existing.value = this._token;
      this._hiddenInput = existing;
    }

    _bindParentForm() {
      const form = this.closest('form');
      if (form && form !== this._boundForm) {
        if (this._boundForm) this._boundForm.removeEventListener('reset', this._onFormReset);
        this._boundForm = form;
        form.addEventListener('reset', this._onFormReset);
      }
    }

    _handleGlobalPointerMove(ev) {
      this._telemetry.pointerEvents += 1;
      if (this._telemetry.lastPt) {
        const dx = ev.clientX - this._telemetry.lastPt.x;
        const dy = ev.clientY - this._telemetry.lastPt.y;
        if (dx * dx + dy * dy > 9 && this._telemetry.angles.length < 40) {
          this._telemetry.angles.push(Math.atan2(dy, dx));
        }
      }
      this._telemetry.lastPt = { x: ev.clientX, y: ev.clientY };
    }

    _collectTelemetry(extra) {
      const angles = this._telemetry.angles;
      let entropy = 1;
      if (angles.length >= 4) {
        let sumDiff = 0;
        for (let i = 1; i < angles.length; i++) {
          let d = Math.abs(angles[i] - angles[i - 1]);
          if (d > Math.PI) d = 2 * Math.PI - d;
          sumDiff += d;
        }
        entropy = Number((sumDiff / (angles.length - 1)).toFixed(4));
      }

      let headlessHints = 0;
      if (!navigator.languages || navigator.languages.length === 0) headlessHints += 1;
      if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 0) headlessHints += 1;
      if (/HeadlessChrome|PhantomJS/i.test(navigator.userAgent || '')) headlessHints += 2;

      const hp = this._shadow.querySelector('.vc-hp');
      const payload = {
        webdriver: Boolean(navigator.webdriver),
        headlessHints: headlessHints,
        dwellMs: Date.now() - this._mountedAt,
        pointerEvents: this._telemetry.pointerEvents,
        pointerEntropy: entropy,
        touchUsed: this._telemetry.touchUsed,
        keyboardUsed: this._telemetry.keyboardUsed,
        syntheticClick: Boolean(extra && extra.syntheticClick),
        honeypotFilled: Boolean(hp && hp.value),
      };

      if (this.demoRisk && this.demoRisk !== 'auto') {
        payload.demoMode = this.demoRisk;
      }

      return payload;
    }

    _clearTimers() {
      if (this._expiryTimer) {
        clearTimeout(this._expiryTimer);
        this._expiryTimer = null;
      }
    }

    _emit(eventName, detail) {
      this.dispatchEvent(new CustomEvent(eventName, { bubbles: true, composed: true, detail: detail }));
    }

    _render() {
      this._shadow.innerHTML = `
        <style>${buildStyles()}</style>
        <div class="vc-wrap">
          <input class="vc-hp" type="text" autocomplete="off" tabindex="-1" aria-hidden="true" />
          <div class="vc-card" part="card">
            <button type="button" class="vc-trigger" aria-live="polite">
              <span class="vc-box" aria-hidden="true"></span>
              <span>
                <div class="vc-label"></div>
                <div class="vc-sub"></div>
              </span>
            </button>
            <div class="vc-brand">
              <div class="vc-brand-row">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 2L4 5.5V11.5C4 16.9 7.4 21.8 12 23C16.6 21.8 20 16.9 20 11.5V5.5L12 2Z" stroke="#6366f1" stroke-width="2" fill="rgba(99,102,241,0.14)"/>
                  <path d="M8.5 12.2L10.9 14.6L15.8 9.6" stroke="#10b981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                <span>Voucha</span>
              </div>
              <div class="vc-brand-sub"></div>
            </div>
          </div>
          <div class="vc-puzzle" part="puzzle">
            <div class="vc-puzzle-head">
              <span class="vc-puzzle-title"></span>
              <button type="button" class="vc-refresh">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 12a9 9 0 1 1-2.64-6.36"/>
                  <polyline points="21 3 21 9 15 9"/>
                </svg>
              </button>
            </div>
            <div class="vc-stage">
              <img class="vc-bg-img" alt="" draggable="false" />
              <img class="vc-piece-img" alt="" draggable="false" />
            </div>
            <div class="vc-slider-wrap">
              <div class="vc-slider-fill"></div>
              <span class="vc-slider-hint"></span>
              <button type="button" class="vc-knob" role="slider" aria-valuemin="0" aria-valuemax="238" aria-valuenow="0">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="9 6 15 12 9 18"/>
                </svg>
              </button>
            </div>
            <div class="vc-puzzle-msg"></div>
          </div>
        </div>
      `;

      this._els = {
        card: this._shadow.querySelector('.vc-card'),
        trigger: this._shadow.querySelector('.vc-trigger'),
        box: this._shadow.querySelector('.vc-box'),
        label: this._shadow.querySelector('.vc-label'),
        sub: this._shadow.querySelector('.vc-sub'),
        brandSub: this._shadow.querySelector('.vc-brand-sub'),
        puzzle: this._shadow.querySelector('.vc-puzzle'),
        puzzleTitle: this._shadow.querySelector('.vc-puzzle-title'),
        refreshBtn: this._shadow.querySelector('.vc-refresh'),
        stage: this._shadow.querySelector('.vc-stage'),
        bgImg: this._shadow.querySelector('.vc-bg-img'),
        pieceImg: this._shadow.querySelector('.vc-piece-img'),
        sliderWrap: this._shadow.querySelector('.vc-slider-wrap'),
        sliderFill: this._shadow.querySelector('.vc-slider-fill'),
        sliderHint: this._shadow.querySelector('.vc-slider-hint'),
        knob: this._shadow.querySelector('.vc-knob'),
        puzzleMsg: this._shadow.querySelector('.vc-puzzle-msg'),
      };

      this._els.trigger.addEventListener('click', (ev) => {
        if (this._state === 'verifying' || this._state === 'verified') return;
        const synthetic = ev.isTrusted === false || (ev.detail === 0 && !this._telemetry.keyboardUsed);
        this._startChallenge({ syntheticClick: synthetic });
      });

      this._els.refreshBtn.addEventListener('click', () => {
        this._startChallenge({ syntheticClick: false });
      });

      this._bindSliderInteractions();
      this._syncTexts();
      this._setState(this._state);
    }

    _syncTexts() {
      if (!this._els) return;
      const t = this._t;
      this._els.brandSub.textContent = t.brand;
      this._els.puzzleTitle.textContent = t.stepupTitle;
      this._els.sliderHint.textContent = t.stepupHint;
      this._els.refreshBtn.title = t.refreshLabel;
      this._els.refreshBtn.setAttribute('aria-label', t.refreshLabel);
      this._els.knob.setAttribute('aria-label', t.sliderAria);
      this._els.bgImg.alt = t.bgAlt;
      this._els.pieceImg.alt = t.pieceAlt;
      this._renderStateLabel();
    }

    _setState(nextState, subText) {
      this._state = nextState;
      if (!this._els) return;
      const card = this._els.card;
      card.classList.remove('is-verifying', 'is-verified', 'is-error');

      if (nextState === 'verifying' || nextState === 'stepup') {
        card.classList.add('is-verifying');
        this._els.box.innerHTML = '<span class="vc-spinner"></span>';
      } else if (nextState === 'verified') {
        card.classList.add('is-verified');
        this._els.box.innerHTML =
          '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
      } else if (nextState === 'error' || nextState === 'expired') {
        card.classList.add('is-error');
        this._els.box.innerHTML =
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><line x1="12" y1="7" x2="12" y2="13"/><circle cx="12" cy="17" r="1"/></svg>';
      } else {
        this._els.box.innerHTML = '';
      }

      this._renderStateLabel(subText);
    }

    _renderStateLabel(subText) {
      if (!this._els) return;
      const t = this._t;
      if (this._state === 'verifying') this._els.label.textContent = t.verifying;
      else if (this._state === 'stepup') this._els.label.textContent = t.stepupTitle;
      else if (this._state === 'verified') this._els.label.textContent = t.verified;
      else if (this._state === 'expired') this._els.label.textContent = t.expired;
      else if (this._state === 'error') this._els.label.textContent = subText || t.error;
      else this._els.label.textContent = t.prompt;

      this._els.sub.textContent = typeof subText === 'string' && this._state !== 'error' ? subText : '';
    }

    async _startChallenge(extra) {
      this._clearTimers();
      if (this._abortController) this._abortController.abort();
      this._abortController = new AbortController();
      const signal = this._abortController.signal;
      this._token = '';
      if (this._hiddenInput) this._hiddenInput.value = '';
      this._setState('verifying');
      this._setPuzzleMsg('', false);

      const startedAt = Date.now();
      const telemetry = this._collectTelemetry(extra);

      try {
        const initRes = await fetch(`${this.endpoint}/challenge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sitekey: this.sitekey, telemetry: telemetry }),
          signal: signal,
        });
        const challenge = await initRes.json();

        if (!initRes.ok || challenge.error) {
          const msg = challenge.error === 'BOT_DETECTED' ? this._t.blocked : this._t.error;
          this._setState('error', msg);
          this._closePuzzle();
          this._emit('voucha:error', { phase: 'init', error: challenge.error || 'INIT_FAILED' });
          return;
        }

        this._activeChallenge = challenge;

        const pow = await computePow(challenge.salt, challenge.difficulty, signal);
        this._activePow = pow;

        if (challenge.requirePuzzle && challenge.puzzle) {
          this._setState('stepup', `PoW ${pow.durationMs}ms · Risk ${challenge.riskScore}`);
          this._openPuzzle(challenge.puzzle);
          this._emit('voucha:stepup', {
            challengeId: challenge.challengeId,
            riskScore: challenge.riskScore,
            riskTier: challenge.riskTier,
            difficulty: challenge.difficulty,
            powMs: pow.durationMs,
            hashes: pow.hashes,
          });
          return;
        }

        await this._submitVerification(null, Date.now() - startedAt, signal);
      } catch (err) {
        if (err && (err.name === 'AbortError' || err.message === 'ABORTED')) return;
        this._setState('error', this._t.error);
        this._closePuzzle();
        this._emit('voucha:error', { phase: 'network', error: String(err.message || err) });
      }
    }

    async _submitVerification(puzzleSolution, solveMs, signal) {
      if (!this._activeChallenge || !this._activePow) return;
      const challenge = this._activeChallenge;
      const pow = this._activePow;

      try {
        const res = await fetch(`${this.endpoint}/challenge/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            challengeToken: challenge.challengeToken,
            powNonce: pow.nonce,
            puzzleSolution: puzzleSolution,
            solveMs: solveMs,
          }),
          signal: signal,
        });
        const data = await res.json();

        if (!res.ok || !data.verified || !data.token) {
          if (challenge.requirePuzzle) {
            this._setPuzzleMsg(this._t.mismatch, true);
            this._els.puzzle.classList.remove('vc-shake');
            void this._els.puzzle.offsetWidth;
            this._els.puzzle.classList.add('vc-shake');
            setTimeout(() => {
              if (this._state === 'stepup') this._startChallenge({ syntheticClick: false });
            }, 650);
          } else {
            this._setState('error', this._t.error);
          }
          this._emit('voucha:error', { phase: 'verify', error: data.error || 'VERIFY_FAILED' });
          return;
        }

        this._token = data.token;
        if (this._hiddenInput) this._hiddenInput.value = data.token;
        this._closePuzzle();
        const modeTag = data.mode === 'hybrid-stepup' ? this._t.hybridTag : `PoW ${pow.durationMs}ms`;
        this._setState('verified', modeTag);

        const ttlMs = Math.max(5000, (data.expiresAt || Date.now() + 120000) - Date.now());
        this._expiryTimer = setTimeout(() => {
          this._token = '';
          if (this._hiddenInput) this._hiddenInput.value = '';
          this._setState('expired');
          this._emit('voucha:expired', {});
        }, ttlMs);

        this._emit('voucha:verified', {
          token: data.token,
          expiresAt: data.expiresAt,
          mode: data.mode,
          riskScore: data.riskScore,
          powMs: pow.durationMs,
          hashes: pow.hashes,
          difficulty: challenge.difficulty,
        });
      } catch (err) {
        if (err && (err.name === 'AbortError' || err.message === 'ABORTED')) return;
        this._setState('error', this._t.error);
        this._emit('voucha:error', { phase: 'verify', error: String(err.message || err) });
      }
    }

    _openPuzzle(puzzle) {
      this._els.bgImg.src = puzzle.backgroundDataUrl;
      this._els.pieceImg.src = puzzle.pieceDataUrl;
      const pieceWidthPct = (puzzle.pieceWidth / puzzle.canvasWidth) * 100;
      this._els.pieceImg.style.width = `${pieceWidthPct}%`;
      this._sliderLogicalX = 0;
      this._updateSliderVisual(0);
      this._els.puzzle.classList.add('is-open');
    }

    _closePuzzle() {
      if (!this._els) return;
      this._els.puzzle.classList.remove('is-open');
    }

    _setPuzzleMsg(text, isErr) {
      if (!this._els) return;
      this._els.puzzleMsg.textContent = text || '';
      this._els.puzzleMsg.classList.toggle('is-err', Boolean(isErr));
    }

    _maxLogicalX() {
      const p = this._activeChallenge && this._activeChallenge.puzzle;
      return p ? Math.max(1, p.canvasWidth - p.pieceWidth) : 238;
    }

    _updateSliderVisual(logicalX) {
      const maxLogical = this._maxLogicalX();
      const clamped = Math.max(0, Math.min(maxLogical, logicalX));
      this._sliderLogicalX = clamped;

      const ratio = clamped / maxLogical;
      const trackWidth = Math.max(1, this._els.sliderWrap.clientWidth - this._els.knob.offsetWidth - 4);
      const knobPx = ratio * trackWidth;
      this._els.knob.style.transform = `translateX(${knobPx}px)`;
      this._els.knob.setAttribute('aria-valuemax', String(maxLogical));
      this._els.knob.setAttribute('aria-valuenow', String(Math.round(clamped)));
      this._els.sliderFill.style.width = `${knobPx + 24}px`;
      this._els.sliderHint.style.opacity = ratio > 0.06 ? '0' : '1';

      const stageWidth = this._els.stage.clientWidth || 276;
      const p = this._activeChallenge && this._activeChallenge.puzzle;
      const scale = p ? stageWidth / p.canvasWidth : stageWidth / 300;
      this._els.pieceImg.style.transform = `translateX(${clamped * scale}px)`;
    }

    _bindSliderInteractions() {
      let dragging = false;
      let startClientX = 0;
      let startLogicalX = 0;
      let dragStartTs = 0;
      let ySamples = [];
      let pointsCount = 0;
      let keyStartTs = 0;
      let keyMoves = 0;

      const knob = this._els.knob;

      const onDown = (ev) => {
        if (this._state !== 'stepup') return;
        dragging = true;
        startClientX = ev.clientX;
        startLogicalX = this._sliderLogicalX;
        dragStartTs = Date.now();
        ySamples = [ev.clientY];
        pointsCount = 1;
        if (knob.setPointerCapture && ev.pointerId !== undefined) {
          try {
            knob.setPointerCapture(ev.pointerId);
          } catch (_e) {
            // Ignore pointer capture errors
          }
        }
      };

      const onMove = (ev) => {
        if (!dragging) return;
        const dx = ev.clientX - startClientX;
        const trackWidth = Math.max(1, this._els.sliderWrap.clientWidth - knob.offsetWidth - 4);
        const maxLogical = this._maxLogicalX();
        const nextLogical = startLogicalX + (dx / trackWidth) * maxLogical;
        this._updateSliderVisual(nextLogical);
        pointsCount += 1;
        if (ySamples.length < 120) ySamples.push(ev.clientY);
      };

      const onUp = () => {
        if (!dragging) return;
        dragging = false;
        const durationMs = Date.now() - dragStartTs;
        let yVariance = 0;
        if (ySamples.length > 1) {
          const mean = ySamples.reduce((a, b) => a + b, 0) / ySamples.length;
          yVariance = ySamples.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / ySamples.length;
        }
        this._setPuzzleMsg(this._t.checking, false);
        this._submitVerification(
          {
            sliderX: Math.round(this._sliderLogicalX),
            durationMs: durationMs,
            pointsCount: pointsCount,
            yVariance: Number(yVariance.toFixed(3)),
          },
          durationMs + (this._activePow ? this._activePow.durationMs : 0),
          this._abortController ? this._abortController.signal : undefined
        );
      };

      knob.addEventListener('pointerdown', onDown);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);

      // Keyboard controls
      knob.addEventListener('keydown', (ev) => {
        if (this._state !== 'stepup') return;
        const step = ev.shiftKey ? 8 : 2;
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (!keyStartTs) keyStartTs = Date.now();
          keyMoves += 1;
          this._updateSliderVisual(this._sliderLogicalX + step);
        } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
          ev.preventDefault();
          if (!keyStartTs) keyStartTs = Date.now();
          keyMoves += 1;
          this._updateSliderVisual(this._sliderLogicalX - step);
        } else if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          const durationMs = Math.max(250, keyStartTs ? Date.now() - keyStartTs : 400);
          const count = Math.max(4, keyMoves);
          keyStartTs = 0;
          keyMoves = 0;
          this._setPuzzleMsg(this._t.checking, false);
          this._submitVerification(
            {
              sliderX: Math.round(this._sliderLogicalX),
              durationMs: durationMs,
              pointsCount: count,
              yVariance: 0,
            },
            durationMs + (this._activePow ? this._activePow.durationMs : 0),
            this._abortController ? this._abortController.signal : undefined
          );
        }
      });
    }
  }

  if (!customElements.get('voucha-widget')) {
    customElements.define('voucha-widget', VouchaWidgetElement);
  }

  global.VouchaWidget = VouchaWidgetElement;
})(typeof window !== 'undefined' ? window : globalThis);
