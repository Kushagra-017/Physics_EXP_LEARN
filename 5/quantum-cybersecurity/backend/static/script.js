'use strict';
const $ = (selector) => document.querySelector(selector);
const result = $('#result');
let lastRSA = null;

// ==========================================
// 1. DOM REFERENCES & GLOBALS
// ==========================================
const blochCanvas = $('#bloch-canvas');
const ctx = blochCanvas ? blochCanvas.getContext('2d') : null;
const blochStateText = $('#bloch-state-text');

const spectrumCanvas = $('#spectrum-canvas');
const specCtx = spectrumCanvas ? spectrumCanvas.getContext('2d') : null;
const spectrumStats = $('#spectrum-stats');
let lastPeriod = null;
let lastNumber = 15;

const themeToggle = $('#theme-toggle');
const themeIcon = $('.theme-icon');
const themeText = $('.theme-text');

// State vector in spherical angles: theta [0, PI], phi [0, 2PI]
// |ψ⟩ = cos(theta/2)|0⟩ + e^(i*phi)*sin(theta/2)|1⟩
let stateTheta = 0.0; // Starts at |0⟩
let statePhi = 0.0;
let rotX = 0.35;
let rotY = -0.55;
let isDragging = false;
let lastMouseX = 0, lastMouseY = 0;
let animId = null;

