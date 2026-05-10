// ══════════════════════════════════════════════════
// PB Wealth Control Tower — Data Layer
// ══════════════════════════════════════════════════

const DATA_URL = 'data.json'; // Local JSON stream

const DAYS = ['May 1','May 2','May 3','May 4','May 5','May 6','May 7'];
const DATES = ['2026-05-01','2026-05-02','2026-05-03','2026-05-04','2026-05-05','2026-05-06','2026-05-07'];

const D = {
  gross_lead:           [2407, 2216, 2232, 1915, 2283, 2225, 1256],
  lead_created_pb:      [1792, 1554, 1607, 1375, 1688, 1595, 851],
  selection:            [1024, 1131, 1195, 949,  1172, 1163, 749],
  email_verified:       [630,  645,  684,  570,  704,  658,  330],
  redirected_to_grip:   [623,  639,  674,  561,  690,  648,  323],
  pan_verified:         [94,   89,   90,   69,   89,   88,   49],
  address_verified:     [84,   73,   68,   58,   68,   80,   43],
  bank_account_added:   [63,   33,   24,   57,   67,   76,   46],
  selfie_capture:       [67,   63,   49,   46,   58,   65,   40],
  signature_done:       [67,   62,   49,   44,   58,   64,   36],
  aof_done:             [52,   57,   49,   35,   39,   51,   30],
  demat_account_added:  [58,   67,   56,   45,   49,   58,   32],
  ucc_verified:         [34,   39,   50,   29,   98,   41,   29],
  first_payment:        [12,   5,    10,   14,   8,    12,   12],
  first_payment_amount: [1280836,444700,150742,545503,2782048,1421386,838429],
  unique_paying_cus:    [35,   26,   28,   43,   37,   45,   33],
  total_payment:        [40,   38,   31,   45,   44,   54,   45],
  total_payment_amount: [5436160,2773279,2398935,4283430,10940156,6840266,6197728]
};

// Source breakdown (MTD)
const SOURCES = {
  names: ['App Bureau','App Homepage','SEO FD','Web Homepage','Web Bureau','PN Campaign','YouTube','Others'],
  gross_lead:     [3200, 4100, 1800, 2400, 1200, 800, 534, 500],
  email_verified: [520,  680,  310,  420,  180,  120, 80,  91],
  ucc_verified:   [48,   62,   28,   38,   16,   11,  8,   9],
};

// Asset partners
const PARTNERS = {
  names: ['Lendingkart','Keertana','Paisalo','Akme','STL','UNIFINZ','Others'],
  mtd_amount: [16200000, 8400000, 5600000, 3200000, 2100000, 1800000, 1570000],
  today_amount: [2800000, 1200000, 900000, 500000, 340000, 210000, 247728],
  yesterday_amount: [2400000, 1100000, 850000, 480000, 380000, 250000, 180000],
};

const STAGES = [
  { key: 'gross_lead',         label: 'Gross Lead',          color: '#34d399' },
  { key: 'lead_created_pb',    label: 'Lead Created PB',     color: '#2dd4bf' },
  { key: 'selection',          label: 'Selection',           color: '#38bdf8' },
  { key: 'email_verified',     label: 'Email Verified',      color: '#60a5fa' },
  { key: 'redirected_to_grip', label: 'Redirected to Grip',  color: '#818cf8' },
  { key: 'pan_verified',       label: 'PAN Verified',        color: '#a78bfa' },
  { key: 'address_verified',   label: 'Address Verified',    color: '#c084fc' },
  { key: 'bank_account_added', label: 'Bank Account Added',  color: '#f59e0b' },
  { key: 'selfie_capture',     label: 'Selfie Capture',      color: '#f97316' },
  { key: 'signature_done',     label: 'Signature Done',      color: '#fb923c' },
  { key: 'aof_done',           label: 'AOF Done',            color: '#f43f5e' },
  { key: 'demat_account_added',label: 'Demat Account Added', color: '#e11d48' },
  { key: 'ucc_verified',       label: 'UCC Verified',        color: '#be123c' },
];

// Ownership map
const OWNERSHIP = {
  gross_lead:         { owner: 'Growth Team',   action: 'Check campaign traffic & spend' },
  lead_created_pb:    { owner: 'Growth Team',   action: 'Verify PB redirect flows' },
  selection:          { owner: 'Product Team',   action: 'Review selection UX drop-off' },
  email_verified:     { owner: 'Product Team',   action: 'Check email verification flow' },
  redirected_to_grip: { owner: 'Tech Team',      action: 'Check Grip redirect latency' },
  pan_verified:       { owner: 'KYC Ops',        action: 'Check Digilocker / PAN API latency' },
  address_verified:   { owner: 'KYC Ops',        action: 'Check address proof upload UX' },
  bank_account_added: { owner: 'KYC Ops',        action: 'Check bank verification API' },
  selfie_capture:     { owner: 'Product Team',   action: 'Review selfie capture UX on mobile' },
  signature_done:     { owner: 'Product Team',   action: 'Check e-sign flow' },
  aof_done:           { owner: 'KYC Ops',        action: 'Check AOF processing queue' },
  demat_account_added:{ owner: 'Tech Team',      action: 'Check demat API status' },
  ucc_verified:       { owner: 'Tech Team',      action: 'Check UCC verification pipeline' },
};

// Helpers
function sum(a) { return a.reduce((s,v) => s+v, 0); }
function avg(a) { return a.length ? sum(a)/a.length : 0; }
function fmt(n) { return n.toLocaleString('en-IN'); }
function fmtCr(n) { return '₹' + (n/1e7).toFixed(2) + 'Cr'; }
function fmtL(n) { return '₹' + (n/1e5).toFixed(2) + 'L'; }
function pct(n, d) { return d ? (n/d*100).toFixed(1) : '0.0'; }
function delta(curr, prev) { return prev ? ((curr-prev)/prev*100).toFixed(1) : '0.0'; }
function totals() { const t = {}; Object.keys(D).forEach(k => t[k] = sum(D[k])); return t; }
function lastVal(k) { return D[k][D[k].length-1]; }
function prevVal(k) { return D[k].length > 1 ? D[k][D[k].length-2] : D[k][0]; }

// Chart theme
const CHART_OPTS = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { labels: { color: '#71717a', font: { family: 'IBM Plex Mono', size: 10 }, boxWidth: 10, padding: 12 } },
    tooltip: {
      backgroundColor: '#16161a', borderColor: '#27272a', borderWidth: 1,
      titleColor: '#e4e4e7', bodyColor: '#a1a1aa',
      titleFont: { family: 'Inter', size: 12, weight: 600 },
      bodyFont: { family: 'IBM Plex Mono', size: 11 },
      padding: 10, cornerRadius: 6
    }
  },
  scales: {
    x: { grid: { color: '#1c1c22' }, ticks: { color: '#52525b', font: { family: 'IBM Plex Mono', size: 10 } } },
    y: { grid: { color: '#1c1c22' }, ticks: { color: '#52525b', font: { family: 'IBM Plex Mono', size: 10 } } }
  }
};

function deepOpts(overrides) {
  const o = JSON.parse(JSON.stringify(CHART_OPTS));
  if (overrides) Object.assign(o, overrides);
  return o;
}
