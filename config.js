// Настройки сайта. Здесь разрешено указывать только публичный Supabase anon/publishable key.
// НИКОГДА не вставляй сюда service_role / secret key.
const SUPABASE_URL = 'https://jbywhitbrnkbqdzdxyjn.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'sb_publishable_bM6V47HwRhkU9352v0iSrA_btNR3uon';
// Полный адрес опубликованного сайта, обязательно со слешем в конце.
// Пример: https://username.github.io/minecraft-server-portal/
const PORTAL_BASE_URL = 'https://github.com/car-toha/site/';
window.PORTAL_BASE_URL = PORTAL_BASE_URL;
if (SUPABASE_URL.startsWith('https://') && SUPABASE_ANON_KEY.length > 30 && PORTAL_BASE_URL.startsWith('https://')) {
  window.portalSupabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
}
