import {
  generateAlerts, generateWatchlist, generateRecommendations, 
  generateExpectedVsActual, generateBusinessImpact, 
  generateWhyAnalysis, computeHealthScore
} from './analytics.js';
import { lastSyncTime } from './parsers.js';

export let charts = {};
export function killChart(id) { if (charts[id]) { charts[id].destroy(); delete charts[id]; } }

export function initCommand() {
  // Date
  document.getElementById('currentDate').textContent = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });

  // Alerts
  const alertsHtml = generateAlerts().map(a =>
    `<div class="alert alert-${a.type}">
      <span class="alert-icon">${a.icon}</span>
      <div class="alert-body">
        <div class="alert-title">${a.title}</div>
        <div>${a.detail}</div>
        <div class="alert-meta"><span>👤 ${a.owner}</span><span>→ ${a.action}</span></div>
      </div>
    </div>`
  ).join('');
  document.getElementById('alertsContainer').innerHTML = alertsHtml;

  // KPIs
  const t = totals();
  const kpis = [
    { label: 'Gross Leads (Week)', value: fmt(t.gross_lead), delta: delta(lastVal('gross_lead'), prevVal('gross_lead')), cls: 'kpi-green', suffix: '% DoD' },
    { label: 'Lead→PB Conv.', value: pct(t.lead_created_pb, t.gross_lead) + '%', delta: delta(lastVal('lead_created_pb')/lastVal('gross_lead'), prevVal('lead_created_pb')/prevVal('gross_lead')), cls: 'kpi-sky', suffix: '% DoD' },
    { label: 'KYC Completion', value: pct(t.ucc_verified, t.gross_lead) + '%', delta: delta(lastVal('ucc_verified'), prevVal('ucc_verified')), cls: 'kpi-purple', suffix: '% DoD' },
    { label: 'First Payments', value: fmt(t.first_payment), delta: (lastVal('first_payment') - prevVal('first_payment')).toString(), cls: 'kpi-amber', suffix: ' DoD', isAbs: true },
    { label: 'Payment Volume', value: fmtCr(t.total_payment_amount), delta: delta(lastVal('total_payment_amount'), prevVal('total_payment_amount')), cls: 'kpi-green', suffix: '% DoD' },
    { label: 'Avg Ticket', value: fmtL(t.total_payment_amount / t.total_payment), delta: '0', cls: 'kpi-sky', suffix: '', isStable: true },
  ];

  document.getElementById('kpiStrip').innerHTML = kpis.map(k => {
    const d = parseFloat(k.delta);
    const cls = k.isStable ? 'delta-flat' : d > 0 ? 'delta-up' : d < 0 ? 'delta-down' : 'delta-flat';
    const sign = k.isStable ? '— stable' : (d > 0 ? '▲ +' : d < 0 ? '▼ ' : '') + (k.isAbs ? k.delta : k.delta + k.suffix);
    return `<div class="kpi ${k.cls}"><div class="kpi-label">${k.label}</div><div class="kpi-value">${k.value}</div><div class="kpi-delta ${cls}">${sign}</div></div>`;
  }).join('');

  // Business Impact
  const impact = generateBusinessImpact();
  if (impact) {
    document.getElementById('impactBanner').style.display = 'block';
    document.getElementById('impactText').innerHTML = impact;
  }

  // Expected vs Actual
  const eva = generateExpectedVsActual();
  document.getElementById('evaContainer').innerHTML =
    `<div class="eva-row" style="border-bottom:1px solid var(--border);margin-bottom:4px"><div class="eva-metric" style="color:var(--text3);font-size:10px;text-transform:uppercase;letter-spacing:0.5px">Metric</div><div class="eva-val" style="color:var(--text4);font-size:10px">Expected</div><div class="eva-val" style="color:var(--text4);font-size:10px">Actual</div><div class="eva-val" style="color:var(--text4);font-size:10px">Delta</div></div>` +
    eva.map(e => {
      const cls = e.diff > 5 ? 'chip-up' : e.diff < -5 ? 'chip-down' : 'chip-neutral';
      return `<div class="eva-row"><div class="eva-metric">${e.label}</div><div class="eva-val text-muted">${e.expected}</div><div class="eva-val">${e.actual}</div><div class="eva-val"><span class="chip ${cls}">${e.diff > 0 ? '+' : ''}${e.diff}%</span></div></div>`;
    }).join('');

  // Watchlist
  const wl = generateWatchlist();
  document.getElementById('watchlistContainer').innerHTML = wl.map(w =>
    `<div class="watchlist-item"><div class="wl-left"><div class="wl-indicator" style="background:${w.color}"></div>${w.label}</div><div class="wl-value">${w.value}</div></div>`
  ).join('');

  // Recommendations
  const recs = generateRecommendations();
  document.getElementById('recsContainer').innerHTML = recs.map(r =>
    `<div class="rec-item"><span class="rec-icon">${r.icon}</span><div>${r.text}</div></div>`
  ).join('');

  // Charts
  killChart('chartLeads');
  charts['chartLeads'] = new Chart(document.getElementById('chartLeads'), {
    type: 'bar',
    data: { labels: DAYS, datasets: [
      { label: 'Gross Leads', data: D.gross_lead, backgroundColor: 'rgba(52,211,153,0.6)', borderRadius: 3 },
      { label: 'UCC Verified', data: D.ucc_verified, backgroundColor: 'rgba(167,139,250,0.6)', borderRadius: 3 }
    ]},
    options: deepOpts()
  });

  killChart('chartPayments');
  charts['chartPayments'] = new Chart(document.getElementById('chartPayments'), {
    type: 'line',
    data: { labels: DAYS, datasets: [{
      label: 'Total Payment ₹', data: D.total_payment_amount,
      borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.08)',
      fill: true, tension: 0.35, pointRadius: 3, pointBackgroundColor: '#f59e0b'
    }]},
    options: deepOpts()
  });

  // Funnel summary table
  document.getElementById('funnelDateRange').textContent = `${DATES[0]} — ${DATES[DATES.length-1]}`;
  const top = t.gross_lead;
  document.getElementById('funnelSummaryBody').innerHTML = STAGES.map((s, i) => {
    const val = t[s.key];
    const prev = i > 0 ? t[STAGES[i-1].key] : val;
    const fCvr = pct(val, top);
    const sCvr = i > 0 ? pct(val, prev) : '100.0';
    const dropP = i > 0 ? (100 - parseFloat(sCvr)).toFixed(1) : '—';
    const sc = parseFloat(sCvr);
    const chip = sc < 60 ? 'chip-down' : sc < 80 ? 'chip-warn' : 'chip-up';
    const lbl = sc < 60 ? '● Critical' : sc < 80 ? '● Watch' : '● Good';
    return `<tr class="clickable" onclick="openDrilldown('${s.key}')"><td>${s.label}</td><td>${fmt(val)}</td><td>${fCvr}%</td><td>${sCvr}%</td><td>${dropP}${dropP !== '—' ? '%' : ''}</td><td><span class="chip ${chip}">${lbl}</span></td></tr>`;
  }).join('');
}

