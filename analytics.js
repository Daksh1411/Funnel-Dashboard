export const THRESHOLDS = {
  criticalDrop: -15,
  warningDrop: -8,
  minSelfieCvr: 80,
  minPanCvr: 15,
  maxPartnerShare: 40,
  grossLeadExpectedFactor: 0.75,
  e2eMin: 2,
};

export function generateAlerts() {
  const alerts = [];
  // Check DoD drops for each funnel stage
  STAGES.forEach(s => {
    const curr = lastVal(s.key), prev = prevVal(s.key);
    const d = parseFloat(delta(curr, prev));
    if (d < -15) {
      const own = OWNERSHIP[s.key] || { owner: 'Ops', action: 'Investigate' };
      alerts.push({
        type: 'critical', icon: '🔴',
        title: `${s.label} dropped ${Math.abs(d)}% DoD`,
        detail: `${fmt(prev)} → ${fmt(curr)}`,
        owner: own.owner, action: own.action
      });
    } else if (d < -8) {
      const own = OWNERSHIP[s.key] || { owner: 'Ops', action: 'Monitor' };
      alerts.push({
        type: 'warning', icon: '🟡',
        title: `${s.label} down ${Math.abs(d)}% DoD`,
        detail: `${fmt(prev)} → ${fmt(curr)}`,
        owner: own.owner, action: own.action
      });
    }
  });
  // Payment drop
  const payD = parseFloat(delta(lastVal('total_payment_amount'), prevVal('total_payment_amount')));
  if (payD < -20) {
    alerts.push({ type: 'critical', icon: '💰', title: `Payment volume dropped ${Math.abs(payD)}% DoD`, detail: `${fmtL(prevVal('total_payment_amount'))} → ${fmtL(lastVal('total_payment_amount'))}`, owner: 'Finance', action: 'Check gateway + partner volumes' });
  }
  return alerts;
}

export function generateWatchlist() {
  const t = totals();
  const items = [];
  const panCvr = parseFloat(pct(t.pan_verified, t.redirected_to_grip));
  if (panCvr < 15) items.push({ label: `PAN Verification CVR at ${panCvr}%`, color: 'var(--amber)', value: `< 15% threshold` });

  const topPartnerShare = parseFloat(pct(PARTNERS.mtd_amount[0], sum(PARTNERS.mtd_amount)));
  if (topPartnerShare > 40) items.push({ label: `${PARTNERS.names[0]} concentration at ${topPartnerShare}%`, color: 'var(--rose)', value: '> 40% risk' });

  // Selfie→Signature drop
  const selfieCvr = parseFloat(pct(t.selfie_capture, t.bank_account_added));
  if (selfieCvr < 80) items.push({ label: `Selfie Capture step CVR at ${selfieCvr}%`, color: 'var(--amber)', value: 'UX friction' });

  // Weekend effect
  const todayGL = lastVal('gross_lead'), avgGL = avg(D.gross_lead.slice(0, -1));
  if (todayGL < avgGL * 0.7) items.push({ label: `Today's leads ${pct(todayGL, avgGL)}% of avg`, color: 'var(--sky)', value: 'Weekend effect?' });

  // E2E CVR
  const e2e = parseFloat(pct(t.ucc_verified, t.gross_lead));
  if (e2e < 2) items.push({ label: `End-to-end CVR at ${e2e}%`, color: 'var(--rose)', value: 'Below 2%' });

  return items;
}

export function generateRecommendations() {
  const recs = [];
  const todayGL = lastVal('gross_lead'), avgGL = avg(D.gross_lead.slice(0, -1));

  if (todayGL < avgGL * 0.75) {
    recs.push({ icon: '📉', text: 'Lead volume significantly below average. <strong>Consider checking campaign pauses, SEO ranking changes, or app store visibility.</strong>' });
  }

  const t = totals();
  const selfieDrop = 100 - parseFloat(pct(t.selfie_capture, t.bank_account_added));
  if (selfieDrop > 30) {
    recs.push({ icon: '📸', text: `Selfie Capture stage has ${selfieDrop.toFixed(0)}% drop-off. <strong>Review mobile camera SDK, permission handling, and fallback UX on low-end devices.</strong>` });
  }

  const topShare = parseFloat(pct(PARTNERS.mtd_amount[0], sum(PARTNERS.mtd_amount)));
  if (topShare > 40) {
    recs.push({ icon: '⚖️', text: `${PARTNERS.names[0]} dependency risk at ${topShare}% of revenue. <strong>Accelerate onboarding of 2-3 additional partners to diversify.</strong>` });
  }

  const panCvr = parseFloat(pct(t.pan_verified, t.redirected_to_grip));
  if (panCvr < 15) {
    recs.push({ icon: '🪪', text: `PAN verification bottleneck at ${panCvr}% CVR. <strong>Check Digilocker API uptime and consider adding manual PAN upload fallback.</strong>` });
  }

  recs.push({ icon: '📊', text: `KYC completion rate is ${pct(t.ucc_verified, t.gross_lead)}%. <strong>Focus on reducing drop-offs before PAN verification — highest volume loss stage.</strong>` });

  return recs;
}

