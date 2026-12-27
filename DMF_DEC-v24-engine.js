// ═══════════════════════════════════════════════════════════════════════════
// DMF/DEC-v24 · ENGINE — Cálculo Estrutural + Flecha Final Estimada
//
// Dependências de estado (globais definidos em DMF_DEC-v24-ui.js):
//   nSpans, spanLengths, distLoads, liveDistLoads, pointLoads, supportTypes,
//   sectionWidths, sectionHeights, fck, includeSelfWeight,
//   aggregateFactor, quasiPermanentFactor, loadAgeMonths
//   toKN(), fromKN()
// ═══════════════════════════════════════════════════════════════════════════

const GLOBAL_STIFFNESS_ITER_MAX = 150;
const GLOBAL_STIFFNESS_TOL = 1e-4;
const SPAN_SEGMENTS = 120;           // even number, required by Simpson's rule
const CONCRETE_UNIT_WEIGHT = 25;     // kN/m³
const MAX_NEUTRAL_AXIS_RATIO = 0.45; // x/d limit for fck <= 50 MPa
const MAX_STEEL_RATIO = 0.04;        // As + As' <= 4% of Ac
const RECT_CRACKING_FACTOR = 1.5;    // flexural/direct tension ratio, rectangular section

// ───────────────────────────────────────────────────────────────────────────
// PROPRIEDADES DE MATERIAL / SEÇÃO
// ───────────────────────────────────────────────────────────────────────────
function computeConcreteEci() {
  const safeFck = Math.max(1, parseFloat(fck) || 30);
  return aggregateFactor * 5600 * Math.sqrt(safeFck) * 1000; // kN/m²
}

function computeConcreteEcs() {
  const safeFck = Math.max(1, parseFloat(fck) || 30);
  const alphaI = Math.min(1, 0.8 + safeFck / 400);
  return computeConcreteEci() * alphaI; // kN/m²
}

function computeSteelEs() {
  return Math.max(50, parseFloat(steelEsGPa) || 210) * 1e6; // kN/m²
}

function computeSteelFyk() {
  return Math.max(100, parseFloat(steelFykMPa) || 500); // MPa
}

function getRhoMinCA50() {
  const safeFck = Math.max(20, Math.min(50, parseFloat(fck) || 30));
  if (safeFck <= 30) return 0.00150;
  if (safeFck <= 35) return 0.00164;
  if (safeFck <= 40) return 0.00179;
  if (safeFck <= 45) return 0.00194;
  return 0.00208;
}

function computeConcreteFctm() {
  const safeFck = Math.max(1, parseFloat(fck) || 30);
  return 0.30 * Math.pow(safeFck, 2 / 3) * 1000; // kN/m²
}

function computeGrossInertia(spanIdx) {
  const b = Math.max(0.01, parseFloat(sectionWidths?.[spanIdx]) || 0.20);
  const h = Math.max(0.01, parseFloat(sectionHeights?.[spanIdx]) || 0.50);
  return b * h * h * h / 12; // m^4
}

function computeEI(spanIdx) {
  return computeConcreteEcs() * computeGrossInertia(spanIdx); // kN·m²
}

function computeEffectiveDepth(spanIdx) {
  const h = Math.max(0.01, parseFloat(sectionHeights?.[spanIdx]) || 0.50);
  const cNom = Math.max(0, parseFloat(concreteCoverCm) || 3.0) / 100;
  const phiSt = Math.max(0, parseFloat(stirrupDiaMm) || 6.3) / 1000;
  const phiLong = Math.max(0, parseFloat(longBarDiaMm) || 12.5) / 1000;
  return Math.max(0.01, h - cNom - phiSt - phiLong / 2);
}

function computeCrackingMoment(spanIdx) {
  const h = Math.max(0.01, parseFloat(sectionHeights?.[spanIdx]) || 0.50);
  const W0 = computeGrossInertia(spanIdx) / (h / 2);
  return RECT_CRACKING_FACTOR * computeConcreteFctm() * W0; // kN·m
}

