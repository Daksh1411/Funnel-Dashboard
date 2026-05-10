import { initPanel } from './app.js';

// ── FILE UPLOAD & PARSING ──
async export function handleFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  document.getElementById('syncStatus').textContent = 'Parsing...';
  document.querySelector('.sync-dot').style.background = 'var(--amber)';
  
  // Provide PDF parsing
  if (file.name.toLowerCase().endsWith('.pdf')) {
    try {
      const pdfText = await extractPdfText(file);
      const dataObj = parseTextToDataObj(pdfText);
      processLiveData(dataObj);
      saveToLocalStorage(dataObj);
      renderSuccess();
    } catch(e) {
      console.error(e);
      alert('Failed to parse PDF.');
      renderFail();
    }
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    let content = e.target.result;
    
    if (file.name.endsWith('.json')) {
      try {
        const data = JSON.parse(content);
        processLiveData(data);
        renderSuccess();
      } catch (err) { alert('Invalid JSON file'); renderFail(); }
      return;
    }
    
    const tables = extractAllTables(content);
    if (!tables.length) {
      alert('Could not find any HTML tables in this file. Try a PDF.');
      renderFail();
      return;
    }

    const dataObj = {
      daily_funnel: [], mtd_by_source: [], today_by_source: [], dod_comparison: [], mtd_assets: [], today_assets: [], last_updated: new Date().toISOString(), status: "ok"
    };

    tables.forEach(tbl => {
      const role = classifyTable(tbl);
      if (role === "DAILY_FUNNEL") storeBrowserFunnel(dataObj.daily_funnel, tbl);
      else if (role === "MTD_BY_SOURCE") storeBrowserSource(dataObj.mtd_by_source, tbl, "mtd");
      else if (role === "TODAY_BY_SOURCE") storeBrowserSource(dataObj.today_by_source, tbl, "today");
      else if (role === "MTD_ASSETS") storeBrowserAssets(dataObj.mtd_assets, tbl, "wide");
      else if (role === "TODAY_ASSETS") storeBrowserAssets(dataObj.today_assets, tbl, "narrow");
    });
    
    // Check if we got data
    if (!dataObj.daily_funnel.length) { alert('Failed to extract daily funnel'); renderFail(); return; }
    
    processLiveData(dataObj);
    saveToLocalStorage(dataObj);
    renderSuccess();
  };
  reader.readAsText(file);
}

export function renderSuccess() {
  document.getElementById('syncStatus').textContent = 'Live (Local)';
  document.querySelector('.sync-dot').style.background = 'var(--accent)';
  const activeTab = document.querySelector('.tab.active');
  if (activeTab) initPanel(activeTab.dataset.tab);
}

export function renderFail() {
  document.getElementById('syncStatus').textContent = 'Failed';
  document.querySelector('.sync-dot').style.background = 'var(--rose)';
}

export function saveToLocalStorage(data) {
  try {
    localStorage.setItem('pb_dashboard_data', JSON.stringify(data));
  } catch(e) { console.warn('LocalStorage save failed', e); }
}

async export function extractPdfText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async function() {
      try {
        const typedarray = new Uint8Array(this.result);
        const pdfJS = window['pdfjs-dist/build/pdf'];
        pdfJS.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
        
        const pdf = await pdfJS.getDocument(typedarray).promise;
        let fullText = "";
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          fullText += textContent.items.map(s => s.str).join(" ") + "\n";
        }
        resolve(fullText);
      } catch(e) { reject(e); }
    };
    reader.readAsArrayBuffer(file);
  });
}

export function parseTextToDataObj(text) {
  const dataObj = { daily_funnel: [], mtd_by_source: [], today_by_source: [], mtd_assets: [], today_assets: [], status: "ok" };
  const dStr = new Date().toISOString().split('T')[0];
  
  const funnelMatch = { date: dStr };
  METRICS_ORDER.forEach(m => {
     const safeM = m.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
     const rx = new RegExp(safeM + '\\s*([\\d,\\.]+)', 'i');
     const mat = text.match(rx);
     funnelMatch[m.toLowerCase().replace(/[\s-]/g, '_')] = mat ? parseNumBrowser(mat[1]) : 0;
  });
  dataObj.daily_funnel.push(funnelMatch);
  
  return dataObj;
}