// ==========================================
// 2. API HELPER & HISTORY
// ==========================================
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  let data;
  try { data = await response.json(); } catch { throw new Error('The server returned an unexpected response.'); }
  if (!response.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

const post = (path, data) => api(path, { method: 'POST', body: JSON.stringify(data) });

function setResult(message, kind = '') {
  if (!result) return;
  result.className = `result ${kind}`;
  result.replaceChildren();
  const icon = document.createElement('span'); icon.className = 'result-icon'; icon.textContent = kind === 'error' ? '!' : '✧';
  const text = document.createElement('span'); text.textContent = message; result.append(icon, text);
}

async function loadHistory() {
  const list = $('#history-list');
  if (!list) return;
  try {
    const { simulations } = await api('/api/history');
    list.replaceChildren();
    if (!simulations.length) {
      const empty = document.createElement('div'); empty.className = 'empty-history';
      const icon = document.createElement('span'); icon.textContent = '◷';
      const text = document.createElement('div'); const title = document.createElement('strong'); title.textContent = 'No simulations yet';
      const hint = document.createElement('p'); hint.textContent = 'Run your first simulation to see it here.'; text.append(title, hint); empty.append(icon, text); list.append(empty); return;
    }
    simulations.forEach(entry => {
      const row = document.createElement('div'); row.className = 'history-row';
      const icon = document.createElement('span'); icon.className = 'history-factor'; icon.textContent = '✧';
      const title = document.createElement('strong'); title.textContent = `N = ${entry.input_number}`;
      const factor = document.createElement('span'); factor.className = 'history-factor'; factor.textContent = entry.factors.length ? entry.factors.join(' × ') : 'Prime';
      const algorithm = document.createElement('span'); algorithm.textContent = entry.algorithm;
      const time = document.createElement('time'); time.textContent = `${entry.timestamp} UTC`;
      row.append(icon, title, factor, algorithm, time); list.append(row);
    });
  } catch (error) { list.textContent = `Could not load history: ${error.message}`; }
}
const refreshBtn = $('#refresh');
if (refreshBtn) refreshBtn.addEventListener('click', loadHistory);

// ==========================================
// 3. 3D BLOCH SPHERE PROJECTION & RENDERING
// ==========================================
function project(x, y, z, cx, cy, r) {
  const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
  const x1 = x * cosY - z * sinY;
  const z1 = x * sinY + z * cosY;

  const cosX = Math.cos(rotX), sinX = Math.sin(rotX);
  const y2 = y * cosX - z1 * sinX;
  const z2 = y * sinX + z1 * cosX;

  return { px: cx + x1 * r, py: cy - y2 * r, z: z2 };
}

function drawBlochSphere() {
  if (!blochCanvas || !ctx) return;
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const width = blochCanvas.width;
  const height = blochCanvas.height;
  const cx = width / 2;
  const cy = height / 2;
  const r = 78;

  ctx.clearRect(0, 0, width, height);

  const sphereLine = isDark ? 'rgba(88, 230, 211, 0.2)' : 'rgba(10, 10, 10, 0.15)';
  const equatorLine = isDark ? 'rgba(88, 230, 211, 0.35)' : 'rgba(10, 10, 10, 0.3)';
  const axisLine = isDark ? 'rgba(133, 143, 165, 0.4)' : 'rgba(82, 82, 91, 0.4)';
  const vectorColor = isDark ? '#58e6d3' : '#0a0a0a';
  const vectorGlow = isDark ? 'rgba(88, 230, 211, 0.6)' : 'rgba(10, 10, 10, 0.2)';
  const textColor = isDark ? '#eff3fb' : '#0a0a0a';

  // 1. Draw outer circle
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = sphereLine;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // 2. Draw equator (Z=0 plane)
  ctx.beginPath();
  for (let a = 0; a <= Math.PI * 2; a += 0.08) {
    const pt = project(Math.cos(a), 0, Math.sin(a), cx, cy, r);
    if (a === 0) ctx.moveTo(pt.px, pt.py);
    else ctx.lineTo(pt.px, pt.py);
  }
  ctx.strokeStyle = equatorLine;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.stroke();
  ctx.setLineDash([]);

  // 3. Draw coordinate axes (X, Y, Z)
  function drawAxis(x, y, z, label) {
    const p1 = project(-x, -y, -z, cx, cy, r * 1.15);
    const p2 = project(x, y, z, cx, cy, r * 1.15);
    ctx.beginPath();
    ctx.moveTo(p1.px, p1.py);
    ctx.lineTo(p2.px, p2.py);
    ctx.strokeStyle = axisLine;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.font = '10px monospace';
    ctx.fillText(label, p2.px + 4, p2.py - 2);
  }

  drawAxis(0, 1, 0, '|0⟩ (+Z)');
  drawAxis(1, 0, 0, '+X');
  drawAxis(0, 0, 1, '+Y');

  // Label |1⟩ at bottom
  const pBottom = project(0, -1, 0, cx, cy, r * 1.15);
  ctx.fillStyle = textColor;
  ctx.font = '10px monospace';
  ctx.fillText('|1⟩ (-Z)', pBottom.px + 4, pBottom.py + 10);

  // 4. State Vector calculation
  const vx = Math.sin(stateTheta) * Math.cos(statePhi);
  const vy = Math.cos(stateTheta);
  const vz = Math.sin(stateTheta) * Math.sin(statePhi);
  const vProj = project(vx, vy, vz, cx, cy, r);

  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(vProj.px, vProj.py);
  ctx.strokeStyle = vectorColor;
  ctx.lineWidth = 2.5;
  ctx.shadowColor = vectorGlow;
  ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.arc(vProj.px, vProj.py, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = vectorColor;
  ctx.fill();

  if (blochStateText) {
    const c0 = Math.cos(stateTheta / 2).toFixed(2);
    const c1 = Math.sin(stateTheta / 2).toFixed(2);
    blochStateText.textContent = `|ψ⟩ = ${c0}|0⟩ + ${c1}|1⟩`;
  }
}

function animateToState(targetT, targetP) {
  cancelAnimationFrame(animId);
  function step() {
    const dt = (targetT - stateTheta) * 0.15;
    const dp = (targetP - statePhi) * 0.15;
    stateTheta += dt;
    statePhi += dp;
    drawBlochSphere();
    if (Math.abs(targetT - stateTheta) > 0.005 || Math.abs(targetP - statePhi) > 0.005) {
      animId = requestAnimationFrame(step);
    } else {
      stateTheta = targetT;
      statePhi = targetP;
      drawBlochSphere();
    }
  }
  step();
}

if (blochCanvas) {
  blochCanvas.addEventListener('mousedown', (e) => {
    isDragging = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  });
  window.addEventListener('mouseup', () => { isDragging = false; });
  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    rotY += dx * 0.01;
    rotX += dy * 0.01;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    drawBlochSphere();
  });
}

