// ══════════════════════════════════════════════════
// PB Wealth Control Tower — App Engine
// ══════════════════════════════════════════════════

import { openAISettings, closeAISettings, saveAISettings, generateAI_Insights } from './ai.js';
import { handleFileUpload, fetchLiveData } from './parsers.js';
import { initCommand, initFunnel, initSources, initPayments, initPartners, initHealth, initAutomation, setFunnelPeriod, setTrendMode, openDrilldown, closeDrilldown } from './panels.js';

// Expose globally for HTML inline handlers
window.openAISettings = openAISettings;
window.closeAISettings = closeAISettings;
window.saveAISettings = saveAISettings;
window.generateAI_Insights = generateAI_Insights;
window.handleFileUpload = handleFileUpload;
window.setFunnelPeriod = setFunnelPeriod;
window.setTrendMode = setTrendMode;
window.openDrilldown = openDrilldown;
window.closeDrilldown = closeDrilldown;

export function initPanel(name) {
  const map = {
    command: initCommand,
    funnel: initFunnel,
    sources: initSources,
    payments: initPayments,
    partners: initPartners,
    health: initHealth,
    automation: initAutomation
  };
  if (map[name]) map[name]();
}

// ── TAB SWITCHING ──
document.getElementById('tabsNav').addEventListener('click', e => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  const name = tab.dataset.tab;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  tab.classList.add('active');
  document.getElementById('panel-' + name).classList.add('active');
  setTimeout(() => initPanel(name), 40);
});

// Drilldown modal closing
document.getElementById('drilldownModal').addEventListener('click', e => {
  if (e.target === document.getElementById('drilldownModal')) closeDrilldown();
});

// ── INIT ──
window.addEventListener('load', () => {
  fetchLiveData();
  initCommand();
});