// ── BROWSER HTML PARSING UTIL ──
export function extractAllTables(html) {
  const results = [];
  if (!html) return results;
  html = html.replace(/=\r?\n/g,"").replace(/=3D/gi,"=").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h,16)));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('table').forEach(table => {
    const rows = [];
    table.querySelectorAll('tr').forEach(tr => {
      const cells = [];
      tr.querySelectorAll('th, td').forEach(td => {
        cells.push(td.textContent.trim().replace(/\s+/g, ' '));
      });
      if (cells.length) rows.push(cells);
    });
    if (rows.length >= 2) results.push({ headers: rows[0], rows: rows.slice(1) });
  });
  return results;
}

export function normTable(s) { return String(s).toLowerCase().replace(/[\s_\-]/g, "").trim(); }

export function classifyTable(tbl) {
  const h0 = normTable(tbl.headers[0] || "");
  const allH = tbl.headers.map(normTable).join("|");
  if (h0 === "index" && /^(\d{4}-\d{2}-\d{2}|\d{2}-\w{3}-\d{4})$/.test((tbl.headers[1]||"").trim())) return "DAILY_FUNNEL";
  if (h0 === "index" && (allH.includes("appbureau") || allH.includes("apphomepage"))) return tbl.rows.length >= 15 ? "MTD_BY_SOURCE" : "TODAY_BY_SOURCE";
  if (h0 === "partnernamegrouped" || h0 === "partnername_grouped") return tbl.headers.some(h => /^(\d{4}-\d{2}-\d{2}|\d{2}-\w{3}-\d{4})$/.test(h.trim())) ? "MTD_ASSETS" : "TODAY_ASSETS";
  if (allH.includes("amount") && allH.includes("partnernamegrouped")) return "TODAY_ASSETS";
  return "UNKNOWN";
}

export function parseNumBrowser(v) {
  if (!v) return "";
  const n = parseFloat(String(v).replace(/,/g, ""));
  return isNaN(n) ? v : n;
}

export const METRICS_ORDER = ["Gross_lead", "Lead Created-PB", "Selection", "Email_Verified", "Redirected_to_Grip", "PAN Verified", "Address Verified", "Bank Account Added", "Selfie Capture", "Signature Done", "AOF Done", "Demat Account added", "UCC_VERIFIED", "First_Payment", "First_Payment_Amount", "Unique_Paying_Cus", "Total_Payment", "Total_Payment_Amount"];

export function storeBrowserFunnel(arr, tbl) {
  const dateCols = [];
  tbl.headers.forEach((h, i) => { if (/^(\d{4}-\d{2}-\d{2}|\d{2}-\w{3}-\d{4})$/.test(h.trim())) dateCols.push({ idx: i, date: h.trim() }); });
  if (!dateCols.length) return;
  const map = {};
  tbl.rows.forEach(r => { const l = (r[0]||"").trim(); if (l && normTable(l) !== "total") map[l] = r; });
  dateCols.forEach(({ idx, date }) => {
    let dStr = date;
    const obj = { date: dStr };
    METRICS_ORDER.forEach(m => {
      const fk = Object.keys(map).find(k => normTable(k) === normTable(m));
      obj[m.toLowerCase().replace(/[\s-]/g, '_')] = fk ? parseNumBrowser(map[fk][idx]) : 0;
    });
    arr.push(obj);
  });
}

export function storeBrowserSource(arr, tbl, period) {
  const sources = tbl.headers.slice(1);
  const dateStr = new Date().toISOString().split('T')[0];
  tbl.rows.forEach(r => {
    const m = (r[0]||"").trim();
    if (!m || normTable(m) === "total") return;
    const obj = { date: dateStr, period, metric: m };
    sources.forEach((s, i) => { obj[s.toLowerCase().replace(/[\s_\-]/g,"")] = parseNumBrowser(r[i+1]); });
    arr.push(obj);
  });
}

export function storeBrowserAssets(arr, tbl, format) {
  if (format === "wide") {
    const dateCols = [];
    tbl.headers.forEach((h, i) => { if (/^(\d{4}-\d{2}-\d{2}|\d{2}-\w{3}-\d{4})$/.test(h.trim())) dateCols.push({ idx: i, date: h.trim() }); });
    tbl.rows.forEach(r => {
      const p = (r[0]||"").trim();
      if (!p || normTable(p)==="total") return;
      dateCols.forEach(({ idx, date }) => { arr.push({ partner: p, date, amount: parseNumBrowser(r[idx]) }); });
    });
  } else {
    tbl.rows.forEach(r => {
      const p = (r[0]||"").trim();
      if (!p || normTable(p)==="total") return;
      arr.push({ partner: p, date: new Date().toISOString().split('T')[0], amount: parseNumBrowser(r[1]) });
    });
  }
}

