// ═══════════════════════════════════════════════════════════════════════════
// DMF/DEC-v24 · RENDER — Geração SVG, Barra de Resultados e Tooltip
//
// Dependências de estado (globais de DMF_DEC-v24-ui.js):
//   nSpans, spanLengths, liveDistLoads, pointLoads, supportTypes,
//   unit, diagramMode, showLoads, loadProfile,
//   sectionWidths, sectionHeights, fck,
//   deflectionMethod, compareDeflectionMethods, deflectionMethodLabel,
//   SVG_W, SVG_PAD_LEFT, SVG_PAD_RIGHT, LOAD_RENDER_SCALE
//   toKN(), fromKN(), forceUnit(), momentUnit(), distUnit(),
//   deflectionUnit(), formatDeflectionCm(),
//   supportName(), spanName(), segmentName()
//
// Dependências de engine (DMF_DEC-v24-engine.js):
//   solveThreeMomentEquation(), computeReactions(),
//   computeCantileverMForCase(), momentAtX(), shearAtX(),
//   buildDeflectionDiagram(), deflectionAtGlobalX(), getDistSegments(),
//   getTotalPointLoad()
// ═══════════════════════════════════════════════════════════════════════════

function getDeflectionMethodRenderConfig(method) {
  if (method === 'gross') {
    return { label: 'Imediata', color: cssVar('--green') };
  }
  if (method === 'bischoff') {
    return { label: 'Bischoff', color: cssVar('--blue') };
  }
  return { label: 'Branson', color: cssVar('--accent') };
}

// ───────────────────────────────────────────────────────────────────────────
// PERFIS DE RENDERIZAÇÃO DE CARGAS
// Controla altura e espessura dos símbolos de carga em função da magnitude.
// ───────────────────────────────────────────────────────────────────────────
const LOAD_PROFILE_SETTINGS = {
  soft: {
    exponent: 0.42, pointEqFactor: 1.35,
    distBase: 24,  distExtra: 24,  pointBase: 30,  pointExtra: 34,
    distStemBase: 1.0,  distStemExtra: 0.65, distTopBase: 1.1,  distTopExtra: 0.75,
    distHeadBase: 2.2,  distHeadExtra: 1.2,
    pointStemBase: 1.6, pointStemExtra: 1.1, pointHeadBase: 3.8, pointHeadExtra: 1.6
  },
  medium: {
    exponent: 0.55, pointEqFactor: 1.0,
    distBase: 26,  distExtra: 30,  pointBase: 34,  pointExtra: 42,
    distStemBase: 1.1,  distStemExtra: 0.9,  distTopBase: 1.3,  distTopExtra: 1.0,
    distHeadBase: 2.4,  distHeadExtra: 1.6,
    pointStemBase: 1.9, pointStemExtra: 1.6, pointHeadBase: 4.2, pointHeadExtra: 2.2
  },
  engineering: {
    exponent: 0.72, pointEqFactor: 0.8,
    distBase: 24,  distExtra: 40,  pointBase: 30,  pointExtra: 62,
    distStemBase: 1.15, distStemExtra: 1.4,  distTopBase: 1.35, distTopExtra: 1.5,
    distHeadBase: 2.5,  distHeadExtra: 2.1,
    pointStemBase: 2.0, pointStemExtra: 2.4, pointHeadBase: 4.3, pointHeadExtra: 3.3
  }
};

// Lê uma variável CSS computada do body
function cssVar(name) {
  return getComputedStyle(document.body).getPropertyValue(name).trim();
}

// ───────────────────────────────────────────────────────────────────────────
// HELPERS DE AMOSTRAGEM
// ───────────────────────────────────────────────────────────────────────────

// Posições amostrais de um vão, com os dois lados de cada carga pontual
// para que o cortante apareça como degrau vertical.
function _spanSamplePositions(spanIdx, segs) {
  const L = spanLengths[spanIdx];
  const eps = 1e-6;
  const xs = [];
  for (let j = 0; j <= segs; j++) xs.push((j / segs) * L);
  for (const pl of pointLoads) {
    if (pl.vao === spanIdx + 1 && pl.a > eps && pl.a < L - eps) xs.push(pl.a - eps, pl.a + eps);
  }
  return xs.sort((a, b) => a - b);
}

// Gera pontos amostrais do diagrama (momento ou cortante) em todos os vãos.
// Retorna { diagPts, maxVal, maxPosV, maxNegV }.
function _buildDiagramPoints(M, suppX, scale, valFn) {
  const nPts   = 300;
  const diagPts = [];
  let maxVal = 0, maxPosV = 0, maxNegV = 0;

  for (let i = 0; i < nSpans; i++) {
    const L_s  = spanLengths[i]; if (L_s <= 0) continue;
    const segs = Math.max(Math.round(nPts / nSpans), 40);

    for (const x of _spanSamplePositions(i, segs)) {
      const v = valFn(i, x, M);
      diagPts.push({ px: suppX[i] + x * scale, val: v, spanIdx: i, x_local: x });
      if (Math.abs(v) > maxVal) maxVal = Math.abs(v);
      if (v > maxPosV) maxPosV = v;
      if (v < maxNegV) maxNegV = v;
    }
  }

  return { diagPts, maxVal, maxPosV, maxNegV };
}

