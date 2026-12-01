(() => {
  'use strict';
  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const STORAGE_KEY = 'gc-staff-os-auth-v5-ahslifnthiwfkmaswjno';
  const HANDOFF_KEY = 'gc-staff-os-session-handoff-v1';
  const form = document.getElementById('loginForm');
  const emailInput = document.getElementById('loginEmail');
  const passwordInput = document.getElementById('loginPassword');
  const message = document.getElementById('loginMsg');
  const button = document.getElementById('loginBtn');
  let client = null;
  let busy = false;

  const show = (value) => { if (message) message.textContent = String(value || ''); };
  const setBusy = (value, label) => {
    busy = Boolean(value);
    if (button) { button.disabled = busy; button.textContent = label || (busy ? 'پەیوەندی بە سیستەمەوە…' : 'چوونەژوورەوە'); }
  };
  const waitForSdk = async () => {
    const start = Date.now();
    while (!window.supabase?.createClient && Date.now() - start < 10000) {
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    if (!window.supabase?.createClient) throw new Error('پەیوەندی Supabase ئامادە نییە. تکایە پەڕەکە نوێ بکەرەوە.');
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession:true, autoRefreshToken:true, detectSessionInUrl:true, storageKey:STORAGE_KEY }
    });
  };
  const STAFF_VERIFY_URL = `${SUPABASE_URL}/functions/v1/staff-auth-verify`;
  const verifyStaff = async (session) => {
    if (!session?.access_token || !session?.user?.id) throw new Error('Session ـی هەژمار بەردەست نییە.');
    const response = await fetch(STAFF_VERIFY_URL, {
      method: 'GET',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}`, Accept: 'application/json' },
      cache: 'no-store'
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.authorized !== true || !payload?.staff?.id) {
      if (response.status === 401) throw new Error('Session ـی هەژمار پشتڕاست نەکراوەتەوە. تکایە دووبارە بچۆ ژوورەوە.');
      if (response.status === 403) throw new Error('ئەم هەژمارە مافی چوونەژوورەوەی Staff OS ـی نییە یان چالاک نییە.');
      throw new Error(payload?.error || payload?.message || 'پشکنینی دەستگەیشتنی Staff سەرکەوتوو نەبوو.');
    }
    const staff = payload.staff;
    if (String(staff.id) !== String(session.user.id) || staff.is_active !== true) {
      throw new Error('هەژماری Staff پشتڕاست نەکرایەوە. تکایە پەیوەندی بە بەڕێوەبەرەوە بکە.');
    }
    return staff;
  };
  const openConsole = (session) => {
    // Safari can finish the Auth storage write after the next document starts.
    // Carry the already Staff-verified session through same-origin sessionStorage;
    // tokens never enter the URL or page history.
    try {
      if (session?.access_token && session?.refresh_token) {
        sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_at: session.expires_at,
          expires_in: session.expires_in,
          token_type: session.token_type,
          user: session.user,
        }));
      }
    } catch {}
    location.replace('/staff-os-v5.html?staff_login=success');
  };
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const email = String(emailInput?.value || '').trim().toLowerCase();
    const password = String(passwordInput?.value || '');
    if (!email) { show('تکایە ئیمەیلی هەژماری Staff بنووسە.'); emailInput?.focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { show('فۆرماتی ئیمەیل دروست نییە.'); emailInput?.focus(); return; }
    if (!password) { show('تکایە وشەی نهێنی بنووسە.'); passwordInput?.focus(); return; }
    setBusy(true);
    show('چوونەژوورەوە پشکنین دەکرێت…');
    try {
      if (!client) await waitForSdk();
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      const session = data?.session || (await client.auth.getSession()).data?.session;
      await verifyStaff(session);
      openConsole(session);
    } catch (error) {
      const raw = String(error?.message || '');
      if (/invalid login credentials/i.test(raw)) show('ئیمەیل یان وشەی نهێنی هەڵەیە.');
      else if (/email not confirmed/i.test(raw)) show('ئیمەیلی هەژمارەکەت پشتڕاست نەکراوەتەوە.');
      else if (/too many requests|rate limit/i.test(raw)) show('هەوڵی زۆر دراوە؛ کەمێک چاوەڕێ بکە.');
      else if (/failed to fetch|network|load failed/i.test(raw)) show('پەیوەندی ئینتەرنێت یان Supabase کێشەی هەیە.');
      else show(raw || 'چوونەژوورەوە سەرکەوتوو نەبوو.');
      try { if (client) await client.auth.signOut({ scope:'local' }); } catch {}
      setBusy(false);
    }
  });

  // Do not auto-restore an old session on page load. The old V5 entry used to
  // redirect immediately to its legacy login when a stale browser session existed.
  // Keep the isolated login visible until the user explicitly submits credentials.
  waitForSdk()
    .then(() => {
      const handoffFailed = new URLSearchParams(location.search).get('handoff') === 'failed';
      show(handoffFailed
        ? 'چوونەژوورەوە پشتڕاست بوو، بەڵام Session بۆ کۆنسۆڵ نەگەیشت. تکایە جارێکی تر بچۆ ژوورەوە.'
        : 'ئامادەی چوونەژوورەوە. ئیمەیل و وشەی نهێنی بنووسە.');
    })
    .catch(error => show(error.message || 'Supabase ئامادە نییە.'));
})();