// ───────────────────────────────────────────────────────────────────────────
// ARMADURA ESTIMADA — flexão simples no ELU, a partir do momento de serviço
// ───────────────────────────────────────────────────────────────────────────
function designSteelArea(spanIdx, serviceMoment) {
  const b = Math.max(0.01, parseFloat(sectionWidths?.[spanIdx]) || 0.20);
  const h = Math.max(0.01, parseFloat(sectionHeights?.[spanIdx]) || 0.50);
  const d = computeEffectiveDepth(spanIdx);
  const dComp = h - d;
  const fcd = Math.max(1, parseFloat(fck) || 30) * 1000 / 1.4; // kN/m²
  const fyd = computeSteelFyk() * 1000 / 1.15;                 // kN/m²
  const Md = 1.4 * Math.abs(serviceMoment);

  const xLim = MAX_NEUTRAL_AXIS_RATIO * d;
  const MdLim = 0.68 * b * xLim * fcd * (d - 0.4 * xLim);
  const MdSingle = Math.min(Md, MdLim);
  const x = 1.25 * d * (1 - Math.sqrt(1 - MdSingle / (0.425 * b * d * d * fcd)));

  let AsComp = Math.max(0, Md - MdLim) / (Math.max(0.01, d - dComp) * fyd);
  let As = Math.max(getRhoMinCA50() * b * h, MdSingle / ((d - 0.4 * x) * fyd) + AsComp);

  const AsLimit = MAX_STEEL_RATIO * b * h;
  const insufficient = As + AsComp > AsLimit;
  if (insufficient) {
    const reduction = AsLimit / (As + AsComp);
    As *= reduction;
    AsComp *= reduction;
  }
  return { As, AsComp, insufficient };
}

// Seção transformada no estádio II, com armadura de compressão quando houver
function computeCrackedInertia(spanIdx, { As, AsComp }) {
  const b = Math.max(0.01, parseFloat(sectionWidths?.[spanIdx]) || 0.20);
  const h = Math.max(0.01, parseFloat(sectionHeights?.[spanIdx]) || 0.50);
  const d = computeEffectiveDepth(spanIdx);
  const dComp = h - d;
  const n = computeSteelEs() / computeConcreteEcs();
  const nAs = n * As;
  const nAsComp = (n - 1) * AsComp;

  const qa = b / 2;
  const qb = nAs + nAsComp;
  const qc = -(nAs * d + nAsComp * dComp);
  const x = (-qb + Math.sqrt(qb * qb - 4 * qa * qc)) / (2 * qa);
  const Icr = b * Math.pow(x, 3) / 3 + nAs * (d - x) ** 2 + nAsComp * (x - dComp) ** 2;
  return Math.min(computeGrossInertia(spanIdx), Icr);
}

// Expoente 4: a rigidez é avaliada seção a seção (o expoente 3 é para a média do vão)
function computeBransonIe(Ig, Icr, Mcr, MaAbs) {
  if (MaAbs <= Mcr) return Ig;
  const ratio4 = Math.pow(Mcr / MaAbs, 4);
  return ratio4 * Ig + (1 - ratio4) * Icr;
}

// Momento de fissuração reduzido (2/3) no limite e na fórmula: Ie contínua em Ma = 2/3·Mcr
function computeBischoffIe(Ig, Icr, Mcr, MaAbs) {
  const McrReduced = (2 / 3) * Mcr;
  if (MaAbs <= McrReduced) return Ig;
  const ratioSq = Math.pow(McrReduced / MaAbs, 2);
  return Icr / (1 - ratioSq * (1 - Icr / Ig));
}

// ───────────────────────────────────────────────────────────────────────────
// HELPERS DE CASO
// ───────────────────────────────────────────────────────────────────────────
function computeSelfWeight(spanIdx) {
  const b = parseFloat(sectionWidths?.[spanIdx]) || 0.20;
  const h = parseFloat(sectionHeights?.[spanIdx]) || 0.50;
  return fromKN(CONCRETE_UNIT_WEIGHT * b * h); // UI unit per meter
}

// Trechos de carga distribuída do vão, na unidade da UI, limitados pelas cargas pontuais.
// O primeiro usa distLoads/liveDistLoads; cada carga pontual inicia outro (segG/segQ).
// w = permanente (com peso próprio, quando ativado) + fração da variável
function getDistSegments(spanIdx, liveFactor = 1) {
  const selfWeight = includeSelfWeight ? computeSelfWeight(spanIdx) : 0;
  const starts = [
    { x1: 0, g: distLoads[spanIdx] || 0, q: liveDistLoads[spanIdx] || 0, plIdx: -1 },
    ...getSortedSpanPointLoads(spanIdx).map(pl => (
      { x1: pl.a, g: pl.segG, q: pl.segQ, plIdx: pointLoads.indexOf(pl) }
    ))
  ];
  return starts
    .map((seg, k) => ({
      ...seg,
      x2: starts[k + 1]?.x1 ?? spanLengths[spanIdx],
      w: seg.g + selfWeight + liveFactor * seg.q
    }))
    .filter(seg => seg.x2 - seg.x1 > 1e-9);
}