// Encontra os valores de pico (max positivo e negativo) em cada vão.
function _findSpanPeaks(M, valFn) {
  const spanPeaks = [];
  for (let i = 0; i < nSpans; i++) {
    let maxP = 0, maxN = 0, maxPx = 0, maxNx = 0;
    for (const x of _spanSamplePositions(i, 300)) {
      const v = valFn(i, x, M);
      if (v > maxP) { maxP = v; maxPx = x; }
      if (v < maxN) { maxN = v; maxNx = x; }
    }
    spanPeaks.push({ maxP, maxPx, maxN, maxNx });
  }
  return spanPeaks;
}

function _buildDeflectionPoints(suppX, scale, method, stage) {
  const deflectionData = buildDeflectionDiagram(method, stage);
  const cfg = getDeflectionMethodRenderConfig(method);
  const diagPts = deflectionData.points.map(p => ({
    px: suppX[p.spanIdx] + p.x_local * scale,
    val: p.value,
    spanIdx: p.spanIdx,
    x_local: p.x_local,
    x_global: p.x_global
  }));

  let maxVal = 0;
  let maxPosV = 0;
  let maxNegV = 0;
  for (const p of diagPts) {
    if (Math.abs(p.val) > maxVal) maxVal = Math.abs(p.val);
    if (p.val > maxPosV) maxPosV = p.val;
    if (p.val < maxNegV) maxNegV = p.val;
  }

  return { method, label: cfg.label, color: cfg.color, diagPts, maxVal, maxPosV, maxNegV, deflectionData };
}

// ───────────────────────────────────────────────────────────────────────────
// RENDERIZADORES SVG — cada função recebe o objeto `ctx` e retorna string SVG
// ───────────────────────────────────────────────────────────────────────────

// Grade e eixo Y com ticks e rótulos de valores
function _svgYAxis(ctx) {
  const { maxVal, valToY, pad, W, svgH, isShear, isDeflection,
          fontAxis, gridStrongColor, gridFaintColor, labelSoftColor } = ctx;
  if (maxVal <= 0) return '';

  let html = '';
  const nTicks = 5;
  for (let t = -nTicks; t <= nTicks; t++) {
    const rawVal  = (t / nTicks) * maxVal;
    const y       = valToY(isShear ? rawVal : -rawVal);
    if (y < 10 || y > svgH - 20) continue;

    const isZero = t === 0;
    html += `<line x1="${pad.left - 8}" y1="${y}" x2="${W - pad.right}" y2="${y}"
      stroke="${isZero ? gridStrongColor : gridFaintColor}"
      stroke-width="${isZero ? 1 : 0.45}"
      stroke-dasharray="${isZero ? '' : '4,4'}"/>`;

    const labelVal = isShear ? rawVal : -rawVal;
    const labelText = isDeflection
      ? formatDeflectionCm(labelVal)
      : fromKN(labelVal).toFixed(1);
    html += `<text x="${pad.left - 16}" y="${y + 3}" text-anchor="end"
      fill="${labelSoftColor}" font-size="${fontAxis}"
      font-family="JetBrains Mono">${labelText}</text>`;
  }
  return html;
}

// Preenchimento e contorno do diagrama, separados por sinal
function _svgDiagramPaths(ctx) {
  if (ctx.isDeflection && ctx.compareDeflectionMethods) {
    let html = '';
    for (const series of ctx.deflectionSeries) {
      for (let i = 0; i < nSpans; i++) {
        const pts = series.diagPts
          .filter(p => p.spanIdx === i)
          .sort((a, b) => a.x_local - b.x_local);
        for (let k = 0; k < pts.length - 1; k++) {
          const p1 = pts[k], p2 = pts[k + 1];
          html += `<line x1="${p1.px}" y1="${ctx.valToY(p1.val)}"
            x2="${p2.px}" y2="${ctx.valToY(p2.val)}"
            stroke="${series.color}" stroke-width="${series.method === deflectionMethod ? 2.2 : 1.6}"
            stroke-linecap="round" opacity="${series.method === deflectionMethod ? 1 : 0.85}"/>`;
        }
      }
    }
    return html;
  }

  const { diagPts, beamY, valToY, colPos, colNeg } = ctx;
  let html = '';

  for (let i = 0; i < nSpans; i++) {
    const pts = diagPts
      .filter(p => p.spanIdx === i)
      .sort((a, b) => a.x_local - b.x_local);
    if (pts.length < 2) continue;

    // Preenchimento positivo
    let posPath = `M ${pts[0].px} ${beamY}`;
    let hasPos  = false;
    for (const p of pts) {
      const cv = Math.max(0, p.val);
      posPath += ` L ${p.px} ${valToY(cv)}`;
      if (cv > 0.001) hasPos = true;
    }
    posPath += ` L ${pts[pts.length - 1].px} ${beamY} Z`;
    if (hasPos) html += `<path d="${posPath}" fill="${colPos}" opacity="0.12"/>`;

    // Preenchimento negativo
    let negPath = `M ${pts[0].px} ${beamY}`;
    let hasNeg  = false;
    for (const p of pts) {
      const cv = Math.min(0, p.val);
      negPath += ` L ${p.px} ${valToY(cv)}`;
      if (cv < -0.001) hasNeg = true;
    }
    negPath += ` L ${pts[pts.length - 1].px} ${beamY} Z`;
    if (hasNeg) html += `<path d="${negPath}" fill="${colNeg}" opacity="0.12"/>`;

    // Contorno colorido por sinal
    for (let k = 0; k < pts.length - 1; k++) {
      const p1 = pts[k], p2 = pts[k + 1];
      const avg = (p1.val + p2.val) / 2;
      html += `<line x1="${p1.px}" y1="${valToY(p1.val)}"
        x2="${p2.px}" y2="${valToY(p2.val)}"
        stroke="${avg >= 0 ? colPos : colNeg}" stroke-width="1.8"/>`;
    }
  }

  return html;
}