// ── AUTO REFRESH / LOAD ──
export let lastSyncTime = null;
export let lastSyncRows = 0;

export function fetchLiveData() {
  document.getElementById('syncStatus').textContent = 'Loading...';
  
  try {
    const cached = localStorage.getItem('pb_dashboard_data');
    if (cached) {
      const data = JSON.parse(cached);
      processLiveData(data);
      lastSyncTime = new Date(data.last_updated || Date.now());
      document.getElementById('syncStatus').textContent = 'Live (Local)';
      document.querySelector('.sync-dot').style.background = 'var(--accent)';
    } else {
      // Demo mode fallback
      document.getElementById('syncStatus').textContent = 'Waiting for upload';
      document.querySelector('.sync-dot').style.background = 'var(--text3)';
    }
  } catch (err) {
    console.warn('LocalStorage error:', err);
    document.getElementById('syncStatus').textContent = 'Load Failed';
    document.querySelector('.sync-dot').style.background = 'var(--rose)';
  }
}

export function processLiveData(data) {
  lastSyncRows = 0;

  if (data.daily_funnel && data.daily_funnel.length > 0) {
    data.daily_funnel.sort((a,b) => new Date(a.date) - new Date(b.date));
    const funnelWindow = data.daily_funnel.slice(-14);
    
    DAYS.length = 0; DATES.length = 0;
    Object.keys(D).forEach(k => { D[k].length = 0; });
    
    funnelWindow.forEach(row => {
      const d = new Date(row.date);
      DATES.push(row.date.split('T')[0]);
      DAYS.push(d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' }));
      Object.keys(D).forEach(k => { D[k].push(Number(row[k]) || 0); });
    });
    lastSyncRows += data.daily_funnel.length;
  }

  if (data.mtd_by_source && data.mtd_by_source.length > 0) {
    let latestDateStr = data.mtd_by_source.map(r => r.date).sort().reverse()[0];
    let latestData = data.mtd_by_source.filter(r => r.date === latestDateStr);
    
    if (latestData.length > 0) {
      const keys = Object.keys(latestData[0]);
      const sourceKeys = keys.filter(k => !['date','period','metric','ingested_at'].includes(k));
      SOURCES.names = sourceKeys.map(k => k.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()));
      
      SOURCES.gross_lead = new Array(sourceKeys.length).fill(0);
      SOURCES.email_verified = new Array(sourceKeys.length).fill(0);
      SOURCES.ucc_verified = new Array(sourceKeys.length).fill(0);
      
      latestData.forEach(row => {
        const metric = String(row.metric).toLowerCase().replace(/[\s-]/g, '_');
        if (metric === 'gross_lead') sourceKeys.forEach((sk, i) => SOURCES.gross_lead[i] = Number(row[sk]) || 0);
        if (metric === 'email_verified') sourceKeys.forEach((sk, i) => SOURCES.email_verified[i] += Number(row[sk]) || 0);
        if (metric === 'ucc_verified') sourceKeys.forEach((sk, i) => SOURCES.ucc_verified[i] += Number(row[sk]) || 0);
      });
    }
    lastSyncRows += data.mtd_by_source.length;
  }

  if (data.mtd_assets && data.mtd_assets.length > 0) {
    const groupedMtd = {};
    data.mtd_assets.forEach(r => { groupedMtd[r.partner] = (groupedMtd[r.partner]||0) + (Number(r.amount)||0); });
    
    const partners = Object.keys(groupedMtd);
    if (partners.length > 0) {
      PARTNERS.names = partners;
      PARTNERS.mtd_amount = partners.map(p => groupedMtd[p] || 0);
      
      if (data.today_assets && data.today_assets.length > 0) {
        const groupedToday = {};
        data.today_assets.forEach(r => { groupedToday[r.partner] = (groupedToday[r.partner]||0) + (Number(r.amount)||0); });
        PARTNERS.today_amount = partners.map(p => groupedToday[p] || 0);
      } else {
        PARTNERS.today_amount = partners.map(p => 0);
      }
      PARTNERS.yesterday_amount = partners.map(p => (groupedMtd[p] || 0) * 0.1); 
    }
    lastSyncRows += data.mtd_assets.length + (data.today_assets ? data.today_assets.length : 0);
  }
}