const gateH = $('#gate-h');
if (gateH) gateH.addEventListener('click', () => animateToState(Math.PI / 2, 0));
const gateX = $('#gate-x');
if (gateX) gateX.addEventListener('click', () => animateToState(stateTheta < Math.PI / 2 ? Math.PI : 0, statePhi));
const gateZ = $('#gate-z');
if (gateZ) gateZ.addEventListener('click', () => animateToState(stateTheta, statePhi + Math.PI));
const gateReset = $('#gate-reset');
if (gateReset) gateReset.addEventListener('click', () => animateToState(0, 0));

// ==========================================
// 4. PERIOD FINDING SPECTRUM (QFT OSCILLOSCOPE)
// ==========================================
function drawSpectrum(period, N = 15) {
  if (!spectrumCanvas || !specCtx) return;
  lastPeriod = period;
  lastNumber = N;
  const width = spectrumCanvas.width;
  const height = spectrumCanvas.height;
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

  specCtx.clearRect(0, 0, width, height);

  const bgLine = isDark ? 'rgba(88, 230, 211, 0.15)' : 'rgba(10, 10, 10, 0.1)';
  const waveColor = isDark ? '#58e6d3' : '#0a0a0a';
  const peakColor = isDark ? '#68efd8' : '#18181b';
  const textColor = isDark ? '#eff3fb' : '#0a0a0a';

  specCtx.beginPath();
  specCtx.moveTo(0, height - 15);
  specCtx.lineTo(width, height - 15);
  specCtx.strokeStyle = bgLine;
  specCtx.lineWidth = 1;
  specCtx.stroke();

  if (!period || period < 1) {
    specCtx.fillStyle = isDark ? '#858fa5' : '#71717a';
    specCtx.font = '11px monospace';
    specCtx.fillText('Run Shor simulation to compute quantum interference waveform', 30, height / 2);
    if (spectrumStats) spectrumStats.textContent = 'Period r: awaiting simulation';
    return;
  }

  if (spectrumStats) spectrumStats.textContent = `Period r = ${period} (Detected ${period} frequency spikes)`;

  const numSpikes = period;
  const spacing = (width - 40) / numSpikes;

  for (let i = 0; i < numSpikes; i++) {
    const x = 20 + i * spacing + spacing / 2;
    const spikeHeight = height * 0.72;

    specCtx.beginPath();
    specCtx.moveTo(x - 14, height - 15);
    specCtx.quadraticCurveTo(x, height - 15 - spikeHeight, x + 14, height - 15);
    specCtx.strokeStyle = waveColor;
    specCtx.lineWidth = 2;
    specCtx.stroke();

    specCtx.beginPath();
    specCtx.arc(x, height - 15 - spikeHeight, 3.5, 0, Math.PI * 2);
    specCtx.fillStyle = peakColor;
    specCtx.fill();

    specCtx.fillStyle = textColor;
    specCtx.font = '9px monospace';
    specCtx.fillText(`${i}/${period}`, x - 8, height - 2);
  }
}

// ==========================================
// 5. THEME SWITCHER (LIGHT & CYBER DARK)
// ==========================================
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('quantum_theme', theme);
  if (themeIcon && themeText) {
    if (theme === 'dark') {
      themeIcon.textContent = '☼';
      themeText.textContent = 'Light Mode';
    } else {
      themeIcon.textContent = '◐';
      themeText.textContent = 'Dark Mode';
    }
  }
  drawBlochSphere();
  drawSpectrum(lastPeriod, lastNumber);
}

const savedTheme = localStorage.getItem('quantum_theme') || 'light';
applyTheme(savedTheme);

if (themeToggle) {
  themeToggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(current === 'light' ? 'dark' : 'light');
  });
}

