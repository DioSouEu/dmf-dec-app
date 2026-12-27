// ═══════════════════════════════════════════════════════════════════════════
// DMF/DEC-v24 · UI — Estado, Premissas, Painéis e Ações
// ═══════════════════════════════════════════════════════════════════════════

// ───────────────────────────────────────────────────────────────────────────
// CONSTANTES
// ───────────────────────────────────────────────────────────────────────────
const MAX_SPANS        = 6;
const TF_TO_KN         = 9.80665;
const SVG_W            = 1180;
const SVG_PAD_LEFT     = 82;
const SVG_PAD_RIGHT    = 60;
const LOAD_RENDER_SCALE = 0.48;
const loadProfile      = 'engineering'; // 'soft' | 'medium' | 'engineering'
const LOAD_AGE_OPTIONS = [[0.5, '15 dias'], [1, '1 mês'], [2, '2 meses'], [3, '3 meses'], [6, '6 meses'], [12, '1 ano']];
const AGGREGATE_OPTIONS = [[1.2, 'Basalto ou diabásio'], [1.0, 'Granito ou gnaisse'], [0.9, 'Calcário'], [0.7, 'Arenito']];

// ───────────────────────────────────────────────────────────────────────────
// ESTADO DA APLICAÇÃO
// ───────────────────────────────────────────────────────────────────────────
let nSpans      = 3;
let unit        = 'tf';              // 'tf' | 'kN'
let diagramMode = 'moment';          // 'moment' | 'shear' | 'deflection'
let theme       = localStorage.getItem('dmf-theme')       || 'dark';
let showLoads   = localStorage.getItem('dmf-show-loads')  !== '0';

let spanLengths  = [5, 5, 5, 5, 5, 5];
let distLoads     = [1, 1, 1, 1, 1, 1]; // permanente (g) do 1º trecho de cada vão
let liveDistLoads = [0, 0, 0, 0, 0, 0]; // variável (q) do 1º trecho de cada vão
let supportTypes = ['pinned', 'pinned']; // tipos das extremidades
let pointLoads   = [];                   // array de { vao, P, Q, a, segG, segQ }: P permanente, Q variável
                                         // segG/segQ: distribuída do trecho à direita da carga
let sectionWidths  = [0.20, 0.20, 0.20, 0.20, 0.20, 0.20]; // m
let sectionHeights = [0.50, 0.50, 0.50, 0.50, 0.50, 0.50]; // m
let fck = 30; // MPa
let deflectionMethod = 'branson';       // 'gross' | 'branson' | 'bischoff'
let deflectionStage = 'final';          // 'immediate' | 'final'
let compareDeflectionMethods = false;
let concreteCoverCm = 3.0;
let stirrupDiaMm = 6.3;
let longBarDiaMm = 12.5;
let steelEsGPa = 210;
let steelFykMPa = 500;
let aggregateFactor = 1.0;               // αE da NBR 6118, conforme o agregado
let quasiPermanentFactor = 0.3;          // ψ2 da combinação quase permanente
let loadAgeMonths = 1;                  // idade do concreto ao receber a carga
let includeSelfWeight = false;

// ───────────────────────────────────────────────────────────────────────────
// CONVERSÃO DE UNIDADES
// ───────────────────────────────────────────────────────────────────────────
function toKN(val)    { return unit === 'tf' ? val * TF_TO_KN : val; }
function fromKN(val)  { return unit === 'tf' ? val / TF_TO_KN : val; }
function forceUnit()  { return unit === 'tf' ? 'tf'    : 'kN'; }
function momentUnit() { return unit === 'tf' ? 'tf·m'  : 'kN·m'; }
function distUnit()   { return unit === 'tf' ? 'tf/m'  : 'kN/m'; }
function deflectionUnit() { return 'cm'; }

// Apoios em números (1, 2…), vãos em letras (a, b…) e trechos com ambos (a1, a2…)
function supportName(idx)      { return `${idx + 1}`; }
function spanName(idx)         { return String.fromCharCode(97 + idx); }
function segmentName(idx, k)   { return `${spanName(idx)}${k + 1}`; }

function buildSpanTitle(idx, detail = '') {
  return `<span>VÃO <span class="keep-case">${spanName(idx)}</span>${detail}</span>`;
}

function formatSectionDims(b, h) {
  return `${Math.round(b * 100)}×${Math.round(h * 100)}`;
}

function formatEciGPa() {
  return (computeConcreteEci() / 1e6).toFixed(2);
}

function formatEcsGPa() {
  return (computeConcreteEcs() / 1e6).toFixed(2);
}

function formatDeflectionCm(valM) {
  return (valM * 100).toFixed(3);
}