// Linha da viga
function _svgBeamLine(ctx) {
  const { suppX, beamY, beamLineColor } = ctx;
  return `<line x1="${suppX[0]}" y1="${beamY}" x2="${suppX[nSpans]}" y2="${beamY}"
    stroke="${beamLineColor}" stroke-width="1.8"/>`;
}

// Setas de carga distribuída
function _svgDistLoads(ctx) {
  const { suppX, scale, beamY, profileCfg, accentColor,
          loadStrength, loadHeightFromMetric } = ctx;
  let html = '';

  const segments = suppX.slice(0, nSpans).flatMap((x0, i) => getDistSegments(i).map(seg => ({ ...seg, x0 })));
  for (const { x0, w, ...seg } of segments) {
    if (w === 0) continue;

    const x1     = x0 + seg.x1 * scale, x2 = x0 + seg.x2 * scale;
    const metric = Math.max(0, toKN(w));
    const str    = loadStrength(metric);
    const arrowH = loadHeightFromMetric(metric, profileCfg.distBase, profileCfg.distExtra);
    const y0     = beamY - arrowH;

    const stemW  = (profileCfg.distStemBase + profileCfg.distStemExtra * str) * LOAD_RENDER_SCALE;
    const topW   = (profileCfg.distTopBase  + profileCfg.distTopExtra  * str) * LOAD_RENDER_SCALE;
    const headH  = (profileCfg.distHeadBase + profileCfg.distHeadExtra * str) * LOAD_RENDER_SCALE;
    const headTop = beamY - (6 + 1.8 * str) * LOAD_RENDER_SCALE;

    // Linha de topo
    html += `<line x1="${x1}" y1="${y0}" x2="${x2}" y2="${y0}"
      stroke="${accentColor}" stroke-width="${topW}" stroke-opacity="0.58"/>`;

    // Hastes e cabeças de seta
    const nMarks = Math.max(Math.round((x2 - x1) / 12), 4);
    for (let j = 0; j <= nMarks; j++) {
      const xm = x1 + (j / nMarks) * (x2 - x1);
      html += `<line x1="${xm}" y1="${y0}" x2="${xm}" y2="${beamY - 3}"
        stroke="${accentColor}" stroke-width="${stemW}" stroke-opacity="0.46"/>`;
      html += `<polygon points="${xm - headH},${headTop} ${xm + headH},${headTop} ${xm},${beamY - 3}"
        fill="${accentColor}" fill-opacity="0.46"/>`;
    }
  }

  return html;
}

// Rótulos das cargas; se algum se sobrepõe, todos viram códigos com tabela abaixo da viga
function _buildLoadLabels(ctx) {
  const { suppX, scale, beamY, profileCfg, accentColor, pointLoadColor, loadHeightFromMetric, pointLref } = ctx;
  const labels = [];

  for (let i = 0; i < nSpans; i++) {
    getDistSegments(i).forEach(({ x1, x2, g, q, w }, k, all) => {
      if (w === 0) return;
      const parts = [g > 0 && 'g', q > 0 && 'q', includeSelfWeight && 'pp'].filter(Boolean);
      labels.push({
        spanIdx: i, x: suppX[i] + (x1 + x2) / 2 * scale, position: (x1 + x2) / 2,
        y: beamY - loadHeightFromMetric(toKN(w), profileCfg.distBase, profileCfg.distExtra),
        width: 76, color: accentColor, textColor: '#000',
        code: all.length > 1 ? segmentName(i, k) : spanName(i),
        text: `${parts.join('+')}=${w.toFixed(includeSelfWeight ? 2 : 1)} ${distUnit()}`
      });
    });
  }
  pointLoads.forEach((pl, index) => {
    const P = getTotalPointLoad(pl);
    labels.push({
      spanIdx: pl.vao - 1, x: suppX[pl.vao - 1] + pl.a * scale, position: pl.a,
      y: beamY - loadHeightFromMetric(toKN(P) / pointLref, profileCfg.pointBase, profileCfg.pointExtra),
      width: 64, color: pointLoadColor, textColor: '#fff',
      code: `P${index + 1}`, text: `P = ${P.toFixed(1)} ${forceUnit()}`
    });
  });

  const useCodes = labels.some((l1, i) => labels.slice(i + 1).some(l2 => (
    Math.abs(l1.x - l2.x) < (l1.width + l2.width) / 2 && Math.abs(l1.y - l2.y) < 12
  )));
  return { labels, useCodes };
}

function _svgLoadLabels({ fontLoad }, { labels, useCodes }) {
  return labels.map(({ x, y, width, color, textColor, code, text }) => {
    const w = useCodes ? 21 : width;
    return `<rect x="${x - w / 2}" y="${y - 15}" width="${w}" height="12" rx="3"
      fill="${color}" fill-opacity="${useCodes ? 0.8 : 0.6}"/>
      <text x="${x}" y="${y - 6}" text-anchor="middle" fill="${textColor}" font-size="${fontLoad}"
        font-weight="700" font-family="JetBrains Mono">${useCodes ? code : text}</text>`;
  }).join('');
}