function getSortedSpanPointLoads(spanIdx) {
  return getSpanPointLoads(pointLoads, spanIdx).sort((p1, p2) => p1.a - p2.a);
}

// Resultante (kN) e posição do centro de um trecho uniforme
function getSegmentResultant({ x1, x2, w }) {
  return { W: toKN(w) * (x2 - x1), c: (x1 + x2) / 2 };
}

function getTotalPointLoad(pl, liveFactor = 1) {
  return pl.P + liveFactor * (pl.Q || 0);
}

// Combinação de cargas: liveFactor = 1 → g + q; ψ2 → quase permanente (flechas)
function buildLoadCombination(liveFactor) {
  return {
    distLoadsCase: distLoads.map((_, i) => getDistSegments(i, liveFactor)),
    pointLoadsCase: pointLoads.map(pl => ({ ...pl, P: getTotalPointLoad(pl, liveFactor) }))
  };
}

function buildCaseData(overrides = {}) {
  const { distLoadsCase, pointLoadsCase } = overrides.distLoadsCase ? overrides : buildLoadCombination(1);
  return {
    distLoadsCase,
    pointLoadsCase,
    supportTypesCase: overrides.supportTypesCase || supportTypes
  };
}

// Coeficiente ξ da NBR 6118 em função do tempo, em meses
function computeCreepXi(months) {
  return months > 70 ? 2 : 0.68 * Math.pow(0.996, months) * Math.pow(months, 0.32);
}

function computeLongTermMultiplier(rhoComp = 0) {
  return (2 - computeCreepXi(loadAgeMonths)) / (1 + 50 * rhoComp);
}

function getSpanPointLoads(pointLoadsCase, spanIdx) {
  return pointLoadsCase.filter(pl => pl.vao === spanIdx + 1);
}

function computeLoadFactorsForCase(spanIdx, distLoadsCase, pointLoadsCase) {
  const L = spanLengths[spanIdx];
  if (L <= 0) return { sixAa_L: 0, sixAb_L: 0 };

  let sixAa_L = 0;
  let sixAb_L = 0;

  // Integral of the point-load term, w·s·(L² − s²)/L ds, from 0 to s
  const partial = s => s * s * (2 * L * L - s * s) / (4 * L);
  for (const { x1, x2, w } of distLoadsCase[spanIdx]) {
    sixAa_L += toKN(w) * (partial(x2) - partial(x1));
    sixAb_L += toKN(w) * (partial(L - x1) - partial(L - x2));
  }

  const pls = getSpanPointLoads(pointLoadsCase, spanIdx);
  for (const pl of pls) {
    const P = toKN(pl.P);
    const a = pl.a;
    const b = L - a;
    if (a >= 0 && a <= L && P !== 0) {
      sixAa_L += P * a * (L * L - a * a) / L;
      sixAb_L += P * b * (L * L - b * b) / L;
    }
  }

  return { sixAa_L, sixAb_L };
}

function computeCantileverMForCase(spanIdx, freeAtLeft, distLoadsCase, pointLoadsCase) {
  const L = spanLengths[spanIdx];
  if (L <= 0) return 0;

  let M = 0;
  for (const seg of distLoadsCase[spanIdx]) {
    const { W, c } = getSegmentResultant(seg);
    M -= W * (freeAtLeft ? L - c : c);
  }

  const pls = getSpanPointLoads(pointLoadsCase, spanIdx);
  for (const pl of pls) {
    const P = toKN(pl.P);
    const a = pl.a;
    if (a >= 0 && a <= L && P !== 0) {
      M -= freeAtLeft ? P * (L - a) : P * a;
    }
  }

  return M;
}

// ───────────────────────────────────────────────────────────────────────────
// ESTABILIDADE — a viga precisa de um engaste ou de dois apoios verticais
// ───────────────────────────────────────────────────────────────────────────
function isStableSupportConfig(spanCount, endTypes) {
  if (endTypes.includes('fixed')) return true;
  const verticalSupports = spanCount + 1 - endTypes.filter(t => t === 'livre').length;
  return verticalSupports >= 2;
}