// ==========================================
// 6. STEPPABLE INTERACTIVE CIRCUIT
// ==========================================
const circuitSteps = [
  { name: 'Superposition (Hadamard)', desc: 'Hadamard gates put the first register qubits into uniform superposition so all possible exponent values x are evaluated simultaneously.' },
  { name: 'Modular Exponentiation Oracle', desc: 'The quantum oracle evaluates f(x) = aˣ mod N entangled with the work register, creating an entangled periodic superposition.' },
  { name: 'Quantum Fourier Transform (QFT)', desc: 'QFT uses quantum wave interference to cancel unaligned terms and strongly amplify frequency peaks s/r.' },
  { name: 'Measurement & Post-processing', desc: 'Measurement collapses the state onto a peak s/r. Continued fractions algorithm classically extracts period r to deduce factors gcd(a^(r/2) ± 1, N).' }
];

const explanationEl = $('#circuit-gate-explanation');
const stepPills = document.querySelectorAll('.step-pill');
const interactiveGates = document.querySelectorAll('.gate-interactive');

function highlightStep(stepIdx) {
  stepPills.forEach((p, idx) => p.classList.toggle('active', idx === stepIdx));
  interactiveGates.forEach((g, idx) => g.classList.toggle('highlight', idx === stepIdx));
  const step = circuitSteps[stepIdx];
  if (explanationEl && step) {
    explanationEl.innerHTML = `<span><i></i> <b>Step ${stepIdx + 1} (${step.name}):</b> ${step.desc}</span><span>ACTIVE</span>`;
  }
}

interactiveGates.forEach(g => {
  g.addEventListener('click', () => {
    const idx = parseInt(g.getAttribute('data-step'), 10);
    highlightStep(idx);
  });
});

stepPills.forEach(p => {
  p.addEventListener('click', () => {
    const idx = parseInt(p.getAttribute('data-step'), 10);
    highlightStep(idx);
  });
});

// ==========================================
// 7. RSA RACE & LOCK BREAKER
// ==========================================
const lockIcon = $('#lock-icon');
const quantumProgress = $('#quantum-progress-fill');
const classicalTime = $('#classical-time');
const quantumTime = $('#quantum-time');

function updateLockBreaker(number, period) {
  if (!lockIcon) return;
  if (number) {
    lockIcon.textContent = '🔓 CRACKED BY SHOR';
    lockIcon.classList.add('cracked');
    if (quantumProgress) quantumProgress.classList.add('w-full');
    if (quantumTime) quantumTime.textContent = period ? `< 1 Second (r=${period})` : 'Instant shortcut';
    if (classicalTime) classicalTime.textContent = `N=${number} factored`;
  }
}

const encryptBtn = $('#encrypt');
if (encryptBtn) {
  encryptBtn.addEventListener('click', async () => {
    const output = $('#rsa-result');
    if (output) output.textContent = 'Generating RSA-2048 toy keys…';
    const decryptBtn = $('#decrypt');
    if (decryptBtn) decryptBtn.classList.add('hidden');
    try {
      lastRSA = await post('/api/encrypt/rsa', { message: $('#message').value });
      if (output) {
        output.textContent = `p = ${lastRSA.p}, q = ${lastRSA.q} → n = ${lastRSA.public_key.n}; φ(n) = ${lastRSA.phi}. Public key (e, n) = (${lastRSA.public_key.e}, ${lastRSA.public_key.n}); private d = ${lastRSA.private_key.d}. Ciphertext: [${lastRSA.ciphertext.join(', ')}].`;
      }
      if (decryptBtn) decryptBtn.classList.remove('hidden');

      if (lockIcon) {
        lockIcon.textContent = '🔒 LOCKED (2048-bit)';
        lockIcon.classList.remove('cracked');
      }

      if (lastRSA.public_key.n <= 999 && output) {
        const attack = document.createElement('button'); attack.className = 'text-button'; attack.textContent = 'Simulate quantum factoring of this public key N →';
        attack.addEventListener('click', () => {
          $('#number').value = lastRSA.public_key.n;
          location.hash = 'simulator';
          runSimulation(lastRSA.public_key.n);
        });
        output.append(document.createElement('br'), attack);
      }
    } catch (error) { lastRSA = null; if (output) output.textContent = error.message; }
  });
}