function updateLoadTable({ labels, useCodes }) {
  const table = document.getElementById('load-table');
  table.innerHTML = !useCodes ? '' : spanLengths.slice(0, nSpans).map((_, i) => {
    const rows = labels.filter(l => l.spanIdx === i).sort((l1, l2) => l1.position - l2.position);
    return `<table><caption>Vão ${spanName(i)}</caption>${rows.map(l => `
      <tr><th style="color:${l.color}">${l.code}</th><td>${l.text.replace('P = ', '')}</td></tr>`).join('')}</table>`;
  }).join('');
}

// Setas de carga pontual
function _svgPointLoads(ctx) {
  const { suppX, scale, beamY, profileCfg, pointLoadColor,
          loadStrength, loadHeightFromMetric, pointLref } = ctx;
  let html = '';

  for (const pl of pointLoads) {
    if (pl.vao < 1 || pl.vao > nSpans) continue;

    const si     = pl.vao - 1;
    const px     = suppX[si] + pl.a * scale;
    const metric = Math.max(0, toKN(getTotalPointLoad(pl)) / pointLref);
    const str    = loadStrength(metric);
    const arrowH = loadHeightFromMetric(metric, profileCfg.pointBase, profileCfg.pointExtra);
    const y0     = beamY - arrowH;

    const stemW  = (profileCfg.pointStemBase + profileCfg.pointStemExtra * str) * LOAD_RENDER_SCALE;
    const headH  = (profileCfg.pointHeadBase + profileCfg.pointHeadExtra * str) * LOAD_RENDER_SCALE;
    const headTop = beamY - (6 + 2.0 * str) * LOAD_RENDER_SCALE;

    html += `<line x1="${px}" y1="${y0}" x2="${px}" y2="${beamY - 3}"
      stroke="${pointLoadColor}" stroke-width="${stemW}" stroke-opacity="0.52"/>`;
    html += `<polygon points="${px - headH},${headTop} ${px + headH},${headTop} ${px},${beamY - 2}"
      fill="${pointLoadColor}" fill-opacity="0.52"/>`;
  }

  return html;
}

// Símbolos de apoio e rótulos de reação
function _svgSupports(ctx) {
  const { suppX, beamY, R, M,
          beamLineColor, freeEndColor,
          fontSupport, fontReaction, labelDimColor } = ctx;
  let html = '';

  for (let i = 0; i <= nSpans; i++) {
    const x      = suppX[i];
    const isEnd  = (i === 0 || i === nSpans);
    const isLibreEnd = isEnd && (
      (i === 0      && supportTypes[0] === 'livre') ||
      (i === nSpans && supportTypes[1] === 'livre')
    );
    const isFixedEnd = isEnd && !isLibreEnd && (
      (i === 0      && supportTypes[0] === 'fixed') ||
      (i === nSpans && supportTypes[1] === 'fixed')
    );

    if (isLibreEnd) {
      html += `<circle cx="${x}" cy="${beamY}" r="3.2"
        fill="none" stroke="${freeEndColor}" stroke-width="1.8"/>`;
      html += `<text x="${x}" y="${beamY + 13}" text-anchor="middle"
        fill="${freeEndColor}" font-size="${fontSupport}"
        font-family="JetBrains Mono" font-style="italic">livre</text>`;

    } else if (isFixedEnd) {
      const side = i === 0 ? -1 : 1;
      html += `<line x1="${x}" y1="${beamY - 9}" x2="${x}" y2="${beamY + 13}"
        stroke="${beamLineColor}" stroke-width="2.2"/>`;
      for (let h = -9; h <= 9; h += 4)
        html += `<line x1="${x}" y1="${beamY + h}" x2="${x + side * (-5.2)}" y2="${beamY + h + 4}"
          stroke="${beamLineColor}" stroke-width="1.2"/>`;

    } else {
      html += `<polygon points="${x - 6.5},${beamY + 13} ${x + 6.5},${beamY + 13} ${x},${beamY}"
        fill="none" stroke="${beamLineColor}" stroke-width="1.8"/>`;
      html += `<line x1="${x - 8.5}" y1="${beamY + 14}" x2="${x + 8.5}" y2="${beamY + 14}"
        stroke="${beamLineColor}" stroke-width="1.2"/>`;
    }

    const labelY = isLibreEnd ? beamY + 20 : beamY + 25;
    html += `<text x="${x}" y="${labelY}" text-anchor="middle"
      fill="${isLibreEnd ? '#00e08a' : '#6b7b8f'}"
      font-size="${fontSupport}" font-family="JetBrains Mono">${supportName(i)}</text>`;

    if (!isLibreEnd && Math.abs(R[i]) > 0.001) {
      html += `<text x="${x}" y="${labelY + 10}" text-anchor="middle"
        fill="${labelDimColor}" font-size="${fontReaction}"
        font-family="JetBrains Mono">${fromKN(R[i]).toFixed(2)} ${forceUnit()}</text>`;
    }
  }

  return html;
}

// Rótulos dos comprimentos de vão
function _svgSpanLabels(ctx) {
  const { suppX, beamY, labelMutedColor, fontSpan } = ctx;
  let html = '';
  for (let i = 0; i < nSpans; i++) {
    const cx = (suppX[i] + suppX[i + 1]) / 2;
    html += `<text x="${cx}" y="${beamY + 8}" dominant-baseline="hanging" text-anchor="middle"
      fill="${labelMutedColor}" font-size="${fontSpan}"
      font-family="JetBrains Mono">L${spanName(i)} = ${spanLengths[i].toFixed(1)} m</text>`;
  }
  return html;
}

