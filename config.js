// Public settings for cloud sync. Both values are safe to publish: the key is
// Supabase's public "publishable"/anon key, and every row is protected by
// row-level security so each signed-in user only sees their own data.
// Leave them empty to run without sync.
window.TT_CONFIG = {
  supabaseUrl: '',
  supabaseKey: '',
};
