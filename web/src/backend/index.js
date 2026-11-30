/** Chọn backend: Supabase (thật) hoặc demo (chỉ khi build QA — nhánh này bị tree-shake trong production). */
export async function loadBackend() {
  if (import.meta.env.VITE_DEMO_MODE === 'true') {
    const m = await import('./demo.js');
    return m.createDemoBackend();
  }
  const m = await import('./supabase.js');
  return m.createSupabaseBackend();
}