function formatAreaCm2(valM2) {
  return (valM2 * 10000).toFixed(2);
}

function formatPercent(val) {
  return (val * 100).toFixed(3);
}

function formatInertia(val) {
  return val.toFixed(5);
}

function formatMomentValue(valKNm) {
  return `${fromKN(valKNm).toFixed(2)} ${momentUnit()}`;
}

function deflectionMethodLabel(method = deflectionMethod) {
  if (method === 'bischoff') return 'Bischoff';
  return 'Branson';
}

function deflectionStageLabel(stage = deflectionStage) {
  return stage === 'final' ? 'Final estimada' : 'Imediata';
}

function syncLegendBox() {
  const box = document.getElementById('legend-box');
  if (!box) return;

  if (diagramMode === 'moment') {
    box.children[0].innerHTML = '<span class="dot" style="background:var(--cyan)"></span>M+ tração ↓';
    box.children[1].innerHTML = '<span class="dot" style="background:var(--red)"></span>M− tração ↑';
    box.children[2].textContent = unit === 'kN' ? 'kN · kN·m' : 'tf · tf·m';
    return;
  }

  if (diagramMode === 'shear') {
    box.children[0].innerHTML = '<span class="dot" style="background:var(--purple)"></span>V+ ↑';
    box.children[1].innerHTML = '<span class="dot" style="background:var(--orange)"></span>V− ↓';
    box.children[2].textContent = forceUnit();
    return;
  }

  if (compareDeflectionMethods) {
    box.children[0].innerHTML = '<span class="dot" style="background:var(--green)"></span>Bruto';
    box.children[1].innerHTML = '<span class="dot" style="background:var(--accent)"></span>Branson';
    box.children[2].innerHTML = '<span class="dot" style="background:var(--blue)"></span>Bischoff';
  } else {
    const legendLabel = deflectionStage === 'immediate' ? 'Imediata' : deflectionMethodLabel();
    const legendColor = deflectionStage === 'immediate'
      ? 'var(--green)'
      : deflectionMethod === 'branson' ? 'var(--accent)' : 'var(--blue)';
    box.children[0].innerHTML = `<span class="dot" style="background:${legendColor}"></span>${legendLabel}`;
    box.children[1].innerHTML = `<span class="dot" style="background:var(--text-dim)"></span>${deflectionStageLabel()}`;
    box.children[2].textContent = deflectionUnit();
  }
}

function buildSectionReadout(idx) {
  const b = sectionWidths[idx];
  const h = sectionHeights[idx];
  const inertia = computeGrossInertia(idx);
  const ei = computeEI(idx);
  return `Seção ${formatSectionDims(b, h)} cm<br>
        I = ${inertia.toFixed(5)} m⁴<br>
        Ecs·I = ${ei.toExponential(3)} kN·m²`;
}

function buildActiveDeflectionDiagram() {
  const activeMethod = deflectionStage === 'immediate' ? 'gross' : deflectionMethod;
  return buildDeflectionDiagram(activeMethod, deflectionStage);
}

function buildCantileverReadout(idx) {
  const vaoIdx = idx === 0 ? 0 : nSpans - 1;
  const { distLoadsCase, pointLoadsCase } = buildCaseData();
  const Mc     = computeCantileverMForCase(vaoIdx, idx === 0, distLoadsCase, pointLoadsCase);
  return `Extremidade livre (balanço)<br>M = ${fromKN(Mc).toFixed(2)} ${momentUnit()}`;
}

function syncCantileverReadouts() {
  for (const idx of [0, 1]) {
    const readout = document.getElementById(`cantilever-readout-${idx}`);
    if (readout) readout.innerHTML = buildCantileverReadout(idx);
  }
}

function buildDeflectionReadout(idx, diagram) {
  const peak = diagram.perSpan[idx] || { value: 0 };
  const methodText = deflectionStage === 'immediate' ? 'Imediata' : `${deflectionMethodLabel()} · Final`;
  const deflectionText = `Método: ${methodText}<br>
        máx δ = ${formatDeflectionCm(peak.value)} ${deflectionUnit()}`;
  if (deflectionStage === 'immediate') return deflectionText;

  const { bottom, topLeft, topRight, insufficient } = diagram.reinforcement[idx];
  const topAs = Math.max(topLeft.As, topRight.As);
  return `${deflectionText}<br>
        As inferior ≈ ${formatAreaCm2(bottom.As)} cm²<br>
        As superior ≈ ${formatAreaCm2(topAs)} cm²
        ${insufficient ? '<br><span class="warn-text">Seção insuficiente: armadura acima de 4%</span>' : ''}`;
}

