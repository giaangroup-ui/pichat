export function emitter() {
  const map = new Map();
  return {
    on(ev, cb) { if (!map.has(ev)) map.set(ev, new Set()); map.get(ev).add(cb); return () => map.get(ev).delete(cb); },
    emit(ev, data) { for (const cb of map.get(ev) || []) { try { cb(data); } catch (e) { console.warn('[pichat] listener', ev, e); } } },
  };
}
export const rid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16)));
export const extOf = (name = '', mime = '') => {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name);
  if (m) return m[1].toLowerCase();
  return (mime.split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
};