export function generateExpectedVsActual() {
  const metrics = ['gross_lead', 'lead_created_pb', 'email_verified', 'pan_verified', 'ucc_verified', 'first_payment', 'total_payment_amount'];
  const labels = ['Gross Leads', 'Lead Created PB', 'Email Verified', 'PAN Verified', 'UCC Verified', 'First Payments', 'Payment Amt (₹)'];
  return metrics.map((key, i) => {
    const history = D[key].slice(0, -1);
    const expected = Math.round(avg(history));
    const actual = lastVal(key);
    const diff = parseFloat(delta(actual, expected));
    const isMoney = key.includes('amount');
    return {
      label: labels[i],
      expected: isMoney ? fmtL(expected) : fmt(expected),
      actual: isMoney ? fmtL(actual) : fmt(actual),
      diff, isMoney
    };
  });
}

export function generateBusinessImpact() {
  const t = totals();
  const avgDailyPay = avg(D.total_payment_amount.slice(0, -1));
  const todayPay = lastVal('total_payment_amount');
  const gap = avgDailyPay - todayPay;
  if (gap > 0) {
    const weeklyImpact = gap * 5;
    return `Current trajectory suggests a potential <strong>${fmtL(weeklyImpact)}</strong> shortfall in weekly payment volume vs baseline. Primary driver: funnel degradation at PAN→Bank stages and ${parseFloat(delta(lastVal('gross_lead'), prevVal('gross_lead'))) < -5 ? 'declining lead volume' : 'stable lead inflow with conversion issues'}.`;
  }
  return null;
}

export function generateWhyAnalysis() {
  const whys = [];
  const todayGL = lastVal('gross_lead'), yestGL = prevVal('gross_lead');
  const todayUCC = lastVal('ucc_verified'), yestUCC = prevVal('ucc_verified');
  const todayPay = lastVal('total_payment_amount'), yestPay = prevVal('total_payment_amount');

  if (todayGL < yestGL * 0.85) {
    whys.push({ chain: ['Lead Volume ↓', 'Fewer funnel entries', 'Reduced KYC starts', 'Lower payments'], color: 'var(--rose)' });
  }

  const t = totals();
  const selfieCvr = parseFloat(pct(t.selfie_capture, t.bank_account_added));
  if (selfieCvr < 80) {
    whys.push({ chain: ['Selfie step friction', 'Users drop at camera', 'KYC incomplete', 'Payment conversion loss'], color: 'var(--amber)' });
  }

  const panCvr = parseFloat(pct(t.pan_verified, t.redirected_to_grip));
  if (panCvr < 15) {
    whys.push({ chain: ['PAN API bottleneck', 'Verification failure', 'Funnel blocked early', 'Downstream volume collapse'], color: 'var(--rose)' });
  }

  if (whys.length === 0) {
    whys.push({ chain: ['Metrics within normal range', 'No critical correlation detected', 'Continue monitoring'], color: 'var(--accent)' });
  }
  return whys;
}

// Health Score: 30% funnel + 25% payment vol + 20% payment CVR + 15% source stability + 10% anomaly
export function computeHealthScore() {
  const t = totals();
  const e2e = parseFloat(pct(t.ucc_verified, t.gross_lead));
  const funnelScore = Math.min(100, e2e / 5 * 100);

  const avgPay = avg(D.total_payment_amount);
  const payVolScore = Math.min(100, (lastVal('total_payment_amount') / avgPay) * 100);

  const payCvr = parseFloat(pct(t.first_payment, t.ucc_verified));
  const payCvrScore = Math.min(100, payCvr / 30 * 100);

  let sourceStability = 100;
  SOURCES.gross_lead.forEach(v => {
    const share = v / sum(SOURCES.gross_lead) * 100;
    if (share > 35) sourceStability -= 10;
  });

  let anomalyCount = 0;
  STAGES.forEach(s => {
    const d = Math.abs(parseFloat(delta(lastVal(s.key), prevVal(s.key))));
    if (d > 20) anomalyCount++;
  });
  const anomalyScore = Math.max(0, 100 - anomalyCount * 25);

  const overall = Math.round(funnelScore * 0.3 + payVolScore * 0.25 + payCvrScore * 0.2 + sourceStability * 0.15 + anomalyScore * 0.1);

  return {
    overall,
    dimensions: [
      { label: 'Funnel Conversion', score: Math.round(funnelScore), max: 100 },
      { label: 'Payment Volume', score: Math.round(payVolScore), max: 100 },
      { label: 'Payment Conversion', score: Math.round(payCvrScore), max: 100 },
      { label: 'Source Stability', score: Math.round(sourceStability), max: 100 },
      { label: 'Anomaly Score', score: Math.round(anomalyScore), max: 100 },
    ],
    grade: overall >= 80 ? 'Excellent' : overall >= 60 ? 'Stable' : overall >= 40 ? 'At Risk' : 'Critical',
    gradeClass: overall >= 80 ? 'health-excellent' : overall >= 60 ? 'health-stable' : overall >= 40 ? 'health-atrisk' : 'health-critical'
  };
}