// ───────────────────────────────────────────────────────────────────────────
// TEMA
// ───────────────────────────────────────────────────────────────────────────
function applyTheme() {
  document.body.setAttribute('data-theme', theme);
  syncThemeButtons();
  syncLoadToggleButton();
  syncLegendBox();
}

function syncThemeButtons() {
  const btnLight = document.getElementById('btn-theme-light');
  const btnDark  = document.getElementById('btn-theme-dark');
  if (!btnLight || !btnDark) return;
  btnLight.className = 'hbtn' + (theme === 'light' ? ' active-accent' : '');
  btnDark.className  = 'hbtn' + (theme === 'dark'  ? ' active-blue'   : '');
}

function syncLoadToggleButton() {
  const btn = document.getElementById('btn-toggle-loads');
  if (!btn) return;
  btn.textContent = showLoads ? 'Ocultar' : 'Mostrar';
  btn.className   = 'hbtn' + (showLoads ? ' active-purple' : ' active-blue');
  btn.title       = showLoads
    ? 'Ocultar apenas a representação gráfica das cargas'
    : 'Mostrar novamente a representação gráfica das cargas';
}

function setTheme(nextTheme) {
  theme = nextTheme;
  localStorage.setItem('dmf-theme', theme);
  applyTheme();
  draw();
}

function toggleLoads() {
  showLoads = !showLoads;
  localStorage.setItem('dmf-show-loads', showLoads ? '1' : '0');
  syncLoadToggleButton();
  draw();
}

// ───────────────────────────────────────────────────────────────────────────
// AÇÕES DE UI — Controles do header
// ───────────────────────────────────────────────────────────────────────────
function setSpans(n) {
  nSpans       = n;
  distLoads    = [1, 1, 1, 1, 1, 1];
  liveDistLoads = [0, 0, 0, 0, 0, 0];
  spanLengths  = [5, 5, 5, 5, 5, 5];
  pointLoads   = [];
  supportTypes = ['pinned', 'pinned'];
  sectionWidths  = [0.20, 0.20, 0.20, 0.20, 0.20, 0.20];
  sectionHeights = [0.50, 0.50, 0.50, 0.50, 0.50, 0.50];
  // Atualiza visual dos botões de vão
  document.querySelectorAll('.hgroup')[0]?.querySelectorAll('.hbtn').forEach((btn, i) => {
    btn.className = 'hbtn' + (i + 1 === n ? ' active-accent' : '');
  });
  buildPanels(); draw();
}

function setUnit(u) {
  if (u === unit) return;
  const factor = unit === 'tf' && u === 'kN' ? TF_TO_KN
               : unit === 'kN' && u === 'tf' ? 1 / TF_TO_KN
               : 1;
  const convert = value => +(value * factor).toPrecision(6);
  distLoads     = distLoads.map(convert);
  liveDistLoads = liveDistLoads.map(convert);
  pointLoads.forEach(pl => {
    for (const field of ['P', 'Q', 'segG', 'segQ']) pl[field] = convert(pl[field]);
  });
  unit = u;
  document.getElementById('btn-kn').className = 'hbtn' + (u === 'kN' ? ' active-blue' : '');
  document.getElementById('btn-tf').className = 'hbtn' + (u === 'tf' ? ' active-blue' : '');
  syncLegendBox();
  buildPanels(); draw();
}

function clearLoads() {
  distLoads  = [0, 0, 0, 0, 0, 0];
  liveDistLoads = [0, 0, 0, 0, 0, 0];
  pointLoads = [];
  includeSelfWeight = false;
  buildPanels(); draw();
}

function setDiagram(mode) {
  diagramMode = mode;
  document.getElementById('btn-moment').className = 'hbtn' + (mode === 'moment' ? ' active-cyan'   : '');
  document.getElementById('btn-shear').className  = 'hbtn' + (mode === 'shear'  ? ' active-purple' : '');
  document.getElementById('btn-deflection').className = 'hbtn' + (mode === 'deflection' ? ' active-green' : '');
  syncLegendBox();
  draw();
}

function switchTab(evt, id) {
  document.querySelectorAll('.tabs button').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  // Loads and geometry are edited in other tabs, so refresh readouts on entry
  if (id === 'tab-supports')   syncCantileverReadouts();
  if (id === 'tab-dist')       buildDistPanel();
  if (id === 'tab-deflection') buildDeflectionPanel();
  if (evt?.currentTarget) evt.currentTarget.classList.add('active');
}

// ───────────────────────────────────────────────────────────────────────────
// CONSTRUTORES DE PAINÉIS
// ───────────────────────────────────────────────────────────────────────────
function buildPanels() {
  buildSupportsPanel();
  buildDistPanel();
  buildPointPanel();
  buildSectionPanel();
  buildDeflectionPanel();
}