function _svgSectionLabels(ctx) {
  const { suppX, beamY, labelSoftColor, fontSection, sectionWidths, sectionHeights } = ctx;
  let html = '';

  for (let i = 0; i < nSpans; i++) {
    const cx = (suppX[i] + suppX[i + 1]) / 2;
    const b = sectionWidths[i] || 0;
    const h = sectionHeights[i] || 0;
    html += `<text x="${cx}" y="${beamY + 15}" dominant-baseline="hanging" text-anchor="middle"
      fill="${labelSoftColor}" font-size="${fontSection}"
      font-family="JetBrains Mono">${Math.round(b * 100)}×${Math.round(h * 100)} cm</text>`;
  }

  return html;
}

// Rótulos e pontos de valores de pico
function _svgPeakLabels(ctx) {
  const { M, suppX, scale, spanPeaks, valToY, colPos, colNeg, fontPeak, isDeflection, deflectionData } = ctx;
  let html = '';

  if (isDeflection) {
    if (ctx.compareDeflectionMethods) {
      for (const series of ctx.deflectionSeries) {
        const peak = series.deflectionData.maxPositive;
        if (!peak || Math.abs(peak.value) < 1e-6) continue;
        let spanIdx = 0;
        let localOffset = 0;
        for (let i = 0; i < nSpans; i++) {
          const nextOffset = localOffset + spanLengths[i];
          if (peak.x <= nextOffset + 1e-9 || i === nSpans - 1) {
            spanIdx = i;
            break;
          }
          localOffset = nextOffset;
        }
        const localX = peak.x - localOffset;
        const px = suppX[spanIdx] + localX * scale;
        const y = valToY(peak.value);
        html += `<circle cx="${px}" cy="${y}" r="3" fill="${series.color}"/>`;
        html += `<text x="${px}" y="${y + 14}" text-anchor="middle"
          fill="${series.color}" font-size="${fontPeak}" font-weight="700"
          font-family="JetBrains Mono">${series.label} ${formatDeflectionCm(peak.value)}</text>`;
      }
      return html;
    }

    for (let i = 0; i < nSpans; i++) {
      const peak = deflectionData.perSpan[i];
      if (!peak || Math.abs(peak.value) < 1e-6) continue;
      const localX = peak.x - (i === 0 ? 0 : spanLengths.slice(0, i).reduce((s, L) => s + L, 0));
      const px = suppX[i] + localX * scale;
      const y = valToY(peak.value);
      const col = peak.value >= 0 ? colPos : colNeg;
      html += `<circle cx="${px}" cy="${y}" r="3" fill="${col}"/>`;
      html += `<text x="${px}" y="${peak.value >= 0 ? y + 14 : y - 8}" text-anchor="middle"
        fill="${col}" font-size="${fontPeak}" font-weight="700"
        font-family="JetBrains Mono">${formatDeflectionCm(peak.value)}</text>`;
    }
  } else if (diagramMode === 'moment') {
    // Momentos nos apoios
    for (let i = 0; i <= nSpans; i++) {
      const mv = M[i]; if (Math.abs(mv) < 0.01) continue;
      const x  = suppX[i], y = valToY(mv);
      const col = mv < 0 ? colNeg : colPos;
      html += `<circle cx="${x}" cy="${y}" r="3" fill="${col}"/>`;
      html += `<text x="${x}" y="${mv < 0 ? y - 10 : y + 14}" text-anchor="middle"
        fill="${col}" font-size="${fontPeak}" font-weight="700"
        font-family="JetBrains Mono">${fromKN(mv).toFixed(2)}</text>`;
    }
    // Momento máximo positivo por vão
    for (let i = 0; i < nSpans; i++) {
      if (spanPeaks[i].maxP > 0.01) {
        const px = suppX[i] + spanPeaks[i].maxPx * scale;
        const y  = valToY(spanPeaks[i].maxP);
        html += `<circle cx="${px}" cy="${y}" r="3" fill="${colPos}"/>`;
        html += `<text x="${px}" y="${y + 14}" text-anchor="middle"
          fill="${colPos}" font-size="${fontPeak}" font-weight="700"
          font-family="JetBrains Mono">${fromKN(spanPeaks[i].maxP).toFixed(2)}</text>`;
      }
    }

  } else {
    // Cortante: pico positivo e negativo por vão
    for (let i = 0; i < nSpans; i++) {
      if (spanPeaks[i].maxP > 0.01) {
        const px = suppX[i] + spanPeaks[i].maxPx * scale;
        const y  = valToY(spanPeaks[i].maxP);
        html += `<circle cx="${px}" cy="${y}" r="3" fill="${colPos}"/>`;
        html += `<text x="${px}" y="${y - 8}" text-anchor="middle"
          fill="${colPos}" font-size="${fontPeak}" font-weight="700"
          font-family="JetBrains Mono">${fromKN(spanPeaks[i].maxP).toFixed(2)}</text>`;
      }
      if (spanPeaks[i].maxN < -0.01) {
        const px = suppX[i] + spanPeaks[i].maxNx * scale;
        const y  = valToY(spanPeaks[i].maxN);
        html += `<circle cx="${px}" cy="${y}" r="3" fill="${colNeg}"/>`;
        html += `<text x="${px}" y="${y + 14}" text-anchor="middle"
          fill="${colNeg}" font-size="${fontPeak}" font-weight="700"
          font-family="JetBrains Mono">${fromKN(spanPeaks[i].maxN).toFixed(2)}</text>`;
      }
    }
  }

  return html;
}