// ───────────────────────────────────────────────────────────────────────────
// FLEXIBILIDADE DO VÃO — rotações nas extremidades do vão biapoiado
// EI pode ser um número (constante) ou uma lista com SPAN_SEGMENTS + 1 valores
// ───────────────────────────────────────────────────────────────────────────
function computeSpanFlexibility(spanIdx, EI, overrides) {
  const L = spanLengths[spanIdx];

  if (!Array.isArray(EI)) {
    const { distLoadsCase, pointLoadsCase } = buildCaseData(overrides);
    const { sixAa_L, sixAb_L } = computeLoadFactorsForCase(spanIdx, distLoadsCase, pointLoadsCase);
    return {
      left: L / (3 * EI), cross: L / (6 * EI), right: L / (3 * EI),
      loadLeft: sixAb_L / (6 * EI), loadRight: sixAa_L / (6 * EI)
    };
  }

  const simpleMoments = sampleSpanMoments(spanIdx, new Array(nSpans + 1).fill(0), overrides);
  const f = { left: 0, cross: 0, right: 0, loadLeft: 0, loadRight: 0 };
  for (let k = 0; k <= SPAN_SEGMENTS; k++) {
    const r = k / SPAN_SEGMENTS;
    const simpson = k === 0 || k === SPAN_SEGMENTS ? 1 : k % 2 ? 4 : 2;
    const w = simpson * L / (3 * SPAN_SEGMENTS) / EI[k];
    f.left      += w * (1 - r) * (1 - r);
    f.cross     += w * r * (1 - r);
    f.right     += w * r * r;
    f.loadLeft  += w * simpleMoments[k] * (1 - r);
    f.loadRight += w * simpleMoments[k] * r;
  }
  return f;
}

// ───────────────────────────────────────────────────────────────────────────
// EQUAÇÃO DOS TRÊS MOMENTOS — continuidade de rotação em cada apoio
// ───────────────────────────────────────────────────────────────────────────
function solveBeamCase(overrides = {}, customSpanEI = null) {
  const { distLoadsCase, pointLoadsCase, supportTypesCase } = buildCaseData(overrides);
  const n = nSpans;
  const [leftType, rightType] = supportTypesCase;

  const M = new Array(n + 1).fill(0);
  const isKnown = new Array(n + 1).fill(false);
  isKnown[0] = leftType !== 'fixed';
  isKnown[n] = rightType !== 'fixed';
  if (leftType === 'livre') {
    M[1] = computeCantileverMForCase(0, true, distLoadsCase, pointLoadsCase);
    isKnown[1] = true;
  }
  if (rightType === 'livre') {
    M[n - 1] = computeCantileverMForCase(n - 1, false, distLoadsCase, pointLoadsCase);
    isKnown[n - 1] = true;
  }

  const unknowns = M.map((_, j) => j).filter(j => !isKnown[j]);
  if (unknowns.length === 0) return M;

  const flex = spanLengths.slice(0, n).map((_, i) => (
    computeSpanFlexibility(i, customSpanEI?.[i] ?? computeEI(i), overrides)
  ));
  const A = [];
  const bVec = [];

  for (const j of unknowns) {
    const row = new Array(n + 1).fill(0);
    let rhs = 0;
    if (j > 0) {
      row[j - 1] += flex[j - 1].cross;
      row[j]     += flex[j - 1].right;
      rhs        -= flex[j - 1].loadRight;
    }
    if (j < n) {
      row[j]     += flex[j].left;
      row[j + 1] += flex[j].cross;
      rhs        -= flex[j].loadLeft;
    }
    row.forEach((coeff, k) => { if (isKnown[k]) rhs -= coeff * M[k]; });
    // Scaled by EI so gaussSolve's absolute pivot tolerance stays meaningful
    const scaleEI = computeEI(0);
    A.push(unknowns.map(k => row[k] * scaleEI));
    bVec.push(rhs * scaleEI);
  }

  gaussSolve(A, bVec).forEach((value, i) => { M[unknowns[i]] = value; });
  return M;
}

function solveThreeMomentEquation() {
  return solveBeamCase();
}

