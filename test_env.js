require('dotenv').config();
const imaps = require('imap-simple');
const { simpleParser } = require('mailparser');
const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, 'data.json');
const SUBJECT_CONTAINS = 'INB Summary with Daily Reporting';

const FUNNEL_METRICS = [
  "Gross_lead", "Lead Created-PB", "Selection", "Email_Verified",
  "Redirected_to_Grip", "PAN Verified", "Address Verified",
  "Bank Account Added", "Selfie Capture", "Signature Done",
  "AOF Done", "Demat Account added", "UCC_VERIFIED",
  "First_Payment", "First_Payment_Amount",
  "Unique_Paying_Cus", "Total_Payment", "Total_Payment_Amount"
];

function norm(s) { return String(s).toLowerCase().replace(/[\s_\-]/g, "").trim(); }

// Database helpers
function loadDB() {
  if (fs.existsSync(DATA_FILE)) {
    try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) {}
  }
  return {
    daily_funnel: [],
    mtd_by_source: [],
    today_by_source: [],
    dod_comparison: [],
    mtd_assets: [],
    today_assets: [],
    last_updated: ""
  };
}

function saveDB(db) {
  db.last_updated = new Date().toISOString();
  db.status = 'ok';
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

function upsert(array, matchKey, newObj) {
  const idx = array.findIndex(item => String(item[matchKey]) === String(newObj[matchKey]));
  if (idx >= 0) array[idx] = newObj;
  else array.push(newObj);
}

function upsertComposite(array, matchKeys, newObj) {
  const idx = array.findIndex(item => matchKeys.every(k => String(item[k]) === String(newObj[k])));
  if (idx >= 0) array[idx] = newObj;
  else array.push(newObj);
}

function parseNum(v) {
  if (v === undefined || v === null || v === "") return "";
  const n = parseFloat(String(v).replace(/,/g, ""));
  return isNaN(n) ? v : n;
}

// Table Extractors
function extractAllTables(html) {
  const results = [];
  if (!html) return results;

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
        cells.push(cm[1].replace(/<[^>]+>/g,"").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").trim());
      }
      if (cells.length) rows.push(cells);
    }
    if (rows.length >= 2) results.push({ headers: rows[0], rows: rows.slice(1) });
  }
  return results;
}

function classifyTable(tbl) {
  const h0 = norm(tbl.headers[0] || "");
  const allH = tbl.headers.map(norm).join("|");

  if (h0 === "index" && /^\d{4}-\d{2}-\d{2}$/.test((tbl.headers[1]||"").trim())) return "DAILY_FUNNEL";
  if (h0 === "index" && (allH.includes("appbureau") || allH.includes("apphomepage"))) return tbl.rows.length >= 15 ? "MTD_BY_SOURCE" : "TODAY_BY_SOURCE";
  if (h0 === "pbdate" || h0 === "pb_date") return "DOD_COMPARISON";
  if (h0 === "partnernamegrouped" || h0 === "partnername_grouped") return tbl.headers.some(h => /^\d{4}-\d{2}-\d{2}$/.test(h.trim())) ? "MTD_ASSETS" : "TODAY_ASSETS";
  if (allH.includes("amount") && allH.includes("partnernamegrouped")) return "TODAY_ASSETS";
  return "UNKNOWN";
}

// Processing Logic
function processEmail(html, emailDate, db) {
  const tables = extractAllTables(html);
  if (!tables.length) { console.log('No tables found in this email.'); return; }

  // Clear MTD Data because latest email is source of truth
  db.daily_funnel = [];
  db.dod_comparison = [];
  db.today_by_source = [];
  db.mtd_by_source = [];
  db.today_assets = [];
  db.mtd_assets = [];

  tables.forEach((tbl, i) => {
    const role = classifyTable(tbl);
    // console.log(`Table ${i+1}: ${role}`);
    if (role === "DAILY_FUNNEL") storeDailyFunnel(db.daily_funnel, tbl);
    else if (role === "MTD_BY_SOURCE") storeSourceMetrics(db.mtd_by_source, tbl, emailDate, "mtd");
    else if (role === "TODAY_BY_SOURCE") storeSourceMetrics(db.today_by_source, tbl, emailDate, "today");
    else if (role === "DOD_COMPARISON") storeDoDComparison(db.dod_comparison, tbl);
    else if (role === "MTD_ASSETS") storeAssets(db.mtd_assets, tbl, emailDate, "wide");
    else if (role === "TODAY_ASSETS") storeAssets(db.today_assets, tbl, emailDate, "narrow");
  });
}

function storeDailyFunnel(arr, tbl) {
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

  dateCols.forEach(({ idx, date }) => {
    const obj = { date, ingested_at: new Date().toISOString() };
    FUNNEL_METRICS.forEach(m => {
      const foundKey = Object.keys(metricMap).find(k => norm(k) === norm(m));
      const mdbKey = m.toLowerCase().replace(/[\s-]/g, '_');
      obj[mdbKey] = foundKey ? parseNum(metricMap[foundKey][idx]) : 0;
    });
    upsert(arr, 'date', obj);
  });
}