// ───────────────────────────────────────────────────────────────────────────
// DRAW — Orquestra toda a geração SVG
// ───────────────────────────────────────────────────────────────────────────
function draw() {
  const M   = solveThreeMomentEquation();
  const R   = computeReactions(M);
  const svg = document.getElementById('beam-svg');

  const totalLen = spanLengths.slice(0, nSpans).reduce((s, l) => s + l, 0);
  if (totalLen <= 0) { svg.innerHTML = ''; return; }

  // ── Geometria base ──
  const W   = SVG_W;
  const pad = { left: SVG_PAD_LEFT, right: SVG_PAD_RIGHT };
  const drawW = W - pad.left - pad.right;
  const scale = drawW / totalLen;

  const suppX = [pad.left];
  for (let i = 0; i < nSpans; i++) suppX.push(suppX[i] + spanLengths[i] * scale);

  // ── Cores do tema ──
  const beamLineColor   = cssVar('--beam-line');
  const gridStrongColor = cssVar('--grid-strong');
  const gridFaintColor  = cssVar('--grid-faint');
  const labelSoftColor  = cssVar('--label-soft');
  const labelMutedColor = cssVar('--label-muted');
  const labelDimColor   = cssVar('--label-dim');
  const accentColor     = cssVar('--accent');
  const pointLoadColor  = cssVar('--pink');
  const freeEndColor    = cssVar('--green');
  const isShear = diagramMode === 'shear';
  const isDeflection = diagramMode === 'deflection';
  const colPos  = isDeflection ? cssVar('--green') : isShear ? cssVar('--purple') : cssVar('--cyan');
  const colNeg  = isDeflection ? cssVar('--blue')  : isShear ? cssVar('--orange') : cssVar('--red');

  // ── Tamanhos de fonte SVG ──
  const fontAxis     = 6;
  const fontLoad     = 6.4;
  const fontSupport  = 6.1;
  const fontReaction = 5.5;
  const fontSpan     = 5.7;
  const fontSection  = 4.9;
  const fontPeak     = 7.0;

  // ── Pontos amostrais e picos ──
  let diagPts, maxVal, maxPosV, maxNegV, spanPeaks, deflectionData = null, deflectionSeries = [];
  if (isDeflection) {
    const methods = deflectionStage === 'immediate'
      ? ['gross']
      : compareDeflectionMethods ? ['gross', 'branson', 'bischoff'] : [deflectionMethod];
    deflectionSeries = methods.map(method => _buildDeflectionPoints(suppX, scale, method, deflectionStage));
    const activeSeries = deflectionSeries.find(series => series.method === (deflectionStage === 'immediate' ? 'gross' : deflectionMethod)) || deflectionSeries[0];
    diagPts = activeSeries.diagPts;
    deflectionData = activeSeries.deflectionData;
    maxVal = 0;
    maxPosV = 0;
    maxNegV = 0;
    for (const series of deflectionSeries) {
      maxVal = Math.max(maxVal, series.maxVal);
      maxPosV = Math.max(maxPosV, series.maxPosV);
      maxNegV = Math.min(maxNegV, series.maxNegV);
    }
    spanPeaks = [];
  } else {
    const valFn = isShear ? shearAtX : momentAtX;
    ({ diagPts, maxVal, maxPosV, maxNegV } = _buildDiagramPoints(M, suppX, scale, valFn));
    spanPeaks = _findSpanPeaks(M, valFn);
  }

  // ── Perfil de escala visual das cargas ──
  const profileCfg    = LOAD_PROFILE_SETTINGS[loadProfile] || LOAD_PROFILE_SETTINGS.engineering;
  const avgSpanLength = Math.max(totalLen / Math.max(nSpans, 1), 1);
  const pointLref     = Math.max(avgSpanLength * profileCfg.pointEqFactor, 0.25);

  const loadMetrics = [];
  const distMetrics = suppX.slice(0, nSpans).flatMap((_, i) => getDistSegments(i).map(seg => toKN(seg.w)));
  if (showLoads) {
    loadMetrics.push(...distMetrics.filter(w => w > 0));
    for (const pl of pointLoads) {
      if (getTotalPointLoad(pl) > 0) loadMetrics.push(toKN(getTotalPointLoad(pl)) / pointLref);
    }
  }
  const maxLoadMetric = loadMetrics.length ? Math.max(...loadMetrics) : 0;

  function loadStrength(metric) {
    if (metric <= 0 || maxLoadMetric <= 0) return 0;
    return Math.pow(metric / maxLoadMetric, profileCfg.exponent);
  }
  function loadHeightFromMetric(metric, baseH, extraH) {
    if (metric <= 0) return 0;
    return (baseH + extraH * loadStrength(metric)) * LOAD_RENDER_SCALE;
  }

  // ── Layout dinâmico ──
  const diagramH   = 80;
  const dScale     = maxVal > 0 ? diagramH / maxVal : 1;
  const negExtent  = Math.abs(maxNegV) * dScale;
  const posExtent  = maxPosV * dScale;
  const aboveExtent = isShear ? (maxPosV * dScale) : negExtent;

  let maxLoadArrowH = 0;
  if (showLoads) {
    for (const w of distMetrics) {
      const h = loadHeightFromMetric(w, profileCfg.distBase, profileCfg.distExtra);
      maxLoadArrowH = Math.max(maxLoadArrowH, h);
    }
    for (const pl of pointLoads) {
      const h = loadHeightFromMetric(Math.max(0, toKN(getTotalPointLoad(pl)) / pointLref), profileCfg.pointBase, profileCfg.pointExtra);
      maxLoadArrowH = Math.max(maxLoadArrowH, h);
    }
  }

  const loadLabelH  = 12;
  const spaceAbove  = Math.max(loadLabelH + maxLoadArrowH + 8, aboveExtent + maxLoadArrowH + loadLabelH + 8);
  const beamY       = spaceAbove;
  const belowExtent = isShear ? (Math.abs(maxNegV) * dScale) : posExtent;
  const belowBeam   = Math.max(42, belowExtent + 14) + 28;
  const svgH        = beamY + belowBeam;

  svg.setAttribute('viewBox', `0 0 ${W} ${svgH}`);

  // Converte valor do diagrama para coordenada Y no SVG
  function valToY(v) {
    return isShear ? (beamY - v * dScale) : (beamY + v * dScale);
  }

  // ── Objeto de contexto para os renderizadores ──
  const ctx = {
    M, R, suppX, scale, beamY, svgH, W, pad,
    valToY, diagPts, spanPeaks, isShear, isDeflection, maxVal, dScale, deflectionData, deflectionSeries,
    compareDeflectionMethods,
    profileCfg, loadStrength, loadHeightFromMetric, pointLref,
    sectionWidths, sectionHeights, fck,
    colPos, colNeg,
    beamLineColor, gridStrongColor, gridFaintColor,
    labelSoftColor, labelMutedColor, labelDimColor,
    accentColor, pointLoadColor, freeEndColor,
    fontAxis, fontLoad, fontSupport, fontReaction, fontSpan, fontSection, fontPeak
  };

  // ── Monta o SVG ──
  const loadLabels = showLoads ? _buildLoadLabels(ctx) : { labels: [], useCodes: false };
  let html = '<defs></defs>';
  html += _svgYAxis(ctx);
  html += _svgDiagramPaths(ctx);
  html += _svgBeamLine(ctx);
  if (showLoads) {
    html += _svgDistLoads(ctx);
    html += _svgPointLoads(ctx);
    html += _svgLoadLabels(ctx, loadLabels);
  }
  html += _svgSupports(ctx);
  html += _svgSpanLabels(ctx);
  html += _svgSectionLabels(ctx);
  html += _svgPeakLabels(ctx);

  svg.innerHTML = html;
  updateLoadTable(loadLabels);
  updateResults(M, R, spanPeaks, isDeflection ? { selected: deflectionData, series: deflectionSeries } : null);
}

