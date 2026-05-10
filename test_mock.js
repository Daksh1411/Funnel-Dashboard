const fs = require('fs');

// Simple mocked HTML email structure based on the v2 specification
const mockHtml = `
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
`;

// Extract processing logic from fetch_emails.js
const { execSync } = require('child_process');

function extractCode() {
  const code = fs.readFileSync('fetch_emails.js', 'utf8');
  return code;
}

// I will just use eval or require to test it. Wait, fetch_emails.js has `run()`. Let me comment it out for the test.
let code = extractCode();
code = code.replace('run();', '// run();');
fs.writeFileSync('test_env.js', code + `\n
const db = loadDB();
processEmail(\`${mockHtml}\`, new Date('2026-05-02T10:00:00Z'), db);
saveDB(db);
console.log('Test logic executed. data.json created.');
`);