function buildSupportsPanel() {
  const panel = document.getElementById('tab-supports');
  let html = '<div class="panel-grid">';

  for (let i = 0; i <= nSpans; i++) {
    const isEnd  = (i === 0 || i === nSpans);

    html += `<div class="card">
      <div class="card-title support">
        <span class="dot-indicator" style="background:var(--orange)"></span>APOIO ${supportName(i)}
      </div>`;

    if (isEnd) {
      const idx       = i === 0 ? 0 : 1;
      const st        = supportTypes[idx];
      const note      = supportConstraintNote(idx);
      const pinnedDisabled = !canSetSupportType(idx, 'pinned');
      const freeDisabled   = !canSetSupportType(idx, 'livre');

      html += `<div class="support-type">
        <button class="${st === 'pinned' ? 'active' : ''}"
          onclick="setSupportType(${idx},'pinned')"
          ${pinnedDisabled ? 'disabled' : ''} title="${pinnedDisabled ? note : 'Configurar apoio articulado'}">Articulado</button>
        <button class="${st === 'fixed' ? 'active' : ''}"
          onclick="setSupportType(${idx},'fixed')">Engaste</button>
        <button class="${st === 'livre' ? 'active-livre' : ''}"
          onclick="setSupportType(${idx},'livre')"
          ${freeDisabled ? 'disabled' : ''} title="${freeDisabled ? note : 'Configurar extremidade livre'}">Livre</button>
      </div>`;

      if (st === 'livre') {
        html += `<div class="support-info" id="cantilever-readout-${idx}"
          style="color:var(--green)">${buildCantileverReadout(idx)}</div>`;
      } else if (note) {
        html += `<div class="support-info">${note}</div>`;
      }
    } else {
      html += `<div class="support-info">Articulado<br>continuidade de momento</div>`;
    }

    html += '</div>';

    if (i < nSpans) {
      html += `<div class="card">
        <div class="card-title span-card">
          <span class="dot-indicator" style="background:var(--cyan)"></span>${buildSpanTitle(i)}
        </div>
        <label>Comprimento (m)</label>
        <div class="slider-row">
          <input type="range" class="cyan" min="0.5" max="20" step="0.1"
            value="${spanLengths[i]}"
            oninput="setSpanLength(${i},this.value); this.nextElementSibling.value=this.value">
          <input type="number" value="${spanLengths[i]}" min="0.1" step="0.1"
            onchange="setSpanLength(${i},this.value); this.previousElementSibling.value=this.value"
            onfocus="this.select()">
        </div>
      </div>`;
    }
  }

  html += '</div>';
  panel.innerHTML = html;
}

function buildDistPanel() {
  const panel = document.getElementById('tab-dist');
  const maxQ  = unit === 'tf' ? 20  : 200;
  const stepQ = unit === 'tf' ? 0.1 : 1;
  let html = `<div class="point-panel-shell">
    <div class="point-toolbar">
      <div class="toolbar-card">
        <span class="inline-note"><strong>Peso próprio:</strong></span>
        <button class="btn-sm btn-stage ${includeSelfWeight ? '' : 'active-stage'}" onclick="setSelfWeight(false)">Não incluir</button>
        <button class="btn-sm btn-stage ${includeSelfWeight ? 'active-stage' : ''}" onclick="setSelfWeight(true)">Incluir</button>
      </div>
      <span class="inline-note">${includeSelfWeight
        ? 'Somado à carga permanente: 25 kN/m³ × b × h.'
        : 'Se não incluir, some o peso próprio à carga permanente.'}</span>
    </div>
    <div class="panel-grid">`;

  const segments = spanLengths.slice(0, nSpans).flatMap((_, i) => (
    getDistSegments(i).map((seg, k, all) => ({
      ...seg, i, label: all.length > 1 ? ` · TRECHO <span class="keep-case">${segmentName(i, k)} (${seg.x1.toFixed(2)} a ${seg.x2.toFixed(2)} m)</span>` : ''
    }))
  ));
  for (const { i, g, q, plIdx, label } of segments) {
    html += `<div class="card load-panel-card">
      <div class="card-title load-card">
        <span class="dot-indicator" style="background:var(--pink)"></span>${buildSpanTitle(i, label)}
      </div>
      <label>Permanente g (${distUnit()})</label>
      <div class="slider-row">
        <input type="range" class="pink" min="0" max="${maxQ}" step="${stepQ}"
          value="${g}"
          oninput="setDistLoad(${i},this.value,${plIdx}); this.nextElementSibling.value=this.value">
        <input type="number" value="${g}" min="0" step="${stepQ}"
          onchange="setDistLoad(${i},this.value,${plIdx}); this.previousElementSibling.value=this.value"
          onfocus="this.select()">
      </div>
      <label>Variável q (${distUnit()})</label>
      <div class="slider-row">
        <input type="range" class="blue" min="0" max="${maxQ}" step="${stepQ}"
          value="${q}"
          oninput="setLiveDistLoad(${i},this.value,${plIdx}); this.nextElementSibling.value=this.value">
        <input type="number" value="${q}" min="0" step="${stepQ}"
          onchange="setLiveDistLoad(${i},this.value,${plIdx}); this.previousElementSibling.value=this.value"
          onfocus="this.select()">
      </div>
      ${includeSelfWeight
        ? `<div class="inline-note">+ peso próprio ${computeSelfWeight(i).toFixed(2)} ${distUnit()}</div>`
        : ''}
    </div>`;
  }

  html += '</div></div>';
  panel.innerHTML = html;
}