// ───────────────────────────────────────────────────────────────────────────
// BARRA DE RESULTADOS
// ───────────────────────────────────────────────────────────────────────────
function updateResults(M, R, spanPeaks, deflectionPayload = null) {
  const bar = document.getElementById('results-bar');
  let html  = '';

  if (diagramMode === 'moment') {
    // Momentos nos apoios
    for (let i = 0; i <= nSpans; i++) {
      const mv  = fromKN(M[i]);
      const cls = mv < -0.01 ? 'neg' : mv > 0.01 ? 'pos' : '';
      html += `<div class="result-item">
        <span class="result-label">M<sub>${supportName(i)}</sub></span>
        <span class="result-value ${cls}">${mv.toFixed(2)} ${momentUnit()}</span>
      </div>`;
    }
    html += `<div style="width:1px;background:var(--border);margin:0 4px"></div>`;
    // Momentos máximos positivos por vão
    for (let i = 0; i < nSpans; i++) {
      const maxV = spanPeaks[i].maxP;
      html += `<div class="result-item">
        <span class="result-label">máx M<sub>${spanName(i)}</sub></span>
        <span class="result-value pos">${fromKN(maxV).toFixed(2)} ${momentUnit()}</span>
      </div>`;
    }

  } else if (diagramMode === 'shear') {
    // Reações
    for (let i = 0; i <= nSpans; i++) {
      html += `<div class="result-item">
        <span class="result-label">R<sub>${supportName(i)}</sub></span>
        <span class="result-value shear">${fromKN(R[i]).toFixed(2)} ${forceUnit()}</span>
      </div>`;
    }
    html += `<div style="width:1px;background:var(--border);margin:0 4px"></div>`;
    // Cortante máximo absoluto por vão
    for (let i = 0; i < nSpans; i++) {
      const maxV = Math.max(spanPeaks[i].maxP, -spanPeaks[i].maxN);
      html += `<div class="result-item">
        <span class="result-label">máx |V<sub>${spanName(i)}</sub>|</span>
        <span class="result-value shear">${fromKN(maxV).toFixed(2)} ${forceUnit()}</span>
      </div>`;
    }
  } else if (deflectionPayload?.selected) {
    const selected = deflectionPayload.selected;
    if (deflectionStage === 'final' && compareDeflectionMethods && deflectionPayload.series?.length) {
      for (const series of deflectionPayload.series) {
        html += `<div class="result-item">
      <span class="result-label">${series.label}</span>
          <span class="result-value deflection" style="color:${series.color}">
            ${formatDeflectionCm(series.deflectionData.maxPositive.value)} ${deflectionUnit()}</span>
        </div>`;
      }
      html += `<div style="width:1px;background:var(--border);margin:0 4px"></div>`;
    }

    html += `<div class="result-item">
      <span class="result-label">δ<sub>${deflectionStage === 'final' ? 'final' : 'i'},máx</sub>${deflectionStage === 'final' ? ' ' + deflectionMethodLabel(deflectionMethod) : ''}</span>
      <span class="result-value deflection">${formatDeflectionCm(selected.maxPositive.value)} ${deflectionUnit()}</span>
    </div>`;
    html += `<div class="result-item">
      <span class="result-label">x(δ<sub>máx</sub>)</span>
      <span class="result-value deflection">${selected.maxPositive.x.toFixed(2)} m</span>
    </div>`;
    html += `<div style="width:1px;background:var(--border);margin:0 4px"></div>`;
    for (let i = 0; i < nSpans; i++) {
      const peak = selected.perSpan[i];
      html += `<div class="result-item">
        <span class="result-label">máx δ<sub>${spanName(i)}</sub></span>
        <span class="result-value deflection">${formatDeflectionCm(peak.value)} ${deflectionUnit()}</span>
      </div>`;
    }
  }

  html += `<div style="width:1px;background:var(--border);margin:0 4px"></div>
    <div class="result-item">
      <span class="result-label">Carga</span>
      <span class="result-value">${diagramMode === 'deflection' ? `g + ${quasiPermanentFactor}·q` : 'g + q'}</span>
    </div>
    <div class="result-item">
      <span class="result-label">Peso próprio</span>
      <span class="result-value">${includeSelfWeight ? 'incluído' : 'não incluído'}</span>
    </div>`;

  const deflection = deflectionPayload?.selected;
  if (deflection && !deflection.converged) {
    html += `<div class="result-item warn-text">O cálculo da flecha não convergiu: não use este valor.</div>`;
  }
  if (deflection && deflectionStage === 'final') {
    deflection.reinforcement.forEach((steel, i) => {
      if (steel.insufficient) html += `<div class="result-item warn-text">Vão ${spanName(i)}: seção insuficiente para a carga</div>`;
    });
  }

  bar.innerHTML = html;
}

