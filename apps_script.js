// ══════════════════════════════════════════════════════════════
//  PB Wealth Control Tower — Google Apps Script
//
//  Gmail → Google Sheets → JSON Web App Endpoint → Dashboard
//
//  Tables parsed:
//    1. daily_funnel      — KYC metrics by date (MTD)
//    2. mtd_by_source     — KYC metrics by traffic source (MTD)
//    3. today_by_source   — KYC metrics by traffic source (today)
//    4. dod_comparison    — DoD / LMTD KYC + payment comparison
//    5. mtd_assets        — Payment amount by partner × date
//    6. today_assets      — Today's payment by partner
//
//  Trigger: hourly via installTrigger()
//  Web App: doGet() returns all data as JSON for dashboard
// ══════════════════════════════════════════════════════════════

const CFG = {
  SHEET_ID:         "YOUR_GOOGLE_SHEET_ID_HERE",
  SUBJECT_CONTAINS: "INB Summary with Daily Reporting",
  SLACK_WEBHOOK:    "",
  DROP_ALERT_PCT:   20,
};

const SHEETS = {
  DAILY_FUNNEL:    "daily_funnel",
  MTD_BY_SOURCE:   "mtd_by_source",
  TODAY_BY_SOURCE: "today_by_source",
  DOD_COMPARISON:  "dod_comparison",
  MTD_ASSETS:      "mtd_assets",
  TODAY_ASSETS:    "today_assets",
  PARSE_LOG:       "parse_log",
};

const FUNNEL_METRICS = [
  "Gross_lead","Lead Created-PB","Selection","Email_Verified",
  "Redirected_to_Grip","PAN Verified","Address Verified",
  "Bank Account Added","Selfie Capture","Signature Done",
  "AOF Done","Demat Account added","UCC_VERIFIED",
  "First_Payment","First_Payment_Amount",
  "Unique_Paying_Cus","Total_Payment","Total_Payment_Amount",
];

function norm(s) { return String(s).toLowerCase().replace(/[\s_\-]/g,"").trim(); }

// ── WEB APP ENDPOINT ────────────────────────────────────────
// Deploy as: Web App → Execute as Me → Anyone can access
function doGet(e) {
  const ss = SpreadsheetApp.openById(CFG.SHEET_ID);
  const result = {};

  [SHEETS.DAILY_FUNNEL, SHEETS.MTD_BY_SOURCE, SHEETS.TODAY_BY_SOURCE,
   SHEETS.DOD_COMPARISON, SHEETS.MTD_ASSETS, SHEETS.TODAY_ASSETS].forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet || sheet.getLastRow() < 2) { result[name] = []; return; }
    const data = sheet.getDataRange().getValues();
    const headers = data[0].map(h => String(h).trim());
    result[name] = data.slice(1).map(row => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i]; });
      return obj;
    });
  });

  result.last_updated = new Date().toISOString();
  result.status = "ok";

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