// ───────────────────────────────────────────────────────────────────────────
// ELIMINAÇÃO DE GAUSS COM PIVÔ PARCIAL
// ───────────────────────────────────────────────────────────────────────────
function gaussSolve(A, b) {
  const n = A.length;
  const aug = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(aug[row][col]) > Math.abs(aug[maxRow][col])) maxRow = row;
    }
    [aug[col], aug[maxRow]] = [aug[maxRow], aug[col]];

    if (Math.abs(aug[col][col]) < 1e-12) continue;

    for (let row = col + 1; row < n; row++) {
      const f = aug[row][col] / aug[col][col];
      for (let j = col; j <= n; j++) aug[row][j] -= f * aug[col][j];
    }
  }

  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    if (Math.abs(aug[i][i]) < 1e-12) continue;
    x[i] = aug[i][n];
    for (let j = i + 1; j < n; j++) x[i] -= aug[i][j] * x[j];
    x[i] /= aug[i][i];
  }
  return x;
}

// ───────────────────────────────────────────────────────────────────────────
// ESFORÇOS EM X — resolvedores genéricos de caso
// ───────────────────────────────────────────────────────────────────────────
function momentAtXForCase(spanIdx, x, M, overrides = {}) {
  const { distLoadsCase, pointLoadsCase } = buildCaseData(overrides);

  const L_s = spanLengths[spanIdx];
  if (L_s <= 0) return 0;

  const Ma = M[spanIdx];
  const Mb = M[spanIdx + 1];
  const segments = distLoadsCase[spanIdx];

  let Ra_simple = 0;
  for (const seg of segments) {
    const { W, c } = getSegmentResultant(seg);
    Ra_simple += W * (L_s - c) / L_s;
  }
  const pls = getSpanPointLoads(pointLoadsCase, spanIdx);
  for (const pl of pls) Ra_simple += toKN(pl.P) * (L_s - pl.a) / L_s;

  let M_simple = Ra_simple * x;
  for (const { x1, x2, w } of segments) {
    if (x <= x1) continue;
    const loaded = Math.min(x, x2) - x1;
    M_simple -= toKN(w) * loaded * (x - x1 - loaded / 2);
  }
  for (const pl of pls) {
    if (x > pl.a) M_simple -= toKN(pl.P) * (x - pl.a);
  }

  return M_simple + Ma * (1 - x / L_s) + Mb * (x / L_s);
}

function shearAtXForCase(spanIdx, x, M, overrides = {}) {
  const { distLoadsCase, pointLoadsCase } = buildCaseData(overrides);

  const L_s = spanLengths[spanIdx];
  if (L_s <= 0) return 0;

  const Ma = M[spanIdx];
  const Mb = M[spanIdx + 1];
  const segments = distLoadsCase[spanIdx];

  let Ra_simple = 0;
  for (const seg of segments) {
    const { W, c } = getSegmentResultant(seg);
    Ra_simple += W * (L_s - c) / L_s;
  }
  const pls = getSpanPointLoads(pointLoadsCase, spanIdx);
  for (const pl of pls) Ra_simple += toKN(pl.P) * (L_s - pl.a) / L_s;

  const Ra = Ra_simple + (Mb - Ma) / L_s;
  let V = Ra;
  for (const { x1, x2, w } of segments) {
    if (x > x1) V -= toKN(w) * (Math.min(x, x2) - x1);
  }
  for (const pl of pls) {
    // A load right on the left end goes straight to the support
    if (x > pl.a || pl.a <= 0) V -= toKN(pl.P);
  }
  return V;
}

function computeReactionsForCase(M, overrides = {}) {
  const { distLoadsCase, pointLoadsCase } = buildCaseData(overrides);
  const R = new Array(nSpans + 1).fill(0);

  for (let i = 0; i < nSpans; i++) {
    const L_s = spanLengths[i];
    if (L_s <= 0) continue;

    const Ma = M[i];
    const Mb = M[i + 1];

    let Ra_s = 0;
    let Rb_s = 0;
    for (const seg of distLoadsCase[i]) {
      const { W, c } = getSegmentResultant(seg);
      Ra_s += W * (L_s - c) / L_s;
      Rb_s += W * c / L_s;
    }
    const pls = getSpanPointLoads(pointLoadsCase, i);
    for (const pl of pls) {
      const P = toKN(pl.P);
      Ra_s += P * (L_s - pl.a) / L_s;
      Rb_s += P * pl.a / L_s;
    }

    R[i] += Ra_s + (Mb - Ma) / L_s;
    R[i + 1] += Rb_s + (Ma - Mb) / L_s;
  }

  return R;
}

