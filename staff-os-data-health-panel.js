(() => {
  'use strict';
  if (window.__gcDataHealthPanelV2) return;
  window.__gcDataHealthPanelV2 = true;

  const ENDPOINT = 'https://ahslifnthiwfkmaswjno.supabase.co/functions/v1/staff-data-health';
  const KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const number = (value) => new Intl.NumberFormat('en-US').format(Number(value || 0));
  let loading = false;
  let lastDashboard = null;
  // render() is triggered by DOM mutations. After a failed read, wait before
  // asking the backend again instead of retrying on every mutation.
  const RETRY_AFTER_FAILURE_MS = 60000;
  let retryAt = 0;

  const gotoTab = (tab) => {
    const button = document.querySelector(
      'body.gc-staff-os-shell #app .gc-side .nav-btn[data-tab="' + tab + '"]'
    );
    if (button) button.click();
  };

  // "WhatsApp 0" inside a Kurdish line: each name stays next to its own count (no-break space),
  // and each pair is isolated (U+2068…U+2069) so the dots between them keep right-to-left order.
  const channelCount = (name, count) => '\u2068' + name + '\u00a0' + number(count) + '\u2069';
  const metric = (label, value, detail, tone) =>
    '<div class="gc-action-metric" data-tone="' + esc(tone || 'normal') + '">' +
      '<span>' + esc(label) + '</span><strong>' + number(value) + '</strong>' +
      '<small>' + esc(detail || '') + '</small></div>';

  async function render(force) {
    const view = document.getElementById('view');
    const title = document.getElementById('pageTitle');
    if (!view || !title || view.dataset.gcView !== 'overview') return;
    if (loading || (!force && view.querySelector('[data-gc-action-center]'))) return;
    if (!force && Date.now() < retryAt) return;
    // Claim the read before the first await. The overview paints in several
    // steps and each step calls render() again; they must share this read.
    loading = true;

    try {
      const session = (await window.gcSupabase?.auth?.getSession?.())?.data?.session;
      if (!session?.access_token) return;
      const response = await fetch(ENDPOINT, {
        headers: { Authorization: 'Bearer ' + session.access_token, apikey: KEY },
        cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      if (!view.isConnected || view.dataset.gcView!=='overview' || (await window.gcSupabase?.auth?.getSession?.())?.data?.session?.user?.id!==session.user?.id)return;
      if (!response.ok || !data.quality || !data.workflow) {
        throw new Error(data.error || 'نەتوانرا دۆخی سیستەم بخوێندرێتەوە.');
      }

      const q = data.quality;
      const w = data.workflow;
      const failedByChannel = w.notifications_failed_by_channel || {};
      const pending = Number(w.excel_review_pending || 0);
      const failed = Number(w.notifications_failed || 0);
      const held = Number(w.shipments_on_hold || 0);
      const qualityIssues = Number(q.missing_gc || 0) +
        Number(q.missing_mode || 0) +
        Number(q.missing_operational_status || 0) +
        Number(q.missing_timeline || 0) +
        Number(q.stale_72h || 0);
      const needsAttention = pending + failed + held + qualityIssues;
      const card = document.createElement('section');
      card.className = 'gc-action-center';
      card.setAttribute('data-gc-action-center', '1');
      card.innerHTML =
        '<div class="gc-action-center-head">' +
          '<div><div class="gc-action-center-kicker">Globall Cloud · دۆخی سیستەم</div>' +
          '<h3 class="gc-action-center-title">ناوەندی کردارە پێویستەکان</h3>' +
          '<div class="gc-action-center-sub">کورتەی دۆخی بارەکان، پشکنینی Excel و ئاگادارکردنەوەکان، ڕاستەوخۆ لە سێرڤەرەوە</div></div>' +
          '<span class="gc-action-center-live"' + (needsAttention ? ' data-tone="warning">پێویستی بە پشکنینە' : '>ڕاستەوخۆ · ئامادەیە') + '</span>' +
          '<button type="button" class="gc-action-center-refresh" data-gc-action-refresh>نوێکردنەوە ↻</button>' +
        '</div>' +
        '<div class="gc-action-center-grid">' +
          (w.can_review===false?'':metric('ڕیزی Excel بۆ پشکنین', pending, 'چاوەڕێی پشکنین یان ڕێکخستنی ستوون', pending ? 'warning' : 'normal')) +
          (w.can_monitor===false?'':metric('ئاگادارکردنەوەی سەرنەکەوتوو', failed, [channelCount('ئیمەیل', failedByChannel.email), channelCount('WhatsApp', failedByChannel.whatsapp), channelCount('SMS', failedByChannel.sms)].join(' · '), failed ? 'danger' : 'normal')) +
          metric('بار لەسەر ڕاگرتن', held, 'ڕاگیراوە · چاوەڕێی پێداچوونەوەی ستاف', held ? 'warning' : 'normal') +
          metric('بارە کۆنەکان', q.stale_72h, 'بێ نوێکردنەوە زیاتر لە 72 کاتژمێر', q.stale_72h ? 'warning' : 'normal') +
          metric('بێ کۆدی GC', q.missing_gc, 'پێویستە بە کڕیارەوە ببەسترێنەوە', q.missing_gc ? 'warning' : 'normal') +
          metric('بێ شێوازی گواستنەوە', q.missing_mode, 'ئاسمانی · دەریایی · وشکانی', q.missing_mode ? 'warning' : 'normal') +
          metric('بێ مێژووی ڕووداو', q.missing_timeline, 'هیچ ڕووداوێکی بۆ تۆمار نەکراوە', q.missing_timeline ? 'warning' : 'normal') +
          metric('ئەرکی کراوە', q.tasks_open, 'کارە تەواونەکراوەکان', q.tasks_open ? 'normal' : 'normal') +
        '</div>' +
        '<div class="gc-action-center-foot">' +
          '<div class="gc-action-center-note">ئەم پانێڵە تەنها دۆخەکە پیشان دەدات: هیچ شتێک پەسەند ناکات و هیچ ئیمەیل، WhatsApp یان SMS ـێک نانێرێت. پێش هەر کردارێک خۆت بیپشکنە.</div>' +
          '<div class="gc-action-center-actions">' +
            (pending ? '<button type="button" data-gc-action-tab="excel-review">پشکنینی Excel (' + number(pending) + ')</button>' : '') +
            (held || q.stale_72h || q.missing_timeline ? '<button type="button" data-gc-action-tab="shipments">پشکنینی بارەکان</button>' : '') +
            (q.tasks_open ? '<button type="button" data-gc-action-tab="alerts">ئاگاداری و ئەرک</button>' : '') +
          '</div>' +
        '</div>';
      view.querySelector('[data-gc-action-center]')?.remove();
      view.appendChild(card);
      lastDashboard = data.generated_at || null;
      retryAt = 0;
      card.querySelector('[data-gc-action-refresh]')?.addEventListener('click', () => {
        card.remove();
        void render(true);
      });
      card.querySelectorAll('[data-gc-action-tab]').forEach((button) => {
        button.addEventListener('click', () => gotoTab(button.getAttribute('data-gc-action-tab')));
      });
    } catch (error) {
      retryAt = Date.now() + RETRY_AFTER_FAILURE_MS;
      console.warn('[Globall Cloud] action center unavailable:', error?.message || error);
    } finally {
      loading = false;
    }
  }

  const observer = new MutationObserver(() => {
    const view = document.getElementById('view');
    if (!view || !document.getElementById('pageTitle')) return;
    if (view.dataset.gcView === 'overview' &&
        !view.querySelector('[data-gc-action-center]')) void render(false);
  });
  if (document.body) observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void render(false);
  });
  setTimeout(() => void render(false), 1600);
  setInterval(() => void render(false), 30000);
})();