function storeSourceMetrics(arr, tbl, emailDate, period) {
  const sources = tbl.headers.slice(1);
  const dateStr = emailDate.toISOString().split('T')[0];

  tbl.rows.forEach(row => {
    const metric = (row[0]||"").trim();
    if (!metric || norm(metric) === "total") return;
    const obj = { date: dateStr, period, metric, ingested_at: new Date().toISOString() };
    sources.forEach((s, idx) => {
      const niceKey = s.toLowerCase().replace(/[\s_\-]/g,"");
      obj[niceKey] = parseNum(row[idx+1]);
    });
    upsertComposite(arr, ['date', 'period', 'metric'], obj);
  });
}

function storeDoDComparison(arr, tbl) {
  tbl.rows.forEach(row => {
    const d = (row[0]||"").trim();
    if (!d) return;
    upsert(arr, 'pb_date', {
      pb_date: d,
      kyc_completed: parseNum(row[1]),
      total_payment: parseNum(row[2]),
      total_payment_amount: parseNum(row[3]),
      ingested_at: new Date().toISOString()
    });
  });
}

function storeAssets(arr, tbl, emailDate, format) {
  if (format === "wide") {
    const dateCols = [];
    tbl.headers.forEach((h, i) => { if (/^\d{4}-\d{2}-\d{2}$/.test(h.trim())) dateCols.push({ idx: i, date: h.trim() }); });
    tbl.rows.forEach(row => {
      const partner = (row[0]||"").trim();
      if (!partner || norm(partner)==="total") return;
      dateCols.forEach(({ idx, date }) => {
        upsertComposite(arr, ['partner', 'date'], {
          partner, date, amount: parseNum(row[idx]), ingested_at: new Date().toISOString()
        });
      });
    });
  } else {
    const dateStr = emailDate.toISOString().split('T')[0];
    tbl.rows.forEach(row => {
      const partner = (row[0]||"").trim();
      if (!partner || norm(partner)==="total") return;
      upsertComposite(arr, ['date', 'partner'], {
        date: dateStr, partner, amount: parseNum(row[1]), ingested_at: new Date().toISOString()
      });
    });
  }
}

// ── MAIN RUNNER ──────────────────────────────────────────────────
async function run() {
  const config = {
    imap: {
      user: process.env.IMAP_USER,
      password: process.env.IMAP_PASSWORD,
      host: process.env.IMAP_HOST || 'imap.gmail.com',
      port: process.env.IMAP_PORT || 993,
      tls: true,
      authTimeout: 3000,
      tlsOptions: { rejectUnauthorized: false }
    }
  };

  if (!config.imap.user || !config.imap.password) {
    console.error("Missing IMAP_USER or IMAP_PASSWORD in .env file.");
    process.exit(1);
  }

  console.log('Connecting to IMAP...');
  let conn;
  try {
    conn = await imaps.connect(config);
    await conn.openBox('INBOX');

    const sinceDate = new Date();
    sinceDate.setDate(sinceDate.getDate() - 3); // Look back 3 days just in case

    const searchCriteria = [
      ['HEADER', 'SUBJECT', SUBJECT_CONTAINS],
      ['SINCE', sinceDate]
    ];
    const fetchOptions = { bodies: ['HEADER', 'TEXT', ''], struct: true, markSeen: false };
    
    console.log(`Searching for "${SUBJECT_CONTAINS}" emails since ${sinceDate.toDateString()}...`);
    const messages = await conn.search(searchCriteria, fetchOptions);

    if (!messages.length) {
      console.log('No matching emails found.');
      conn.end();
      return;
    }

    // Sort by newest
    messages.sort((a,b) => b.attributes.date - a.attributes.date);
    const latestMsg = messages[0];
    console.log(`Found email from ${latestMsg.attributes.date.toDateString()}`);

    const all = latestMsg.parts.find(p => p.which === '');
    const id = latestMsg.attributes.uid;
    const idHeader = "Imap-Id: "+id+"\r\n";
    
    // Parse raw email
    const mail = await simpleParser(idHeader + all.body);

    const db = loadDB();
    processEmail(mail.html || mail.textAsHtml || mail.text, latestMsg.attributes.date, db);
    saveDB(db);
    
    console.log('✅ Successfully pulled and parsed data into data.json!');

  } catch (err) {
    console.error("Error:", err);
  } finally {
    if (conn) conn.end();
  }
}

// run();


const db = loadDB();
processEmail(`
<html><body>
<h3>Table 1: Daily Funnel</h3>
<table>
<tr><th>index</th><th>2026-05-01</th><th>2026-05-02</th></tr>
<tr><td>Gross_lead</td><td>2407</td><td>2216</td></tr>
<tr><td>UCC_VERIFIED</td><td>34</td><td>39</td></tr>
<tr><td>Total_Payment_Amount</td><td>5436160</td><td>2773279</td></tr>
</table>

<h3>Table 2: MTD Source</h3>
<table>
<tr><th>index</th><th>appbureau</th><th>webhomepage</th></tr>
<tr><td>Gross_lead</td><td>3200</td><td>2400</td></tr>
<tr><td>UCC_VERIFIED</td><td>48</td><td>38</td></tr>
</table>

<h3>Table 5: MTD Assets</h3>
<table>
<tr><th>partnername_grouped</th><th>2026-05-01</th><th>2026-05-02</th></tr>
<tr><td>Lendingkart</td><td>15000</td><td>20000</td></tr>
<tr><td>Paisalo</td><td>5000</td><td>6000</td></tr>
</table>
</body></html>
`, new Date('2026-05-02T10:00:00Z'), db);
saveDB(db);
console.log('Test logic executed. data.json created.');