function sampleSpanMoments(spanIdx, M, overrides = {}) {
  const L = spanLengths[spanIdx];
  const values = [];
  for (let k = 0; k <= SPAN_SEGMENTS; k++) {
    values.push(momentAtXForCase(spanIdx, k / SPAN_SEGMENTS * L, M, overrides));
  }
  return values;
}

function momentAtX(spanIdx, x, M) {
  return momentAtXForCase(spanIdx, x, M);
}

function shearAtX(spanIdx, x, M) {
  return shearAtXForCase(spanIdx, x, M);
}

function computeReactions(M) {
  return computeReactionsForCase(M);
}

// ───────────────────────────────────────────────────────────────────────────
// FLECHA — rigidez EI(x) e dupla integração da curvatura
// ───────────────────────────────────────────────────────────────────────────
function getTotalLength() {
  return spanLengths.slice(0, nSpans).reduce((sum, L) => sum + L, 0);
}

function getSpanAtGlobalX(globalX) {
  const totalLen = getTotalLength();
  const clampedX = Math.min(Math.max(globalX, 0), totalLen);
  let acc = 0;
  for (let i = 0; i < nSpans; i++) {
    const L = spanLengths[i];
    if (clampedX <= acc + L || i === nSpans - 1) {
      return { spanIdx: i, xLocal: clampedX - acc };
    }
    acc += L;
  }
  return { spanIdx: 0, xLocal: 0 };
}

function isCantileverSpan(spanIdx) {
  return (spanIdx === 0 && supportTypes[0] === 'livre')
      || (spanIdx === nSpans - 1 && supportTypes[1] === 'livre');
}

// Armadura por vão para a carga total: inferior (M+) e superior (M−) em cada metade do vão
function designSpanReinforcement() {
  const M = solveThreeMomentEquation();
  return spanLengths.slice(0, nSpans).map((_, i) => {
    const moments = sampleSpanMoments(i, M);
    const half = SPAN_SEGMENTS / 2;
    const bottom   = designSteelArea(i, Math.max(0, ...moments));
    const topLeft  = designSteelArea(i, Math.min(0, ...moments.slice(0, half)));
    const topRight = designSteelArea(i, Math.min(0, ...moments.slice(half)));
    const governing = !isCantileverSpan(i) ? bottom : topLeft.As > topRight.As ? topLeft : topRight;
    const b = Math.max(0.01, parseFloat(sectionWidths?.[i]) || 0.20);
    return {
      bottom, topLeft, topRight,
      rhoComp: governing.AsComp / (b * computeEffectiveDepth(i)),
      insufficient: bottom.insufficient || topLeft.insufficient || topRight.insufficient
    };
  });
}

function buildEffectiveSpanEI(method, moments, reinforcement) {
  const Ec = computeConcreteEcs();
  const computeIe = method === 'bischoff' ? computeBischoffIe : computeBransonIe;
  return moments.map((spanMoments, i) => {
    const Ig = computeGrossInertia(i);
    const Mcr = computeCrackingMoment(i);
    const { bottom, topLeft, topRight } = reinforcement[i];
    const [IcrBottom, IcrLeft, IcrRight] = [bottom, topLeft, topRight].map(steel => computeCrackedInertia(i, steel));
    return spanMoments.map((m, k) => {
      const Icr = m >= 0 ? IcrBottom : k < SPAN_SEGMENTS / 2 ? IcrLeft : IcrRight;
      return Ec * computeIe(Ig, Icr, Mcr, Math.abs(m));
    });
  });
}

// Resolve a viga sob a carga quase permanente, com EI(x) compatível com os próprios momentos
function solveDeflectionState(method) {
  const spans = spanLengths.slice(0, nSpans);
  const reinforcement = designSpanReinforcement();
  const serviceLoads = buildLoadCombination(quasiPermanentFactor);
  const sampleAll = M => spans.map((_, i) => sampleSpanMoments(i, M, serviceLoads));

  let spanEI = spans.map((_, i) => new Array(SPAN_SEGMENTS + 1).fill(computeEI(i)));
  let moments = sampleAll(solveBeamCase(serviceLoads));
  if (method === 'gross') return { reinforcement, spanEI, moments, iterations: 0, converged: true };

  for (let iter = 1; iter <= GLOBAL_STIFFNESS_ITER_MAX; iter++) {
    const targetEI = buildEffectiveSpanEI(method, moments, reinforcement);
    // Damping grows when the first iterations do not settle
    const weight = iter <= 3 ? 1 : iter <= 25 ? 0.5 : 0.15;
    let delta = 0;
    spanEI = spanEI.map((values, i) => values.map((EI, k) => {
      delta = Math.max(delta, Math.abs(targetEI[i][k] - EI) / EI);
      return 1 / (weight / targetEI[i][k] + (1 - weight) / EI);
    }));
    moments = sampleAll(solveBeamCase(serviceLoads, spanEI));
    if (delta <= GLOBAL_STIFFNESS_TOL) {
      return { reinforcement, spanEI, moments, iterations: iter, converged: true };
    }
  }
  return { reinforcement, spanEI, moments, iterations: GLOBAL_STIFFNESS_ITER_MAX, converged: false };
}