function buildPointPanel() {
  const panel = document.getElementById('tab-point');
  const maxP  = unit === 'tf' ? 50  : 500;
  const stepP = unit === 'tf' ? 0.5 : 1;
  let html = '<div class="point-panel-shell">';

  html += `<div class="point-toolbar">
    <button class="btn-sm btn-add" onclick="addPointLoad()">+ Adicionar Carga</button>
    ${pointLoads.length === 0
      ? '<span style="color:var(--text-dim);font-size:11px">Nenhuma carga pontual adicionada.</span>'
      : ''}
  </div>`;

  if (pointLoads.length > 0) {
    html += '<div class="panel-grid">';

    for (let i = 0; i < pointLoads.length; i++) {
      const pl   = pointLoads[i];
      const Lmax = spanLengths[pl.vao - 1] || 10;

      let selOpts = '';
      for (let v = 1; v <= nSpans; v++)
        selOpts += `<option value="${v}" ${pl.vao === v ? 'selected' : ''}>${spanName(v - 1)}</option>`;

      html += `<div class="card load-panel-card compact-point-card">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
          <div class="card-title load-card" style="margin-bottom:0;flex:1">
            <span class="dot-indicator" style="background:var(--pink)"></span>P${i + 1}
          </div>
          <label style="display:inline;font-size:8px;color:var(--text-dim);
            text-transform:none;letter-spacing:0">vão</label>
          <select style="padding:2px 4px;background:var(--bg);border:1px solid var(--border);
            border-radius:4px;color:var(--text);font-family:'JetBrains Mono',monospace;
            font-size:10px;outline:none"
            onchange="updatePL(${i},'vao',this.value); buildPointPanel()">${selOpts}</select>
          <button class="btn-sm btn-del" onclick="removePL(${i})"
            style="padding:2px 6px">×</button>
        </div>
        <label>Permanente (${forceUnit()})</label>
        <div class="slider-row">
          <input type="range" class="pink" min="0" max="${maxP}" step="${stepP}"
            value="${pl.P}"
            oninput="updatePL(${i},'P',this.value); this.nextElementSibling.value=this.value">
          <input type="number" value="${pl.P}" step="${stepP}"
            onchange="updatePL(${i},'P',this.value); this.previousElementSibling.value=this.value"
            onfocus="this.select()">
        </div>
        <label>Variável (${forceUnit()})</label>
        <div class="slider-row">
          <input type="range" class="blue" min="0" max="${maxP}" step="${stepP}"
            value="${pl.Q}"
            oninput="updatePL(${i},'Q',this.value); this.nextElementSibling.value=this.value">
          <input type="number" value="${pl.Q}" min="0" step="${stepP}"
            onchange="updatePL(${i},'Q',this.value); this.previousElementSibling.value=this.value"
            onfocus="this.select()">
        </div>
        <label>Posição (m)</label>
        <div class="slider-row">
          <input type="range" class="cyan" min="0" max="${Lmax}" step="0.05"
            value="${pl.a}"
            oninput="updatePL(${i},'a',this.value); this.nextElementSibling.value=this.value">
          <input type="number" value="${pl.a}" min="0" max="${Lmax}" step="0.1"
            onchange="updatePL(${i},'a',this.value); this.previousElementSibling.value=this.value"
            onfocus="this.select()">
        </div>
      </div>`;
    }

    html += '</div>';
  }

  html += '</div>';
  panel.innerHTML = html;
}

