// Runs AI-written T3 (3D kit) code against a recording stand-in and prints where each named part ends up.
// Reads the page's HTML from stdin, prints one line of JSON. It never touches a browser or the network.
const vm = require('vm');
let html = '';
process.stdin.on('data', d => { html += d; });
process.stdin.on('end', () => {
  const code = html.replace(/^[\s\S]*?<script>/, '').replace(/<\/script>[\s\S]*$/, '');
  const parts = [];
  function node(name, pos, parent) {
    const n = { name, local: pos || [0, 0, 0], parent, set: false, position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; n.set = true; return this; } } };
    n.world = () => { const b = parent && parent.world ? parent.world() : [0, 0, 0]; const p = n.set ? [n.position.x, n.position.y, n.position.z] : n.local; return [b[0] + p[0], b[1] + p[1], b[2] + p[2]]; };
    return n;
  }
  const root = node('root', [0, 0, 0], null);
  const rec = kind => (parent, a, b, c, d) => {
    const o = (kind === 'group' ? a : kind === 'limb' || kind === 'tube' ? d : d || c) || {};
    let pos = o.pos;
    if (kind === 'limb' && !pos && Array.isArray(a) && Array.isArray(b)) pos = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    if (kind === 'tube' && !pos && Array.isArray(a)) pos = [0, a.reduce((s, q) => s + q[1], 0) / a.length, 0];
    const n = node(o.name, pos, parent); parts.push(n); return n;
  };
  const T3 = { stage: () => ({ root, ui() {}, onSelect() {} }), part: rec('part'), blob: rec('blob'), lathe: rec('lathe'), limb: rec('limb'), tube: rec('tube'), group: (p, o) => node(o && o.name, o && o.pos, p) };
  const THREE = new Proxy(function () {}, { get: (_, k) => (k === 'Vector3' ? function (x, y, z) { return { x, y, z, set() { return this; } }; } : function () { return {}; }), construct() { return {}; } });
  const sandbox = { T3, THREE, document: { querySelector() { return {}; }, getElementById() { return {}; } }, window: {}, console: { log() {} }, Math, setTimeout() {}, requestAnimationFrame() {} };
  vm.createContext(sandbox);
  try { vm.runInContext(code, sandbox, { timeout: 2000 }); } catch (e) { console.log(JSON.stringify({ error: 1 })); return; }
  const named = parts.filter(p => p.name).map(p => ({ name: String(p.name), y: +p.world()[1].toFixed(3) }));
  const ys = parts.map(p => p.world()[1]);
  console.log(JSON.stringify({ total: parts.length, minY: ys.length ? Math.min(...ys) : 0, maxY: ys.length ? Math.max(...ys) : 0, named }));
});