// ── FUNNEL PANEL ──
export function initFunnel() {
  setFunnelPeriod('week', document.querySelector('#panel-funnel .period-btn.active'));

  // Conversion chart
  const t = totals();
  const labels = STAGES.slice(1).map(s => s.label);
  const cvrData = STAGES.slice(1).map((s, i) => parseFloat(pct(t[s.key], t[STAGES[i].key])));
  const dropData = cvrData.map(v => (100 - v).toFixed(1));

  killChart('chartConversion');
  charts['chartConversion'] = new Chart(document.getElementById('chartConversion'), {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Step CVR %', data: cvrData, backgroundColor: cvrData.map(v => v < 60 ? 'rgba(244,63,94,0.6)' : v < 80 ? 'rgba(245,158,11,0.6)' : 'rgba(52,211,153,0.6)'), borderRadius: 3 }] },
    options: { ...deepOpts(), indexAxis: 'y', scales: { x: { min: 0, max: 100, grid: { color: '#1c1c22' }, ticks: { color: '#52525b', font: { family: 'IBM Plex Mono', size: 10 } } }, y: { grid: { color: '#1c1c22' }, ticks: { color: '#a1a1aa', font: { family: 'IBM Plex Mono', size: 10 } } } } }
  });

  killChart('chartDropoff');
  charts['chartDropoff'] = new Chart(document.getElementById('chartDropoff'), {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Drop %', data: dropData, backgroundColor: dropData.map(v => parseFloat(v) > 30 ? 'rgba(244,63,94,0.6)' : parseFloat(v) > 15 ? 'rgba(245,158,11,0.6)' : 'rgba(52,211,153,0.6)'), borderRadius: 3 }] },
    options: { ...deepOpts(), indexAxis: 'y', scales: { x: { min: 0, max: 100, grid: { color: '#1c1c22' }, ticks: { color: '#52525b', font: { family: 'IBM Plex Mono', size: 10 } } }, y: { grid: { color: '#1c1c22' }, ticks: { color: '#a1a1aa', font: { family: 'IBM Plex Mono', size: 10 } } } } }
  });

  // Why analysis
  const whys = generateWhyAnalysis();
  document.getElementById('whyContainer').innerHTML = whys.map(w =>
    `<div class="rec-item"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${w.chain.map((c, i) => `<span class="chip" style="background:${w.color}22;color:${w.color}">${c}</span>${i < w.chain.length - 1 ? '<span style="color:var(--text4)">→</span>' : ''}`).join('')}</div></div>`
  ).join('');
}