function buildSectionPanel() {
  const panel = document.getElementById('tab-section');
  if (!panel) return;

  let html = `<div class="point-panel-shell">
    <div class="point-toolbar">
      <label style="display:flex;align-items:center;gap:8px;color:var(--text-dim);font-size:11px">
        <span style="text-transform:uppercase;letter-spacing:0.08em;font-weight:700">fck</span>
        <select class="section-select" onchange="setFck(this.value)">
          ${[25, 30, 35, 40, 45, 50].map(val => `
            <option value="${val}" ${fck === val ? 'selected' : ''}>${val} MPa</option>`).join('')}
        </select>
      </label>
      <label style="display:flex;align-items:center;gap:8px;color:var(--text-dim);font-size:11px">
        <span style="text-transform:uppercase;letter-spacing:0.08em;font-weight:700">Agregado</span>
        <select class="section-select" id="aggregate" onchange="setAggregate(this.value)">
          ${AGGREGATE_OPTIONS.map(([factor, label]) => `
            <option value="${factor}" ${aggregateFactor === factor ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
      </label>
      <span class="inline-note">Eci = ${formatEciGPa()} GPa · Ecs = ${formatEcsGPa()} GPa (usado nas flechas)</span>
    </div>
    <div class="panel-grid">`;

  for (let i = 0; i < nSpans; i++) {
    const b = sectionWidths[i];
    const h = sectionHeights[i];

    html += `<div class="card">
      <div class="card-title section-card">
        <span class="dot-indicator" style="background:var(--blue)"></span>${buildSpanTitle(i)}
      </div>
      <label>Largura b (cm)</label>
      <div class="slider-row">
        <input type="range" class="blue" min="10" max="100" step="1"
          value="${(b * 100).toFixed(0)}"
          oninput="setSectionWidth(${i},this.value); this.nextElementSibling.value=this.value">
        <input type="number" value="${(b * 100).toFixed(0)}" min="10" max="100" step="1"
          onchange="setSectionWidth(${i},this.value); this.previousElementSibling.value=this.value"
          onfocus="this.select()">
      </div>
      <label>Altura h (cm)</label>
      <div class="slider-row">
        <input type="range" class="blue" min="10" max="200" step="1"
          value="${(h * 100).toFixed(0)}"
          oninput="setSectionHeight(${i},this.value); this.nextElementSibling.value=this.value">
        <input type="number" value="${(h * 100).toFixed(0)}" min="10" max="200" step="1"
          onchange="setSectionHeight(${i},this.value); this.previousElementSibling.value=this.value"
          onfocus="this.select()">
      </div>
      <div class="inline-note" id="section-readout-${i}">${buildSectionReadout(i)}</div>
    </div>`;
  }

  html += '</div></div>';
  panel.innerHTML = html;
}

function buildDeflectionPanel() {
  const panel = document.getElementById('tab-deflection');
  if (!panel) return;

  let html = `<div class="point-panel-shell compact-deflection-shell">
    <div class="point-toolbar single-line-toolbar">
      <div class="toolbar-card">
        <span class="inline-note"><strong>Tipo:</strong></span>
        <button class="btn-sm ${deflectionStage === 'immediate' ? 'btn-stage active-stage' : 'btn-stage'}" onclick="setDeflectionStage('immediate')">Imediata</button>
        <button class="btn-sm ${deflectionStage === 'final' ? 'btn-stage active-stage' : 'btn-stage'}" onclick="setDeflectionStage('final')">Final estimada</button>
      </div>
      <div class="toolbar-card">
        <span class="inline-note"><strong>Método:</strong></span>
        <button class="btn-sm ${deflectionMethod === 'branson' ? 'btn-method active-branson' : 'btn-method'}"
          onclick="setDeflectionMethod('branson')" ${deflectionStage === 'immediate' ? 'disabled' : ''}>Branson</button>
        <button class="btn-sm ${deflectionMethod === 'bischoff' ? 'btn-method active-bischoff' : 'btn-method'}"
          onclick="setDeflectionMethod('bischoff')" ${deflectionStage === 'immediate' ? 'disabled' : ''}>Bischoff</button>
      </div>
      <div class="toolbar-card">
        <label class="inline-note" for="psi2"><strong>ψ<sub>2</sub>:</strong></label>
        <input type="number" class="inline-number" id="psi2" min="0" max="1" step="0.1"
          value="${quasiPermanentFactor}" onchange="setQuasiPermanentFactor(this.value)" onfocus="this.select()">
      </div>
      <div class="toolbar-card">
        <label class="inline-note" for="load-age"><strong>Carga aplicada com:</strong></label>
        <select class="section-select" id="load-age" onchange="setLoadAge(this.value)"
          ${deflectionStage === 'immediate' ? 'disabled' : ''}>
          ${LOAD_AGE_OPTIONS.map(([months, label]) => `
            <option value="${months}" ${loadAgeMonths === months ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="inline-note">
      Carga da flecha: g + ${quasiPermanentFactor}·q (quase permanente). ψ<sub>2</sub> usual: 0.3 residencial, 0.4 comercial, 0.6 garagens e bibliotecas.<br>
      ${deflectionStage === 'final'
        ? 'Estimativa didática com fissuração, fluência e armadura CA-50 calculada para g + q.'
        : 'Flecha elástica (Ecs · I bruta), sem fissuração nem fluência.'}
    </div>
    <div class="panel-grid">`;

  const diagram = buildActiveDeflectionDiagram();
  for (let i = 0; i < nSpans; i++) {
    html += `<div class="card">
      <div class="card-title deflection-card">
        <span class="dot-indicator" style="background:var(--green)"></span>${buildSpanTitle(i)}
      </div>
      <div class="inline-note" id="deflection-readout-${i}">${buildDeflectionReadout(i, diagram)}</div>
    </div>`;
  }

  html += '</div></div>';
  panel.innerHTML = html;
}

// ───────────────────────────────────────────────────────────────────────────
// APOIOS
// ───────────────────────────────────────────────────────────────────────────
function canSetSupportType(idx, type) {
  const candidate = [...supportTypes];
  candidate[idx] = type;
  return isStableSupportConfig(nSpans, candidate);
}

// Explica por que alguma opção desta extremidade está bloqueada ('' se nenhuma)
function supportConstraintNote(idx) {
  if (!canSetSupportType(idx, 'pinned'))
    return 'Com a outra extremidade livre, esta precisa ser engaste: sem ele a viga gira e não fica em equilíbrio.';
  if (canSetSupportType(idx, 'livre')) return '';
  return nSpans === 1
    ? 'Para deixar esta extremidade livre, engaste antes a outra.'
    : 'Com 2 vãos, só uma extremidade pode ficar livre: apenas com o apoio central a viga gira e não fica em equilíbrio.';
}

function setSupportType(idx, type) {
  if (!canSetSupportType(idx, type)) {
    alert('Vinculação instável. ' + supportConstraintNote(idx));
    buildSupportsPanel();
    return;
  }
  supportTypes[idx] = type;
  buildSupportsPanel();
  draw();
}

function setDeflectionMethod(method) {
  deflectionMethod = method;
  syncLegendBox();
  buildDeflectionPanel();
  draw();
}

function setDeflectionStage(stage) {
  deflectionStage = stage;
  syncLegendBox();
  buildDeflectionPanel();
  draw();
}

function toggleDeflectionCompare() {
  compareDeflectionMethods = !compareDeflectionMethods;
  syncLegendBox();
  buildDeflectionPanel();
  draw();
}

// ───────────────────────────────────────────────────────────────────────────
// SETTERS DE GEOMETRIA E CARGA
// ───────────────────────────────────────────────────────────────────────────
function clamp(val, min, max) {
  return Math.min(Math.max(val, min), max);
}

function clampPointLoadToSpan(pl) {
  if (!pl) return;
  pl.vao = clamp(parseInt(pl.vao)   || 1, 1, nSpans);
  const Lmax = Math.max(0.1, spanLengths[pl.vao - 1] || 0.1);
  pl.a  = clamp(parseFloat(pl.a)    || 0, 0, Lmax);
  pl.P  = Math.max(0, parseFloat(pl.P) || 0);
  pl.Q  = Math.max(0, parseFloat(pl.Q) || 0);
}

function clampAllPointLoads() {
  pointLoads.forEach(clampPointLoadToSpan);
}

function setSpanLength(idx, val) {
  spanLengths[idx] = Math.max(0.1, parseFloat(val) || 0.1);
  clampAllPointLoads();
  buildPointPanel();
  syncCantileverReadouts();
  draw();
}

// plIdx: carga pontual que inicia o trecho; -1 para o primeiro trecho do vão
function setSegmentLoad(idx, val, plIdx, spanArray, field) {
  const load  = Math.max(0, parseFloat(val) || 0);
  const order = [-1, ...getSortedSpanPointLoads(idx).map(pl => pointLoads.indexOf(pl))];
  const shown = getDistSegments(idx).map(seg => seg.plIdx);
  const write = start => {
    if (start < 0) spanArray[idx] = load;
    else pointLoads[start][field] = load;
  };

  // Zero-length neighbors have no card, so they follow the edited segment
  const position = order.indexOf(plIdx);
  write(plIdx);
  for (let k = position - 1; k >= 0 && !shown.includes(order[k]); k--) write(order[k]);
  for (let k = position + 1; k < order.length && !shown.includes(order[k]); k++) write(order[k]);
  draw();
}

function setDistLoad(idx, val, plIdx = -1) {
  setSegmentLoad(idx, val, plIdx, distLoads, 'segG');
}

function setLiveDistLoad(idx, val, plIdx = -1) {
  setSegmentLoad(idx, val, plIdx, liveDistLoads, 'segQ');
}

function setSelfWeight(enabled) {
  includeSelfWeight = enabled;
  buildPanels();
  draw();
}

function setConcreteCover(val) {
  concreteCoverCm = clamp(parseFloat(val) || 3, 2, 5);
  buildDeflectionPanel();
  draw();
}

function setStirrupDia(val) {
  stirrupDiaMm = clamp(parseFloat(val) || 6.3, 5, 10);
  buildDeflectionPanel();
  draw();
}

function setLongBarDia(val) {
  longBarDiaMm = clamp(parseFloat(val) || 12.5, 8, 25);
  buildDeflectionPanel();
  draw();
}

function setQuasiPermanentFactor(val) {
  const factor = parseFloat(val);
  quasiPermanentFactor = clamp(Number.isNaN(factor) ? 0.3 : factor, 0, 1);
  buildDeflectionPanel();
  draw();
}

function setLoadAge(val) {
  loadAgeMonths = clamp(parseFloat(val) || 1, 0.5, 12);
  buildDeflectionPanel();
  draw();
}

function setSectionWidth(idx, val) {
  sectionWidths[idx] = clamp((parseFloat(val) || 10) / 100, 0.10, 1.00);
  const readout = document.getElementById(`section-readout-${idx}`);
  if (readout) readout.innerHTML = buildSectionReadout(idx);
  draw();
}

function setSectionHeight(idx, val) {
  sectionHeights[idx] = clamp((parseFloat(val) || 10) / 100, 0.10, 2.00);
  const readout = document.getElementById(`section-readout-${idx}`);
  if (readout) readout.innerHTML = buildSectionReadout(idx);
  draw();
}

function setFck(val) {
  fck = clamp(parseFloat(val) || 30, 25, 50);
  buildSectionPanel();
  buildDeflectionPanel();
  draw();
}

function setAggregate(val) {
  aggregateFactor = clamp(parseFloat(val) || 1, 0.7, 1.2);
  buildSectionPanel();
  buildDeflectionPanel();
  draw();
}

function getPointLoadOrder(pl) {
  return getSortedSpanPointLoads(pl.vao - 1).indexOf(pl);
}

// O trecho à direita da carga herda a distribuída do trecho em que ela entrou
function inheritSegmentLoad(pl) {
  const previous = getSortedSpanPointLoads(pl.vao - 1)[getPointLoadOrder(pl) - 1];
  pl.segG = previous ? previous.segG : distLoads[pl.vao - 1];
  pl.segQ = previous ? previous.segQ : liveDistLoads[pl.vao - 1];
}

function addPointLoad() {
  // Middle of the longest segment, so that it never lands on another load
  const longest = getDistSegments(0).reduce((best, seg) => (seg.x2 - seg.x1 > best.x2 - best.x1 + 1e-9 ? seg : best));
  const pl = { vao: 1, P: 10, Q: 0, a: +((longest.x1 + longest.x2) / 2).toFixed(3) };
  pointLoads.push(pl);
  clampAllPointLoads();
  inheritSegmentLoad(pl);
  buildPointPanel();
  draw();
}

function updatePL(idx, field, val) {
  const pl = pointLoads[idx];
  if (!pl) return;

  const rawPos = parseFloat(val);
  const previousVao = pl.vao;
  const previousOrder = getPointLoadOrder(pl);
  if      (field === 'vao') pl.vao = parseInt(val)   || 1;
  else if (field === 'P')   pl.P   = parseFloat(val) || 0;
  else if (field === 'Q')   pl.Q   = parseFloat(val) || 0;
  else if (field === 'a')   pl.a   = rawPos          || 0;

  clampPointLoadToSpan(pl);

  // Changing span or crossing another load puts it in a different segment
  if (pl.vao !== previousVao || getPointLoadOrder(pl) !== previousOrder) inheritSegmentLoad(pl);

  // Reconstrói o painel se mudou de vão ou se a posição foi limitada
  const posWasClamped = field === 'a' && Math.abs(pl.a - (isNaN(rawPos) ? 0 : rawPos)) > 1e-9;
  if (field === 'vao' || posWasClamped) buildPointPanel();

  draw();
}

function removePL(idx) {
  pointLoads.splice(idx, 1);
  buildPointPanel();
  draw();
}

// ───────────────────────────────────────────────────────────────────────────
// INICIALIZAÇÃO
// ───────────────────────────────────────────────────────────────────────────
applyTheme();
buildPanels();
syncLegendBox();
draw();