const decryptBtn = $('#decrypt');
if (decryptBtn) {
  decryptBtn.addEventListener('click', async () => {
    if (!lastRSA) return;
    const output = $('#rsa-result');
    try {
      const data = await post('/api/decrypt/rsa', { ciphertext: lastRSA.ciphertext, private_key: lastRSA.private_key });
      if (output) output.append(document.createTextNode(` Decrypted: "${data.message}"`));
    } catch (error) { if (output) output.append(document.createTextNode(` ${error.message}`)); }
  });
}

// ==========================================
// 8. SHOR'S SIMULATOR RUNNER
// ==========================================
async function runSimulation(number) {
  const button = $('#run');
  if (button) { button.disabled = true; button.textContent = 'Running QFT…'; }
  const stepLog = $('#step-log');
  if (stepLog) stepLog.replaceChildren();
  highlightStep(0);

  try {
    const data = await post('/api/simulate/shor', { number });
    setResult(data.factors.length ? `${data.input_number} = ${data.factors.join(' × ')}  ·  ${data.period ? `Period r = ${data.period}, base a = ${data.base}` : 'Classical shortcut'}` : `${data.input_number} is prime. No non-trivial factors found.`, 'success');

    if (stepLog && data.steps) {
      data.steps.forEach((step, index) => {
        const item = document.createElement('div'); item.className = 'log-step';
        const title = document.createElement('strong'); title.textContent = `${String(index + 1).padStart(2, '0')} / ${step.stage}`;
        const description = document.createElement('span'); description.textContent = step.description;
        item.append(title, description); stepLog.append(item);
      });
    }

    if (data.period) {
      highlightStep(2);
      drawSpectrum(data.period, data.input_number);
    } else {
      drawSpectrum(null);
    }

    updateLockBreaker(data.input_number, data.period);
    await loadHistory();
  } catch (error) { setResult(error.message, 'error'); }
  finally { if (button) { button.disabled = false; button.innerHTML = 'Run simulation <span>→</span>'; } }
}

const runBtn = $('#run');
if (runBtn) {
  runBtn.addEventListener('click', () => {
    const value = $('#number').value;
    if (!value || !Number.isInteger(Number(value)) || Number(value) < 2 || Number(value) > 999) return setResult('Enter a whole number from 2 to 999.', 'error');
    runSimulation(Number(value));
  });
}

// Post-Quantum Kyber / Lattice Demo
const exchangeBtn = $('#exchange');
if (exchangeBtn) {
  exchangeBtn.addEventListener('click', () => {
    const random = max => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % max; };
    const mod = x => ((x % 97) + 97) % 97;
    const a = 17, s = random(3) + 1, t = random(3) + 1, e = random(3) - 1, e1 = random(3) - 1, e2 = random(3) - 1, bit = random(2);
    const b = mod(a * s + e), u = mod(a * t + e1), v = mod(b * t + e2 + 48 * bit);
    const recovered = mod(v - s * u), decoded = recovered >= 24 && recovered < 73 ? 1 : 0;
    const exResult = $('#exchange-result');
    if (exResult) {
      exResult.textContent = `Toy noisy-arithmetic analogy (ML-KEM / Lattice): Alice publishes (a, b) = (${a}, ${b}); Bob sends (u, v) = (${u}, ${v}), encoding bit ${bit}. Alice recovers ${decoded} safely. Standardized in NIST FIPS 203.`;
    }
  });
}

// Initial System Status and History
api('/api/health').then(data => {
  const statusEl = $('#server-status');
  if (statusEl) statusEl.textContent = data.storage === 'ephemeral' ? 'Online · ephemeral history' : 'All systems operational';
}).catch(() => {
  const statusEl = $('#server-status');
  if (statusEl) statusEl.textContent = 'Backend unavailable';
});

loadHistory();
drawBlochSphere();
drawSpectrum(null);

const links = document.querySelectorAll('.nav-link');
links.forEach(link => link.addEventListener('click', () => {
  links.forEach(item => item.classList.remove('active'));
  link.classList.add('active');
}));