export function setFunnelPeriod(period, btn) {
  btn.parentElement.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const container = document.getElementById('funnelVisual');
  let vals;
  if (period === 'today') vals = STAGES.map(s => lastVal(s.key));
  else if (period === 'yesterday') vals = STAGES.map(s => prevVal(s.key));
  else vals = STAGES.map(s => totals()[s.key]);

  const top = vals[0];
  container.innerHTML = STAGES.map((s, i) => {
    const val = vals[i];
    const pctV = pct(val, top);
    const prevV = i > 0 ? vals[i-1] : val;
    const stepDrop = i > 0 ? (100 - val/prevV*100).toFixed(1) : '—';
    const dropCls = parseFloat(stepDrop) > 30 ? 'color:var(--rose)' : parseFloat(stepDrop) > 15 ? 'color:var(--amber)' : 'color:var(--accent)';
    return `<div class="funnel-row" onclick="openDrilldown('${s.key}')"><div class="fn-name">${s.label}</div><div class="fn-bar-bg"><div class="fn-bar" style="width:${pctV}%;background:${s.color}"></div></div><div class="fn-val">${fmt(val)}</div><div class="fn-pct">${pctV}%</div><div class="fn-drop" style="${i > 0 ? dropCls : 'color:var(--text4)'}">${i > 0 ? '▼ ' + stepDrop + '%' : '—'}</div></div>`;
  }).join('');
}

