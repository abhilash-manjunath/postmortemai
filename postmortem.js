(function () {
  'use strict';
  const notes = document.getElementById('notes');
  const report = document.getElementById('report');
  const local = document.getElementById('generate-local');
  const ai = document.getElementById('generate-ai');
  const consent = document.getElementById('ai-consent');
  const code = document.getElementById('beta-code');
  const status = document.getElementById('generate-status');
  const copyStatus = document.getElementById('copy-status');
  const copy = document.getElementById('copy');
  const download = document.getElementById('download');

  function markdownText(value) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/[\\#*_{}\[\]()!|~]/g, '\\$&').replace(/[\x60]/g, '\\$&');
  }
  function localDraft(value) {
    const lines = value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const timed = lines.filter(x => /^(?:\d{1,2}:\d{2}|\[\d{1,2}:\d{2}\])/.test(x));
    const impact = lines.find(x => /^(impact|customer impact)\s*[:\u2013\u2014-]/i.test(x));
    const hypothesis = lines.find(x => /(?:suspected cause|possible cause|hypothesis)/i.test(x));
    return [
      '# Incident postmortem - local preview (not AI)',
      '> Unverified draft. Review all details before sharing.',
      '## Summary\nAn operational incident was recorded. Confirm service and scope against authoritative telemetry.',
      '## Impact\n' + (impact ? markdownText(impact) : 'Impact not established.'),
      '## Timeline\n' + (timed.length ? timed.map(x => '- ' + markdownText(x)).join('\n') : '- No timestamped events found.'),
      '## Hypotheses\n' + (hypothesis ? markdownText(hypothesis) + '\nUnverified.' : 'No cause established.'),
      '## Follow-up actions\n- Verify timeline against monitoring records.\n- Confirm customer impact.\n- Assign owners and deadlines.',
      '## Review status\nLocal preview only; human engineering review required.'
    ].join('\n\n') + '\n';
  }
  function setBusy(busy) {
    [notes, local, ai, code, consent, report, copy, download].forEach(el => { el.disabled = busy; });
  }
  function replaceDraft(markdown) {
    report.value = markdown;
    copyStatus.textContent = '';
  }
  local.addEventListener('click', () => {
    const value = notes.value.trim();
    if (!value) { status.textContent = 'Add incident notes first.'; return; }
    replaceDraft(localDraft(value));
    status.textContent = 'Local preview generated. Edit the Markdown before sharing.';
  });
  ai.addEventListener('click', async () => {
    const value = notes.value.trim();
    if (value.length < 30 || value.length > 12000) {
      status.textContent = 'Enter 30 to 12,000 characters of sanitized incident notes.'; return;
    }
    if (!code.value) { status.textContent = 'Enter your private beta access code.'; return; }
    if (!consent.checked) { status.textContent = 'Confirm the sanitized-data consent first.'; return; }
    setBusy(true);
    status.textContent = 'Generating an AI draft...';
    const timer = new AbortController();
    const timeout = setTimeout(() => timer.abort(), 35000);
    try {
      const res = await fetch('/api/postmortem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Postmortem-Access-Code': code.value },
        body: JSON.stringify({ notes: value, consent: true }),
        cache: 'no-store',
        signal: timer.signal,
        redirect: 'error'
      });
      const data = await res.json();
      if (!res.ok || typeof data.markdown !== 'string' || !data.markdown.trim()) {
        status.textContent = typeof data.message === 'string' ? data.message : 'AI draft unavailable. Try the local preview.';
        return;
      }
      replaceDraft(data.markdown);
      status.textContent = 'AI draft generated. Check facts, hypotheses and proposed actions; edit the Markdown before sharing.';
    } catch {
      status.textContent = 'AI generation unavailable. Your existing draft is unchanged; you can use the local preview.';
    } finally {
      clearTimeout(timeout);
      setBusy(false);
      // Never persist the beta code. Re-enter for subsequent requests.
      code.value = '';
      consent.checked = false;
    }
  });
  copy.addEventListener('click', async () => {
    if (!report.value.trim()) { copyStatus.textContent = 'Generate a draft first.'; return; }
    try {
      await navigator.clipboard.writeText(report.value);
      copyStatus.textContent = 'Copied edited draft.';
    } catch {
      report.focus();
      report.select();
      copyStatus.textContent = 'Draft selected. Use Ctrl+C or Cmd+C.';
    }
  });
  download.addEventListener('click', () => {
    if (!report.value.trim()) { copyStatus.textContent = 'Generate a draft first.'; return; }
    const url = URL.createObjectURL(new Blob([report.value], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'postmortem-draft.md';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    copyStatus.textContent = 'Markdown downloaded.';
  });
})();