// ───────────────────────────────────────────────────────────────────────────
// TOOLTIP INTERATIVO (hover sobre o diagrama)
// ───────────────────────────────────────────────────────────────────────────
(function () {
  const area = document.getElementById('diagram-area');
  let tooltip = null;

  function removeTooltip() {
    if (tooltip) { tooltip.remove(); tooltip = null; }
  }

  area.addEventListener('mousemove', (e) => {
    if (e.target.closest('#load-table')) { removeTooltip(); return; }
    const svg    = document.getElementById('beam-svg');
    const rect   = svg.getBoundingClientRect();
    const px     = (e.clientX - rect.left) * (SVG_W / rect.width);
    const totalLen = spanLengths.slice(0, nSpans).reduce((s, l) => s + l, 0);
    if (totalLen <= 0) return;

    const sc     = (SVG_W - SVG_PAD_LEFT - SVG_PAD_RIGHT) / totalLen;
    const suppX  = [SVG_PAD_LEFT];
    for (let i = 0; i < nSpans; i++) suppX.push(suppX[i] + spanLengths[i] * sc);

    let si = -1;
    for (let i = 0; i < nSpans; i++) {
      if (px >= suppX[i] && px <= suppX[i + 1]) { si = i; break; }
    }
    if (si < 0) { removeTooltip(); return; }

    const xL   = (px - suppX[si]) / sc;
    const xG   = spanLengths.slice(0, si).reduce((s, L) => s + L, 0) + xL;

    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.className = 'tooltip-box';
      area.appendChild(tooltip);
    }

    if (diagramMode === 'deflection') {
      const methods = deflectionStage === 'immediate'
        ? ['gross']
        : compareDeflectionMethods ? ['gross', 'branson', 'bischoff'] : [deflectionMethod];
      const rows = methods.map(method => {
        const cfg = getDeflectionMethodRenderConfig(method);
        const delta = deflectionAtGlobalX(xG, buildDeflectionDiagram(method, deflectionStage));
        return `<div><span class="tt-label">${cfg.label} = </span>
              <span class="tt-value" style="color:${cfg.color}">
                ${formatDeflectionCm(delta)} ${deflectionUnit()}</span></div>`;
      }).join('');
      tooltip.innerHTML =
        `<div class="tt-label">Vão ${spanName(si)} · x = ${xL.toFixed(2)} m</div>${rows}`;
    } else {
      const Msol = solveThreeMomentEquation();
      const mx   = momentAtX(si, xL, Msol);
      const vx   = shearAtX(si, xL, Msol);
      tooltip.innerHTML =
        `<div class="tt-label">Vão ${spanName(si)} · x = ${xL.toFixed(2)} m</div>
         <div><span class="tt-label">M = </span>
              <span class="tt-value" style="color:${mx >= 0 ? cssVar('--cyan') : cssVar('--red')}">
                ${fromKN(mx).toFixed(2)} ${momentUnit()}</span></div>
         <div><span class="tt-label">V = </span>
              <span class="tt-value" style="color:${vx >= 0 ? cssVar('--purple') : cssVar('--orange')}">
                ${fromKN(vx).toFixed(2)} ${forceUnit()}</span></div>`;
    }

    const areaRect = area.getBoundingClientRect();
    tooltip.style.left = (e.clientX - areaRect.left + 15) + 'px';
    tooltip.style.top  = (e.clientY - areaRect.top  - 20) + 'px';
  });

  area.addEventListener('mouseleave', removeTooltip);
})();