// ── MAIN PARSER ─────────────────────────────────────────────
function parseINBSummaryEmail() {
  const ss  = SpreadsheetApp.openById(CFG.SHEET_ID);
  const log = getOrCreate(ss, SHEETS.PARSE_LOG);
  ensureLogHeader(log);

  const query   = `subject:"${CFG.SUBJECT_CONTAINS}" newer_than:2d`;
  const threads = GmailApp.search(query, 0, 20);

  if (!threads.length) { logRow(log,"WARN","No matching emails","",""); return; }

  const allMessages = [];
  threads.forEach(t => t.getMessages().forEach(m => allMessages.push(m)));
  allMessages.sort((a, b) => b.getDate() - a.getDate());

  let latestMsg = null;
  for (const m of allMessages) {
    const body = m.getBody() || m.getPlainBody() || "";
    if (body.trim().length > 100) { latestMsg = m; break; }
  }

  if (!latestMsg) { logRow(log,"WARN","No non-empty email found","",""); return; }

  try {
    const emailDate = latestMsg.getDate();
    const rawHtml = latestMsg.getBody() || latestMsg.getPlainBody() || "";
    logRow(log,"INFO","Processing latest email", emailDate, latestMsg.getSubject());

    const tables = extractAllTables(rawHtml);
    if (!tables.length) { logRow(log,"WARN","No tables found", emailDate, ""); return; }

    // Clear + rewrite — latest email is single source of truth
    [SHEETS.DAILY_FUNNEL, SHEETS.MTD_BY_SOURCE, SHEETS.TODAY_BY_SOURCE,
     SHEETS.DOD_COMPARISON, SHEETS.MTD_ASSETS, SHEETS.TODAY_ASSETS].forEach(name => {
      clearDataRows(ss, name);
    });

    tables.forEach((tbl, i) => {
      const role = classifyTable(tbl);
      logRow(log,"INFO",`Table ${i+1}: ${role}`, emailDate, JSON.stringify(tbl.headers).slice(0,120));
      switch (role) {
        case "DAILY_FUNNEL":    storeDailyFunnel(ss, tbl, emailDate); break;
        case "MTD_BY_SOURCE":   storeSourceMetrics(ss, SHEETS.MTD_BY_SOURCE, tbl, emailDate, "mtd"); break;
        case "TODAY_BY_SOURCE": storeSourceMetrics(ss, SHEETS.TODAY_BY_SOURCE, tbl, emailDate, "today"); break;
        case "DOD_COMPARISON":  storeDoDComparison(ss, tbl, emailDate); break;
        case "MTD_ASSETS":      storeAssets(ss, SHEETS.MTD_ASSETS, tbl, emailDate, "wide"); break;
        case "TODAY_ASSETS":    storeAssets(ss, SHEETS.TODAY_ASSETS, tbl, emailDate, "narrow"); break;
      }
    });

    if (CFG.SLACK_WEBHOOK) checkAndAlert(ss, emailDate);
  } catch (err) {
    logRow(log,"ERROR", err.message, latestMsg.getDate(), err.stack || "");
  }
}

// ── HTML TABLE EXTRACTOR ────────────────────────────────────
function extractAllTables(html) {
  const results = [];
  if (!html || typeof html !== "string") return results;

  html = html.replace(/=\r?\n/g,"").replace(/=3D/gi,"=")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h,16)));

  const tableRx = /<table[\s\S]*?<\/table>/gi;
  let m;
  while ((m = tableRx.exec(html)) !== null) {
    const rows = [];
    const rowRx = /<tr[\s\S]*?<\/tr>/gi;
    let rm;
    while ((rm = rowRx.exec(m[0])) !== null) {
      const cells = [];
      const cellRx = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cm;
      while ((cm = cellRx.exec(rm[0])) !== null) {
        cells.push(stripTags(cm[1]).trim());
      }
      if (cells.length) rows.push(cells);
    }
    if (rows.length >= 2) results.push({ headers: rows[0], rows: rows.slice(1) });
  }
  return results;
}

function stripTags(html) {
  if (!html) return "";
  return html.replace(/<[^>]+>/g,"").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").trim();
}

// ── TABLE CLASSIFIER ────────────────────────────────────────
function classifyTable(tbl) {
  const h0 = norm(tbl.headers[0] || "");
  const allH = tbl.headers.map(norm).join("|");

  if (h0 === "index" && /^\d{4}-\d{2}-\d{2}$/.test((tbl.headers[1]||"").trim()))
    return "DAILY_FUNNEL";

  if (h0 === "index" && (allH.includes("appbureau") || allH.includes("apphomepage")))
    return tbl.rows.length >= 15 ? "MTD_BY_SOURCE" : "TODAY_BY_SOURCE";

  if (h0 === "pbdate" || h0 === "pb_date")
    return "DOD_COMPARISON";

  if (h0 === "partnernamegrouped" || h0 === "partnername_grouped") {
    return tbl.headers.some(h => /^\d{4}-\d{2}-\d{2}$/.test(h.trim())) ? "MTD_ASSETS" : "TODAY_ASSETS";
  }

  if (allH.includes("amount") && allH.includes("partnernamegrouped"))
    return "TODAY_ASSETS";

  return "UNKNOWN";
}