// Flecha imediata nos nós de cada vão, em m, positiva para baixo
function integrateDeflections({ spanEI, moments }) {
  const free = spanEI.map((_, i) => {
    const dx = spanLengths[i] / SPAN_SEGMENTS;
    const curvature = moments[i].map((m, k) => -m / spanEI[i][k]);
    const slope = [0];
    const y = [0];
    for (let k = 1; k <= SPAN_SEGMENTS; k++) {
      const [c0, c1] = [curvature[k - 1], curvature[k]];
      slope[k] = slope[k - 1] + dx * (c0 + c1) / 2;
      y[k] = y[k - 1] + dx * slope[k - 1] + dx * dx * (2 * c0 + c1) / 6;
    }
    return { y, slope };
  });

  const last = SPAN_SEGMENTS;
  // Rotation at the left end that brings a supported span back to y = 0 on the right
  const startSlope = free.map(({ y }, i) => -y[last] / spanLengths[i]);

  return free.map(({ y, slope }, i) => {
    const L = spanLengths[i];
    if (i === 0 && supportTypes[0] === 'livre') {
      const endSlope = nSpans === 1 ? 0 : startSlope[1];
      const rotation = endSlope - slope[last];
      return y.map((v, k) => v - y[last] + rotation * (k / last - 1) * L);
    }
    let rotation = startSlope[i];
    if (i === nSpans - 1 && supportTypes[1] === 'livre') {
      rotation = nSpans === 1 ? 0 : startSlope[i - 1] + free[i - 1].slope[last];
    }
    return y.map((v, k) => v + rotation * (k / last) * L);
  });
}

function buildDeflectionDiagram(method = 'gross', stage = 'immediate') {
  const state = solveDeflectionState(method);
  const immediate = integrateDeflections(state);
  const points = [];
  const perSpan = [];
  let globalOffset = 0;
  let maxPositive = { value: 0, x: 0 };
  let maxNegative = { value: 0, x: 0 };

  immediate.forEach((values, i) => {
    const L = spanLengths[i];
    // The quasi-permanent combination is entirely long-term load
    const factor = stage === 'final' ? 1 + computeLongTermMultiplier(state.reinforcement[i].rhoComp) : 1;
    let spanExtreme = { value: 0, x: globalOffset };

    values.forEach((delta, k) => {
      const xLocal = k / SPAN_SEGMENTS * L;
      const xGlobal = globalOffset + xLocal;
      const value = delta * factor;
      points.push({ spanIdx: i, x_local: xLocal, x_global: xGlobal, value });
      if (value > maxPositive.value) maxPositive = { value, x: xGlobal };
      if (value < maxNegative.value) maxNegative = { value, x: xGlobal };
      if (Math.abs(value) > Math.abs(spanExtreme.value)) spanExtreme = { value, x: xGlobal };
    });

    perSpan.push(spanExtreme);
    globalOffset += L;
  });

  return {
    method, stage, points, maxPositive, maxNegative, perSpan,
    reinforcement: state.reinforcement,
    iterations: state.iterations,
    converged: state.converged
  };
}

function deflectionAtGlobalX(globalX, diagram) {
  const { spanIdx, xLocal } = getSpanAtGlobalX(globalX);
  const position = xLocal / spanLengths[spanIdx] * SPAN_SEGMENTS;
  const k = Math.min(SPAN_SEGMENTS - 1, Math.max(0, Math.floor(position)));
  const first = spanIdx * (SPAN_SEGMENTS + 1) + k;
  const [p0, p1] = [diagram.points[first], diagram.points[first + 1]];
  return p0.value + (p1.value - p0.value) * (position - k);
}