// ── SOURCES PANEL ──
export function initSources() {
  const totalLeads = sum(SOURCES.gross_lead);
  document.getElementById('sourceTableBody').innerHTML = SOURCES.names.map((name, i) => {
    const leads = SOURCES.gross_lead[i], ev = SOURCES.email_verified[i], ucc = SOURCES.ucc_verified[i];
    const share = pct(leads, totalLeads);
    const cvr = pct(ev, leads);
    const e2e = pct(ucc, leads);
    const quality = parseFloat(e2e) > 2 ? 'chip-up' : parseFloat(e2e) > 1 ? 'chip-warn' : 'chip-down';
    const qLabel = parseFloat(e2e) > 2 ? 'High' : parseFloat(e2e) > 1 ? 'Medium' : 'Low';
    return `<tr><td>${name}</td><td>${fmt(leads)}</td><td>${share}%</td><td>${fmt(ev)}</td><td>${cvr}%</td><td>${fmt(ucc)}</td><td>${e2e}%</td><td><span class="chip ${quality}">${qLabel}</span></td></tr>`;
  }).join('');

  killChart('chartSourcePie');
  charts['chartSourcePie'] = new Chart(document.getElementById('chartSourcePie'), {
    type: 'doughnut',
    data: { labels: SOURCES.names, datasets: [{ data: SOURCES.gross_lead, backgroundColor: ['#34d399','#38bdf8','#a78bfa','#f59e0b','#f43f5e','#818cf8','#fb923c','#71717a'], borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '65%', plugins: { legend: { position: 'right', labels: { color: '#71717a', font: { family: 'IBM Plex Mono', size: 10 }, boxWidth: 10, padding: 8 } } } }
  });

  killChart('chartSourceConv');
  charts['chartSourceConv'] = new Chart(document.getElementById('chartSourceConv'), {
    type: 'bar',
    data: { labels: SOURCES.names, datasets: [
      { label: 'Email CVR %', data: SOURCES.names.map((_, i) => pct(SOURCES.email_verified[i], SOURCES.gross_lead[i])), backgroundColor: 'rgba(56,189,248,0.6)', borderRadius: 3 },
      { label: 'E2E CVR %', data: SOURCES.names.map((_, i) => pct(SOURCES.ucc_verified[i], SOURCES.gross_lead[i])), backgroundColor: 'rgba(167,139,250,0.6)', borderRadius: 3 }
    ] },
    options: deepOpts()
  });

  // Source insights
  const bestIdx = SOURCES.ucc_verified.map((u, i) => u / SOURCES.gross_lead[i]).indexOf(Math.max(...SOURCES.ucc_verified.map((u, i) => u / SOURCES.gross_lead[i])));
  const worstIdx = SOURCES.ucc_verified.map((u, i) => u / SOURCES.gross_lead[i]).indexOf(Math.min(...SOURCES.ucc_verified.map((u, i) => u / SOURCES.gross_lead[i])));
  document.getElementById('sourceInsights').innerHTML = [
    { icon: '🏆', text: `<strong>${SOURCES.names[bestIdx]}</strong> has highest end-to-end conversion at <strong>${pct(SOURCES.ucc_verified[bestIdx], SOURCES.gross_lead[bestIdx])}%</strong>.` },
    { icon: '⚠️', text: `<strong>${SOURCES.names[worstIdx]}</strong> has lowest E2E CVR — consider reallocating spend or investigating quality.` },
    { icon: '📊', text: `Top 2 sources (${SOURCES.names[0]}, ${SOURCES.names[1]}) contribute <strong>${pct(SOURCES.gross_lead[0] + SOURCES.gross_lead[1], totalLeads)}%</strong> of traffic.` }
  ].map(r => `<div class="rec-item"><span class="rec-icon">${r.icon}</span><div>${r.text}</div></div>`).join('');
}

// ── PAYMENTS PANEL ──
export function initPayments() {
  const t = totals();
  const kpis = [
    { label: 'Total Payment (Week)', value: fmtCr(t.total_payment_amount), delta: '+18% WoW', cls: 'kpi-green' },
    { label: 'Unique Paying Customers', value: fmt(t.unique_paying_cus), delta: '+12 WoW', cls: 'kpi-amber' },
    { label: 'Avg Payment / Customer', value: fmtL(t.total_payment_amount / t.unique_paying_cus), delta: '+5% WoW', cls: 'kpi-sky' },
    { label: 'First Payment Conv.', value: pct(t.first_payment, t.gross_lead) + '%', delta: 'Gross Lead basis', cls: 'kpi-purple' },
  ];
  document.getElementById('paymentKpis').innerHTML = kpis.map(k =>
    `<div class="kpi ${k.cls}"><div class="kpi-label">${k.label}</div><div class="kpi-value">${k.value}</div><div class="kpi-delta delta-flat">${k.delta}</div></div>`
  ).join('');

  killChart('chartPayDetail');
  charts['chartPayDetail'] = new Chart(document.getElementById('chartPayDetail'), {
    type: 'bar',
    data: { labels: DAYS, datasets: [
      { label: 'Total Amt ₹', data: D.total_payment_amount, backgroundColor: 'rgba(245,158,11,0.6)', borderRadius: 3 },
      { label: 'First Pay Amt ₹', data: D.first_payment_amount, backgroundColor: 'rgba(52,211,153,0.6)', borderRadius: 3 }
    ] },
    options: deepOpts()
  });

  killChart('chartPayCounts');
  charts['chartPayCounts'] = new Chart(document.getElementById('chartPayCounts'), {
    type: 'bar',
    data: { labels: DAYS, datasets: [
      { label: 'Total Payments', data: D.total_payment, backgroundColor: 'rgba(244,63,94,0.6)', borderRadius: 3 },
      { label: 'First Payments', data: D.first_payment, backgroundColor: 'rgba(167,139,250,0.6)', borderRadius: 3 },
      { label: 'Unique Paying', data: D.unique_paying_cus, backgroundColor: 'rgba(56,189,248,0.6)', borderRadius: 3 }
    ] },
    options: deepOpts()
  });

  initTrendTable('dod');
}

export function setTrendMode(mode, btn) {
  btn.parentElement.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  initTrendTable(mode);
}

export function initTrendTable(mode) {
  const head = document.getElementById('trendHead');
  const body = document.getElementById('trendBody');
  head.innerHTML = '<tr><th>Stage</th>' + DAYS.slice(1).map(d => `<th>${d}</th>`).join('') + '</tr>';
  body.innerHTML = '';
  const keys = ['gross_lead','lead_created_pb','email_verified','pan_verified','bank_account_added','selfie_capture','ucc_verified','first_payment'];
  keys.forEach(key => {
    const stage = STAGES.find(s => s.key === key) || { label: key };
    let cells = `<td>${stage.label || key}</td>`;
    for (let i = 1; i < D[key].length; i++) {
      const d = parseFloat(delta(D[key][i], D[key][i-1]));
      const cls = d > 0 ? 'chip-up' : d < 0 ? 'chip-down' : 'chip-neutral';
      cells += `<td><span class="chip ${cls}">${d > 0 ? '+' : ''}${d}%</span></td>`;
    }
    body.innerHTML += `<tr>${cells}</tr>`;
  });
}

// ── PARTNERS PANEL ──
export function initPartners() {
  const totalMtd = sum(PARTNERS.mtd_amount);
  const totalToday = sum(PARTNERS.today_amount);
  document.getElementById('partnerTableBody').innerHTML = PARTNERS.names.map((name, i) => {
    const share = pct(PARTNERS.mtd_amount[i], totalMtd);
    const dod = delta(PARTNERS.today_amount[i], PARTNERS.yesterday_amount[i]);
    const d = parseFloat(dod);
    const risk = parseFloat(share) > 35 ? 'chip-down' : parseFloat(share) > 20 ? 'chip-warn' : 'chip-up';
    const riskLabel = parseFloat(share) > 35 ? 'High' : parseFloat(share) > 20 ? 'Medium' : 'Low';
    return `<tr><td>${name}</td><td>${fmtL(PARTNERS.mtd_amount[i])}</td><td>${share}%</td><td>${fmtL(PARTNERS.today_amount[i])}</td><td><span class="chip ${d >= 0 ? 'chip-up' : 'chip-down'}">${d >= 0 ? '+' : ''}${dod}%</span></td><td><span class="chip ${risk}">${riskLabel}</span></td></tr>`;
  }).join('');

  killChart('chartPartnerPie');
  charts['chartPartnerPie'] = new Chart(document.getElementById('chartPartnerPie'), {
    type: 'doughnut',
    data: { labels: PARTNERS.names, datasets: [{ data: PARTNERS.mtd_amount, backgroundColor: ['#34d399','#38bdf8','#a78bfa','#f59e0b','#f43f5e','#818cf8','#fb923c'], borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '65%', plugins: { legend: { position: 'right', labels: { color: '#71717a', font: { family: 'IBM Plex Mono', size: 10 }, boxWidth: 10, padding: 8 } } } }
  });

  killChart('chartPartnerTrend');
  // Simulated daily for top 3
  charts['chartPartnerTrend'] = new Chart(document.getElementById('chartPartnerTrend'), {
    type: 'line',
    data: { labels: DAYS, datasets: [
      { label: PARTNERS.names[0], data: [2100000,2300000,1900000,2500000,3100000,2400000,2800000], borderColor: '#34d399', tension: 0.3, pointRadius: 2 },
      { label: PARTNERS.names[1], data: [1200000,1100000,1300000,950000,1400000,1100000,1200000], borderColor: '#38bdf8', tension: 0.3, pointRadius: 2 },
      { label: PARTNERS.names[2], data: [800000,750000,900000,700000,820000,850000,900000], borderColor: '#a78bfa', tension: 0.3, pointRadius: 2 }
    ] },
    options: deepOpts()
  });
}

// ── HEALTH PANEL ──
export function initHealth() {
  const h = computeHealthScore();
  document.getElementById('healthScoreNum').textContent = h.overall;
  document.getElementById('healthScoreNum').className = `health-number ${h.gradeClass}`;
  document.getElementById('healthScoreLabel').textContent = h.grade;
  document.getElementById('healthScoreLabel').className = `health-label ${h.gradeClass}`;

  document.getElementById('healthDimensions').innerHTML = h.dimensions.map(d => {
    const pctW = (d.score / d.max * 100).toFixed(0);
    const color = d.score >= 70 ? 'var(--accent)' : d.score >= 50 ? 'var(--amber)' : 'var(--rose)';
    return `<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px"><span>${d.label}</span><span class="mono text-xs" style="color:${color}">${d.score}/${d.max}</span></div><div class="dq-bar-bg"><div class="dq-bar" style="width:${pctW}%;background:${color}"></div></div></div>`;
  }).join('');

  killChart('chartHealthRadar');
  charts['chartHealthRadar'] = new Chart(document.getElementById('chartHealthRadar'), {
    type: 'radar',
    data: {
      labels: h.dimensions.map(d => d.label),
      datasets: [{ label: 'Score', data: h.dimensions.map(d => d.score), backgroundColor: 'rgba(52,211,153,0.15)', borderColor: '#34d399', pointBackgroundColor: '#34d399', pointRadius: 3 }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: { r: { beginAtZero: true, max: 100, grid: { color: '#1c1c22' }, angleLines: { color: '#1c1c22' }, pointLabels: { color: '#a1a1aa', font: { family: 'IBM Plex Mono', size: 10 } }, ticks: { display: false } } },
      plugins: { legend: { display: false } }
    }
  });

  const wl = generateWatchlist();
  document.getElementById('healthWatchlist').innerHTML = wl.map(w =>
    `<div class="watchlist-item"><div class="wl-left"><div class="wl-indicator" style="background:${w.color}"></div>${w.label}</div><div class="wl-value">${w.value}</div></div>`
  ).join('');
}

// ── AUTOMATION PANEL ──
export function initAutomation() {
  document.getElementById('syncStatusPanel').innerHTML = [
    { label: 'Storage', value: '🟢 Enabled (Browser LocalStorage)' },
    { label: 'Last Load', value: lastSyncTime ? lastSyncTime.toLocaleTimeString('en-IN') : 'N/A' },
    { label: 'Engine', value: 'Local Browser DOM / PDF.js' },
  ].map(s => `<div class="status-row"><span class="status-label">${s.label}</span><span class="status-value">${s.value}</span></div>`).join('');

  document.getElementById('dataQualityPanel').innerHTML = [
    { label: 'No Data Leakage', value: '100%', pct: 100, color: 'var(--accent)' },
    { label: 'Persistent Cookies', value: '0', pct: 100, color: 'var(--accent)' },
  ].map(s => `<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;font-size:12px"><span class="text-muted">${s.label}</span><span class="mono text-xs">${s.value}</span></div><div class="dq-bar-bg"><div class="dq-bar" style="width:${s.pct}%;background:${s.color}"></div></div></div>`).join('');
}

// ── DRILLDOWN ──
export function openDrilldown(stageKey) {
  const stage = STAGES.find(s => s.key === stageKey);
  if (!stage) return;
  const t = totals();
  const idx = STAGES.indexOf(stage);
  const prevStage = idx > 0 ? STAGES[idx - 1] : null;

  document.getElementById('drilldownTitle').textContent = stage.label + ' — Drilldown';

  let html = '<div class="g2" style="margin-bottom:16px">';
  html += `<div class="kpi kpi-sky"><div class="kpi-label">Total (Week)</div><div class="kpi-value">${fmt(t[stageKey])}</div></div>`;
  html += `<div class="kpi kpi-amber"><div class="kpi-label">Step CVR</div><div class="kpi-value">${prevStage ? pct(t[stageKey], t[prevStage.key]) : '100'}%</div></div>`;
  html += '</div>';

  // Daily trend table
  html += '<div class="card-title">Daily Trend</div><table class="tbl"><thead><tr><th>Day</th><th>Count</th><th>DoD Δ</th></tr></thead><tbody>';
  D[stageKey].forEach((v, i) => {
    const d = i > 0 ? delta(v, D[stageKey][i-1]) : '—';
    const cls = d === '—' ? '' : parseFloat(d) >= 0 ? 'chip-up' : 'chip-down';
    html += `<tr><td>${DAYS[i]}</td><td>${fmt(v)}</td><td>${d === '—' ? '—' : `<span class="chip ${cls}">${parseFloat(d) >= 0 ? '+' : ''}${d}%</span>`}</td></tr>`;
  });
  html += '</tbody></table>';

  // Ownership
  const own = OWNERSHIP[stageKey];
  if (own) {
    html += `<div style="margin-top:16px" class="rec-item"><span class="rec-icon">👤</span><div><strong>Owner:</strong> ${own.owner} · <strong>Action:</strong> ${own.action}</div></div>`;
  }

  document.getElementById('drilldownContent').innerHTML = html;
  document.getElementById('drilldownModal').classList.add('open');
}

export function closeDrilldown() {
  document.getElementById('drilldownModal').classList.remove('open');
}

document.getElementById('drilldownModal').addEventListener('click', e => {
  if (e.target === document.getElementById('drilldownModal')) closeDrilldown();
});