// ── STORAGE FUNCTIONS ───────────────────────────────────────
function storeDailyFunnel(ss, tbl, emailDate) {
  const sheet = getOrCreate(ss, SHEETS.DAILY_FUNNEL);
  const dateCols = [];
  tbl.headers.forEach((h, i) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(h.trim())) dateCols.push({ idx: i, date: h.trim() });
  });
  if (!dateCols.length) return;

  const metricMap = {};
  tbl.rows.forEach(row => {
    const label = (row[0]||"").trim();
    if (label && norm(label) !== "total") metricMap[label] = row;
  });

  ensureHeader(sheet, ["date", ...FUNNEL_METRICS, "ingested_at"]);

  dateCols.forEach(({ idx, date }) => {
    const rowData = [date];
    FUNNEL_METRICS.forEach(metric => {
      const found = Object.keys(metricMap).find(k => norm(k) === norm(metric));
      rowData.push(found ? parseNum(metricMap[found][idx]) : "");
    });
    rowData.push(new Date().toISOString());
    upsert(sheet, date, rowData, 0);
  });
}

function storeSourceMetrics(ss, sheetName, tbl, emailDate, period) {
  const sheet = getOrCreate(ss, sheetName);
  const sources = tbl.headers.slice(1);
  ensureHeader(sheet, ["date","period","metric", ...sources, "ingested_at"]);
  const dateStr = Utilities.formatDate(emailDate, "Asia/Kolkata", "yyyy-MM-dd");

  tbl.rows.forEach(row => {
    const metric = (row[0]||"").trim();
    if (!metric || norm(metric) === "total") return;
    const key = `${dateStr}|${period}|${metric}`;
    const values = [dateStr, period, metric, ...row.slice(1).map(parseNum), new Date().toISOString()];
    upsertComposite(sheet, key, values, [0,1,2]);
  });
}

function storeDoDComparison(ss, tbl, emailDate) {
  const sheet = getOrCreate(ss, SHEETS.DOD_COMPARISON);
  ensureHeader(sheet, ["pb_date","kyc_completed","total_payment","total_payment_amount","ingested_at"]);
  tbl.rows.forEach(row => {
    const d = (row[0]||"").trim();
    if (!d) return;
    upsert(sheet, d, [d, parseNum(row[1]), parseNum(row[2]), parseNum(row[3]), new Date().toISOString()], 0);
  });
}

function storeAssets(ss, sheetName, tbl, emailDate, format) {
  const sheet = getOrCreate(ss, sheetName);
  if (format === "wide") {
    ensureHeader(sheet, ["partner","date","amount","ingested_at"]);
    const dateCols = [];
    tbl.headers.forEach((h,i) => { if (/^\d{4}-\d{2}-\d{2}$/.test(h.trim())) dateCols.push({idx:i,date:h.trim()}); });
    tbl.rows.forEach(row => {
      const partner = (row[0]||"").trim();
      if (!partner || norm(partner)==="total") return;
      dateCols.forEach(({idx,date}) => {
        upsertComposite(sheet, `${partner}|${date}`, [partner,date,parseNum(row[idx]),new Date().toISOString()], [0,1]);
      });
    });
  } else {
    ensureHeader(sheet, ["date","partner","amount","ingested_at"]);
    const dateStr = Utilities.formatDate(emailDate, "Asia/Kolkata", "yyyy-MM-dd");
    tbl.rows.forEach(row => {
      const partner = (row[0]||"").trim();
      if (!partner || norm(partner)==="total") return;
      upsertComposite(sheet, `${dateStr}|${partner}`, [dateStr,partner,parseNum(row[1]),new Date().toISOString()], [0,1]);
    });
  }
}

// ── HELPERS ─────────────────────────────────────────────────
function clearDataRows(ss, name) {
  const s = ss.getSheetByName(name);
  if (s && s.getLastRow() > 1) s.deleteRows(2, s.getLastRow()-1);
}

function getOrCreate(ss, name) { return ss.getSheetByName(name) || ss.insertSheet(name); }

