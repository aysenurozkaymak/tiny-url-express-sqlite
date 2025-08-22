/* public/dashboard.js
   URL Shortener Dashboard (UMD Chart.js ile)
   Notlar:
   - <script src="/vendor/chart.umd.min.js" defer></script>  // ÖNCE
   - <script src="/dashboard.js" defer></script>             // SONRA
*/

(function main() {
  // ---- Boot / UI ----
  const boot = document.getElementById('boot');
  const sections = document.querySelectorAll('.topbar, .card, .foot');
  const tblBody = document.querySelector('#linksTable tbody');
  const msg = document.getElementById('createMsg');
  const form = document.getElementById('createForm');
  const urlInput = document.getElementById('urlInput');
  const codeInput = document.getElementById('codeInput');
  const refreshBtn = document.getElementById('refreshBtn');
  const chartCanvas = document.getElementById('hitsChart'); // <canvas id="hitsChart"></canvas> olmalı
  let chart = null;

  // Global error yakalayıcı (beyaz ekran vs.)
  window.addEventListener('error', (e) => {
    if (boot) boot.innerHTML = `❌ Hata: ${e.message}`;
    console.error('GLOBAL ERROR:', e.error || e.message);
  });

  function showUI() {
    if (boot) boot.remove();
    sections.forEach((el) => el.removeAttribute('hidden'));
  }

  // Eğer admin token vb. gerekiyorsa burada header ekleyebilirsin
  function addAuth(init = {}) {
    // const token = 'yourSecret';
    // return { ...init, headers: { ...(init.headers||{}), 'x-admin-token': token } };
    return init;
  }

  // ---- Data ----
  async function fetchList() {
    try {
      const res = await fetch('/api/list', addAuth());
      if (!res.ok) throw new Error(`/api/list ${res.status}`);
      const rows = await res.json();

      renderTable(rows);
      renderChart(rows);
      showUI();

      if (rows.length === 0 && tblBody) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td colspan="5" style="text-align:center;opacity:.7">Henüz kayıt yok.</td>`;
        tblBody.appendChild(tr);
      }
    } catch (err) {
      if (boot) boot.innerHTML = `❌ /api/list yüklenemedi: ${err.message}`;
      console.error(err);
    }
  }

  // ---- Table ----
  function renderTable(rows) {
    if (!tblBody) return;
    tblBody.innerHTML = '';

    rows.forEach((r) => {
      const tr = document.createElement('tr');
      const shortUrl = `${location.protocol}//${location.host}/${r.code}`;
      tr.innerHTML = `
        <td><span class="badge">${r.code}</span></td>
        <td class="url">${escapeHtml(r.url)}</td>
        <td>${Number(r.hits || 0)}</td>
        <td><small>${fmtDate(r.created_at)}</small></td>
        <td class="actions">
          <button data-act="open" data-url="${shortUrl}">Aç</button>
          <button data-act="copy" data-url="${shortUrl}">Kopyala</button>
          <button class="btn-danger" data-act="delete" data-code="${r.code}">Sil</button>
        </td>
      `;
      tblBody.appendChild(tr);
    });
  }

  // ---- Chart ----
  function renderChart(rows) {
    if (!chartCanvas) return;

    if (typeof window.Chart === 'undefined') {
      console.warn('Chart.js yüklenemedi, grafik atlanıyor.');
      return;
    }

    const top = [...rows].sort((a, b) => (b.hits || 0) - (a.hits || 0)).slice(0, 10);
    const labels = top.map((x) => x.code);
    const values = top.map((x) => Number(x.hits || 0));

    if (chart) chart.destroy();
    chart = new Chart(chartCanvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Hits',
            data: values
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false
      }
    });
  }

  // ---- Actions (table buttons) ----
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;

    const act = btn.dataset.act;
    if (act === 'open') {
      const u = btn.dataset.url;
      if (u) window.open(u, '_blank', 'noopener,noreferrer');
    } else if (act === 'copy') {
      try {
        await navigator.clipboard.writeText(btn.dataset.url || '');
        const old = btn.textContent;
        btn.textContent = 'Kopyalandı!';
        setTimeout(() => (btn.textContent = old), 1200);
      } catch (err) {
        console.error('Kopyalama hatası:', err);
      }
    } else if (act === 'delete') {
      const code = btn.dataset.code;
      if (!code) return;
      if (!confirm(`${code} silinsin mi?`)) return;

      try {
        const res = await fetch(`/api/links/${encodeURIComponent(code)}`, addAuth({ method: 'DELETE' }));
        if (!res.ok) throw new Error(`DELETE ${res.status}`);
        fetchList();
      } catch (err) {
        console.error('Silme hatası:', err);
        alert('Silme başarısız.');
      }
    }
  });

  // ---- Create form ----
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (msg) msg.textContent = '';

      const payload = { url: (urlInput?.value || '').trim() };
      const cc = (codeInput?.value || '').trim();
      if (cc) payload.customCode = cc;

      if (!payload.url) {
        if (msg) msg.textContent = 'Lütfen bir URL girin.';
        return;
      }

      try {
        const res = await fetch('/shorten', addAuth({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }));

        if (res.ok) {
          const j = await res.json();
          if (msg) msg.innerHTML = `✅ <a href="${j.short}" target="_blank" rel="noopener"> ${j.short}</a>`;
          form.reset();
          fetchList();
        } else {
          const err = await res.json().catch(() => ({ error: 'Hata' }));
          if (msg) msg.textContent = `❌ ${err.error || 'Hata'}`;
        }
      } catch (err) {
        if (msg) msg.textContent = `❌ Ağ hatası`;
        console.error(err);
      }
    });
  }

  if (refreshBtn) {
    refreshBtn.addEventListener('click', fetchList);
  }

  // ---- Utils ----
  function fmtDate(d) {
    try {
      return new Date(d).toLocaleString();
    } catch {
      return '-';
    }
  }
  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // ---- Start ----
  fetchList();
})();
