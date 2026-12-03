(() => {
  'use strict';

  const API = 'https://ahslifnthiwfkmaswjno.supabase.co/functions/v1/public-track';
  const $ = (selector) => document.querySelector(selector);
  const code = $('#code');
  const go = $('#go');
  const result = $('#result');
  const err = $('#err');

  if (!code || !go || !result || !err) return;

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>\"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '\"': '&quot;',
    "'": '&#39;',
  }[char]));

  const formatDate = (value) => value
    ? new Date(value).toLocaleString('ku-IQ', { dateStyle: 'medium', timeStyle: 'short' })
    : '—';

  const mapUrl = (shipment) => {
    const lat = Number(shipment.current_lat ?? shipment.dest_lat ?? shipment.origin_lat);
    const lng = Number(shipment.current_lng ?? shipment.dest_lng ?? shipment.origin_lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const delta = 0.08;
    const params = new URLSearchParams({
      bbox: `${lng - delta},${lat - delta},${lng + delta},${lat + delta}`,
      layer: 'mapnik',
      marker: `${lat},${lng}`,
    });
    return `https://www.openstreetmap.org/export/embed.html?${params.toString()}`;
  };

  const render = (data) => {
    const shipment = data.shipment || {};
    const events = [...(data.events || [])].sort(
      (a, b) => new Date(a.occurred_at || 0) - new Date(b.occurred_at || 0),
    );
    const steps = events.length
      ? events.map((event) => `
        <div class="event">
          <div class="dot"></div>
          <div>
            <b>${escapeHtml(event.title || event.status_key || 'Update')}</b>
            <div class="note">${escapeHtml(event.note || event.location_label || '')}</div>
            ${Array.isArray(event.photos) && event.photos.length ? `
              <div class="photos">
                ${event.photos.map((photo) => `<img loading="lazy" src="${escapeHtml(photo)}" alt="Shipment evidence">`).join('')}
              </div>` : ''}
          </div>
          <small>${escapeHtml(formatDate(event.occurred_at))}</small>
        </div>`).join('')
      : '<div class="note">هێشتا public tracking event زیاد نەکراوە.</div>';
    const map = mapUrl(shipment);
    result.hidden = false;
    result.innerHTML = `
      <div class="summary">
        <div class="metric"><span>GC</span><strong>${escapeHtml(data.customer_code || '—')}</strong></div>
        <div class="metric"><span>دۆخ</span><strong>${escapeHtml(shipment.operational_status || shipment.transport_mode || 'tracking')}</strong></div>
        <div class="metric"><span>شوێنی ئێستا</span><strong>${escapeHtml(shipment.current_location_label || shipment.dest_key || '—')}</strong></div>
        <div class="metric"><span>ETA</span><strong>${escapeHtml(formatDate(shipment.eta))}</strong></div>
      </div>
      <div class="card" style="margin-top:13px">
        <div style="font-weight:900">${escapeHtml(shipment.origin_key || '—')} → ${escapeHtml(shipment.dest_key || '—')}</div>
        <div class="note">${escapeHtml(shipment.type || shipment.transport_mode || '')}${shipment.weight_kg ? ` · ${escapeHtml(shipment.weight_kg)} kg` : ''}${shipment.items_count ? ` · ${escapeHtml(shipment.items_count)} packages` : ''}</div>
        <div class="timeline">${steps}</div>
        ${map ? `<div class="map"><iframe loading="lazy" src="${map}" title="Shipment map"></iframe></div>` : ''}
      </div>`;
  };

  const run = async () => {
    const query = code.value.trim().toUpperCase();
    err.textContent = '';
    result.hidden = true;
    if (!/^GC-\d{1,6}$/.test(query)) {
      err.textContent = 'تکایە GC code ـێکی دروست بنووسە.';
      return;
    }
    go.disabled = true;
    go.textContent = 'پشکنین…';
    try {
      const response = await fetch(`${API}?id=${encodeURIComponent(query)}`, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Shipment not found');
      render(data);
    } catch (error) {
      err.textContent = error.message || 'Tracking failed';
    } finally {
      go.disabled = false;
      go.textContent = 'Track';
    }
  };

  go.addEventListener('click', run);
  code.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      run();
    }
  });

  const initialId = new URLSearchParams(window.location.search).get('id');
  if (initialId) {
    code.value = initialId;
    run();
  }
})();