function ensureHeader(sheet, header) {
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(header);
    sheet.getRange(1,1,1,header.length).setFontWeight("bold").setBackground("#1a1a2e").setFontColor("#fff");
    sheet.setFrozenRows(1);
  }
}

function ensureLogHeader(sheet) { ensureHeader(sheet, ["timestamp","level","message","email_date","detail"]); }

function logRow(sheet, level, msg, date, detail) {
  sheet.appendRow([new Date().toISOString(), level, msg, date?String(date):"", detail]);
}

function parseNum(v) {
  if (v === undefined || v === null || v === "") return "";
  const n = parseFloat(String(v).replace(/,/g,""));
  return isNaN(n) ? v : n;
}

function upsert(sheet, keyVal, rowValues, keyCol) {
  const data = sheet.getDataRange().getValues();
  for (let i=1; i<data.length; i++) {
    if (String(data[i][keyCol]).trim() === String(keyVal).trim()) {
      sheet.getRange(i+1,1,1,rowValues.length).setValues([rowValues]);
      return;
    }
  }
  sheet.appendRow(rowValues);
}

function upsertComposite(sheet, compositeKey, rowValues, keyCols) {
  const data = sheet.getDataRange().getValues();
  for (let i=1; i<data.length; i++) {
    const rk = keyCols.map(c => String(data[i][c]).trim()).join("|");
    if (rk === compositeKey) {
      sheet.getRange(i+1,1,1,rowValues.length).setValues([rowValues]);
      return;
    }
  }
  sheet.appendRow(rowValues);
}

// ── SLACK ALERT ─────────────────────────────────────────────
function checkAndAlert(ss, emailDate) {
  try {
    const sheet = ss.getSheetByName(SHEETS.DAILY_FUNNEL);
    if (!sheet || sheet.getLastRow() < 3) return;
    const data = sheet.getDataRange().getValues();
    const rows = data.slice(1).sort((a,b) => String(a[0]).localeCompare(String(b[0])));
    if (rows.length < 2) return;

    const prev = rows[rows.length-2], curr = rows[rows.length-1];
    const alerts = [];
    for (let c=1; c<=13; c++) {
      const p = parseFloat(prev[c])||0, l = parseFloat(curr[c])||0;
      if (p>10 && l<p) {
        const drop = ((p-l)/p*100).toFixed(1);
        if (parseFloat(drop) > CFG.DROP_ALERT_PCT)
          alerts.push(`⚠️ *${FUNNEL_METRICS[c-1]}*: -${drop}% DoD (${p}→${l})`);
      }
    }
    if (!alerts.length) return;

    UrlFetchApp.fetch(CFG.SLACK_WEBHOOK, {
      method:"post", contentType:"application/json",
      payload: JSON.stringify({ text: `🚨 *KYC Funnel Alert — ${Utilities.formatDate(emailDate,"Asia/Kolkata","yyyy-MM-dd")}*\n${alerts.join("\n")}` })
    });
  } catch(e) { Logger.log("Slack error: "+e.message); }
}

// ── TRIGGER ─────────────────────────────────────────────────
function installTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction()==="parseINBSummaryEmail")
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("parseINBSummaryEmail").timeBased().everyHours(1).create();
  Logger.log("✅ Trigger installed: hourly");
}

// ── TEST ────────────────────────────────────────────────────
function testParseLatestEmail() {
  const threads = GmailApp.search(`subject:"${CFG.SUBJECT_CONTAINS}" newer_than:3d`, 0, 1);
  if (!threads.length) { Logger.log("No email found."); return; }
  const msg = threads[0].getMessages()[0];
  const tables = extractAllTables(msg.getBody());
  Logger.log(`Found ${tables.length} tables`);
  tables.forEach((t,i) => {
    Logger.log(`  Table ${i+1} [${classifyTable(t)}]: ${t.headers.length} cols × ${t.rows.length} rows`);
    Logger.log(`    Headers: ${t.headers.slice(0,5).join(" | ")}`);
  });
}
