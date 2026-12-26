// Hash router with query state. No server rewrites needed; works from any subfolder.
//   #/                     -> { path: '/', name: 'home' }
//   #/c/20261201-fx04      -> route '/c/:id' -> params { id }
//   #/?sport=baseball&q=rc -> query URLSearchParams
// Pure helpers (parseHash, matchRoute, buildHash) work in node; createRouter needs window.

/** Split "#/a/b?x=1" into { path: '/a/b', search: 'x=1' }. A hash not starting with "/" (e.g. "#t=token") gives path "/" and raw. */
export function splitHash(hash = '') {
  let h = String(hash).replace(/^#/, '');
  if (!h.startsWith('/')) return { path: '/', search: '', raw: h };
  const i = h.indexOf('?');
  const path = i < 0 ? h : h.slice(0, i);
  const search = i < 0 ? '' : h.slice(i + 1);
  h = path.replace(/\/{2,}/g, '/');
  return { path: h.length > 1 ? h.replace(/\/$/, '') : h, search, raw: '' };
}

/** Percent-decoding that never throws: a malformed address keeps its raw text, which then matches no card. */
function decode(s) { try { return decodeURIComponent(s); } catch { return s; } }

function compile(pattern) {
  const keys = [];
  const re = pattern === '*' ? /^.*$/ : new RegExp(`^${pattern.replace(/\/$/, '').replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\/:([A-Za-z_][\w]*)(\?)?/g, (_, k, opt) => { keys.push(k); return opt ? '(?:/([^/]+))?' : '/([^/]+)'; })
    .replace(/\*$/, '.*')}/?$`);
  return { re, keys };
}

/**
 * Match a path against routes [{path:'/c/:id', name:'item'}, ...]. First match wins.
 * Returns { route, name, params } or null.
 */
export function matchRoute(path, routes) {
  for (const r of routes) {
    if (!r._c) Object.defineProperty(r, '_c', { value: compile(r.path), enumerable: false });
    const m = r._c.re.exec(path === '' ? '/' : path);
    if (m) {
      const params = {};
      r._c.keys.forEach((k, i) => { if (m[i + 1] !== undefined) params[k] = decode(m[i + 1]); });
      return { route: r, name: r.name || r.path, params };
    }
  }
  return null;
}

/** Parse a full hash into a location object. */
export function parseHash(hash, routes = []) {
  const { path, search, raw } = splitHash(hash);
  const m = matchRoute(path, routes);
  return {
    hash: String(hash || ''),
    path,
    name: m ? m.name : null,
    params: m ? m.params : {},
    route: m ? m.route : null,
    query: new URLSearchParams(search),
    search,
    raw,
  };
}

/** buildHash('/c/x', {q:'a b', sport:['x','y']}) -> "#/c/x?q=a+b&sport=x&sport=y". Accepts string / URLSearchParams / object. */
export function buildHash(path = '/', query) {
  let qs = '';
  if (query instanceof URLSearchParams) qs = query.toString();
  else if (typeof query === 'string') qs = query.replace(/^[?#]/, '');
  else if (query && typeof query === 'object') {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
      for (const x of Array.isArray(v) ? v : [v]) p.append(k, String(x));
    }
    qs = p.toString();
  }
  const p = path.startsWith('/') ? path : `/${path}`;
  return `#${p}${qs ? `?${qs}` : ''}`;
}

/** Fill a route pattern: href('/c/:id', {id:'x'}) -> "#/c/x". */
export function href(pattern, params = {}, query) {
  const path = pattern.replace(/:([A-Za-z_]\w*)\??/g, (_, k) => (params[k] == null ? '' : encodeURIComponent(params[k]))).replace(/\/+$/, '') || '/';
  return buildHash(path, query);
}

/**
 * createRouter({ routes, onChange, win }) -> router
 *   router.start()                 parse the current hash, call onChange, listen to hashchange
 *   router.stop()
 *   router.current                 last parsed location
 *   router.navigate(path, query?, {replace?})
 *   router.setQuery(queryOrPatch, {replace = true, merge = false})  keep the path, update the query
 *   router.href(pattern, params, query)
 * onChange(location, previous) is called for every change (including the initial one).
 */
export function createRouter({ routes = [], onChange = () => {}, win = globalThis.window } = {}) {
  let current = null;
  let listening = false;

  const handle = () => {
    const prev = current;
    current = parseHash(win.location.hash, routes);
    onChange(current, prev);
  };

  const set = (hash, replace) => {
    if (win.location.hash === hash) return;
    if (replace) {
      const url = `${win.location.pathname}${win.location.search}${hash}`;
      win.history.replaceState(win.history.state, '', url);
      handle(); // replaceState fires no hashchange
    } else {
      win.location.hash = hash;
    }
  };

  return {
    get current() { return current; },
    start() {
      if (!listening) { win.addEventListener('hashchange', handle); listening = true; }
      handle();
      return this;
    },
    stop() { win.removeEventListener('hashchange', handle); listening = false; },
    navigate(path, query, { replace = false } = {}) { set(buildHash(path, query), replace); },
    setQuery(query, { replace = true, merge = false } = {}) {
      const loc = current || parseHash(win.location.hash, routes);
      let q = query;
      if (merge && query && typeof query === 'object' && !(query instanceof URLSearchParams)) {
        const p = new URLSearchParams(loc.search);
        for (const [k, v] of Object.entries(query)) {
          p.delete(k);
          if (v == null || v === '') continue;
          for (const x of Array.isArray(v) ? v : [v]) p.append(k, String(x));
        }
        q = p;
      }
      set(buildHash(loc.path, q), replace);
    },
    href,
  };
}
