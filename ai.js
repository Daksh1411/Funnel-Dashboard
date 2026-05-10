// ── AI ANALYST (HUGGING FACE INTERFACE) ──
export function openAISettings() {
  document.getElementById('hfTokenInput').value = localStorage.getItem('hf_token') || '';
  document.getElementById('hfModelInput').value = localStorage.getItem('hf_model') || 'meta-llama/Meta-Llama-3-8B-Instruct';
  document.getElementById('aiSettingsModal').style.display = 'flex';
}

export function closeAISettings() { document.getElementById('aiSettingsModal').style.display = 'none'; }
export function saveAISettings() {
  localStorage.setItem('hf_token', document.getElementById('hfTokenInput').value.trim());
  localStorage.setItem('hf_model', document.getElementById('hfModelInput').value);
  closeAISettings();
  alert('AI Settings Saved Successfully!');
}

async export function generateAI_Insights() {
  const token = localStorage.getItem('hf_token');
  const model = localStorage.getItem('hf_model') || 'meta-llama/Meta-Llama-3-8B-Instruct';
  
  if (!token) {
    alert("Please click '⚙️ AI Setup' and add your Hugging Face API key first.");
    openAISettings();
    return;
  }
  
  if (!DAYS.length) {
    alert("Please upload data first!");
    return;
  }

  const btn = document.getElementById('btnGenerateAI');
  const out = document.getElementById('aiInsightsText');
  btn.textContent = "Analyzing data...";
  btn.style.opacity = 0.5;
  btn.disabled = true;
  out.innerHTML = `<div style="display:flex;align-items:center;gap:10px;height:100%;color:var(--text2)">
      <div style="width:16px;height:16px;border:2px solid var(--accent3);border-top:2px solid transparent;border-radius:50%;animation:spin 1s linear infinite;"></div>
      Feeding data to ${model.split('/')[1]}... This may take up to 20s if the model is waking up.
    </div>
    <style>@keyframes spin { 100% { transform: rotate(360deg); } }</style>`;

  try {
    // 1. Build a dense data synthesis for the prompt context
    const recentFunnel = DATES.slice(-2).map((d, i) => {
      const gLead = D.gross_lead.slice(-2)[i];
      const ucc = D.ucc_verified.slice(-2)[i];
      const vol = D.total_payment_amount.slice(-2)[i];
      return `Date: ${d} | Leads: ${gLead} | KYC Completed: ${ucc} | KYC CVR: ${gLead?((ucc/gLead)*100).toFixed(1):0}% | Payment Vol: ₹${vol}`;
    }).join('\n');
    
    // We get top 3 drops in the funnel between yesterday and today
    const funnelSteps = ["gross_lead","lead_created_pb","selection","email_verified","pan_verified","bank_account_added","selfie_capture","signature_done","aof_done","ucc_verified"];
    const stepDiffs = funnelSteps.map(step => {
      if (D[step].length < 2) return null;
      const tValue = D[step][D[step].length-1];
      const yValue = D[step][D[step].length-2];
      const pctDrop = yValue ? ((tValue-yValue)/yValue * 100).toFixed(1) : 0;
      return { step, current: tValue, pctDrop: parseFloat(pctDrop) };
    }).filter(x => x);

    const systemPrompt = `You are a Senior Product Manager at Paisabazaar Wealth. Your job is to analyze the daily KYC Funnel and Payment data.
Be concise, highly analytical, and strategic. Do NOT use markdown. Do NOT use pleasantries. Just list 3 highly impactful operational bullet points.
Format as exactly 3 bullet points separated by newlines. Start directly with the insights.

LATEST DATA SNAPSHOT (Last 2 Days):
${recentFunnel}

KEY STAGE DOD CHANGES:
${stepDiffs.map(x => `${x.step}: ${x.pctDrop}% (Current: ${x.current})`).join('\n')}
`;

    // Construct request
    // Llama 3 specifically wants <|begin_of_text|><|start_header_id|>system<|end_header_id|>\n\n... format
    // But we'll try a generic approach compatible with basic instruct models first, unless it's strictly llama format.
    // To be safe and broadly compatible, we'll format it as User: [Prompt] \n Assistant:
    const finalPrompt = `User:\n${systemPrompt}\nProvide exactly 3 strategic bullet points about the funnel bottlenecks and immediate actions.\n\nAssistant:\n`;

    const res = await fetch(`https://api-inference.huggingface.co/models/${model}`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        inputs: finalPrompt,
        parameters: { max_new_tokens: 300, temperature: 0.2, return_full_text: false }
      })
    });

    const body = await res.json();
    if (body.error) throw new Error(body.error);
    
    let textResult = Array.isArray(body) ? body[0].generated_text : body.generated_text;
    textResult = textResult.replace(finalPrompt, "").trim();

    // Format plain text into HTML bullets
    const bullets = textResult.split('\n').filter(s => s.trim().length > 5);
    out.innerHTML = `<ul style="list-style-type:none;padding:0;margin:0;display:flex;flex-direction:column;gap:12px;">
      ${bullets.map(b => `<li style="display:flex;gap:10px;align-items:flex-start">
         <span style="color:var(--accent3);margin-top:2px">✦</span>
         <span style="line-height:1.5">${b.replace(/^[-\*\d\.]+\s*/, '')}</span>
       </li>`).join('')}
    </ul>`;

  } catch(err) {
    out.innerHTML = `<div class="text-danger">⚠️ Error: ${err.message}<br><span class="text-muted text-xs">If it says "loading", wait 15s and try again (Hugging Face is waking up the model). Check console.</span></div>`;
    console.error(err);
  } finally {
    btn.textContent = "Generate Deep Insights";
    btn.style.opacity = 1;
    btn.disabled = false;
  }
}
