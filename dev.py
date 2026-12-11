"""Dev helper: builds onward.user.js from app/dist/index.html (run `pnpm build` in app/ first) and skin.css, then serves this folder on 127.0.0.1:8097.
The userscript swaps K-Hub's dashboard for Onward and restyles every other K-Hub page, inside the student's own browser session."""
import json, pathlib, http.server, functools, time
here = pathlib.Path(__file__).parent
HEAD = """// ==UserScript==
// @name         Onward for K-Hub
// @description  Opens K-Hub on your next piece of work, with hand-in built in, and restyles the other pages. Add ?classic=1 for the normal dashboard.
// @match        https://khub.mc.pshs.edu.ph/*
// @run-at       document-start
// @grant        none
// ==/UserScript==
"""
# Dashboard: the swap waits for the full page load (K-Hub's own scripts may still be loading before that). The old
# dashboard is hidden meanwhile, and if the app has drawn nothing 5 seconds after the swap the loader falls back to
# the classic dashboard. Every other page: a stylesheet only, plus a small dock. K-Hub's page and forms are untouched.
BODY = r"""(function () {
  const HTML = %s, SKIN = %s;
  const SKIN_AND_EMBED = SKIN + 'nav.navbar,.drawer,.drawer-toggles,#page-header,#page-footer,footer,.secondary-navigation,.activity-navigation,#theme_boost-drawers-courseindex,.btn-footer-popover,[data-region="footer-container-popover"]{display:none!important}#page,#page.drawers{margin:0!important;padding:0!important}#page.drawers .main-inner,.main-inner{margin:0 auto!important;padding:16px!important;max-width:820px!important}';
  // Inside an Onward pane: K-Hub's own page with its chrome hidden, so a lesson, file or quiz reads as part of the workspace.
  if (window.top !== window) {
    let mine = false; try { mine = window.parent.document.documentElement.dataset.onward === '1'; } catch {}
    if (mine) { const st = document.createElement('style'); st.textContent = SKIN_AND_EMBED; (document.documentElement || document).appendChild(st); }
    return;
  }
  window.__onward = 1; // tells the one-time loader that this file was read
  const root = () => document.documentElement, log = m => console.log('Onward: ' + m);
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  // K-Hub lands on "My courses" after sign-in, so that page opens Onward too (it has its own Courses tab).
  if (/^\/my\/?(index\.php|courses\.php)?$/.test(location.pathname) && !/classic/.test(location.search)) return dashboard();
  skin();

  function dashboard() {
    const errs = []; addEventListener('error', e => errs.push(e.message + ' @' + String(e.filename).split('/').pop().slice(0, 40) + ':' + (e.lineno || '') + ':' + (e.colno || '')));
    addEventListener('securitypolicyviolation', e => errs.push('CSP ' + e.violatedDirective + ' ' + e.blockedURI));
    // The reason survives the trip to the classic dashboard, so a failure can be read afterwards: sessionStorage['onward.bail'].
    const bail = why => { console.error('Onward: gave up, ' + why); try { sessionStorage.setItem('onward.bail', why + ' | ' + errs.slice(0, 5).join(' | ')); } catch {} root().style.visibility = ''; location.replace('/my/?classic=1'); };
    const hide = () => root() && (root().style.visibility = 'hidden');
    hide() || document.addEventListener('readystatechange', hide, {once: true});
    const swap = () => {
      try {
        log('page loaded, swapping');
        const doc = new DOMParser().parseFromString(HTML, 'text/html');
        const code = [...doc.querySelectorAll('script')].map(s => { const t = s.textContent; s.remove(); return t; }).join(';');
        root().replaceChildren(document.adoptNode(doc.head), document.adoptNode(doc.body));
        root().style.visibility = '';
        const s = document.createElement('script'); s.textContent = code; document.body.appendChild(s);
        log('app script added');
        setTimeout(() => {
          const app = document.getElementById('app');
          if (!app || !app.childElementCount) bail('nothing drawn after 5 s (app element ' + (app ? 'present' : 'missing') + ', started ' + (root().dataset.onward || 'no') + ', scripts ' + code.length + ')');
          else log('running');
        }, 5000);
      } catch (e) { bail(String(e)); }
    };
    if (document.readyState === 'complete') swap(); else window.addEventListener('load', swap, {once: true});
    setTimeout(() => { if (root().style.visibility === 'hidden') bail('page never finished loading'); }, 20000);
  }

  function skin() {
    const plain = get('onward.plain') === '1';
    const DOCK = '#onward-dock{position:fixed;left:50%%;bottom:18px;transform:translateX(-50%%);z-index:1040;display:flex;gap:4px;padding:4px;border-radius:999px;max-width:calc(100vw - 24px);font:600 15px/20px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:rgba(255,255,255,.72);color:#000;backdrop-filter:blur(24px) saturate(180%%);-webkit-backdrop-filter:blur(24px) saturate(180%%);box-shadow:0 8px 30px rgba(0,0,0,.18),inset 0 0 0 1px rgba(128,128,128,.25)}'
      + '#onward-dock a,#onward-dock button{display:flex;align-items:center;min-height:44px;padding:0 16px;border-radius:999px;border:0;background:none;color:inherit;font:inherit;text-decoration:none;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '#onward-dock a.next{background:#0071e3;color:#fff;flex:0 1 auto;min-width:0;display:block;line-height:44px}#onward-dock button{color:#6e6e73;font-weight:500}'
      + '#onward-net{position:fixed;left:50%%;bottom:78px;transform:translateX(-50%%);z-index:1040;max-width:calc(100vw - 24px);padding:10px 16px;border-radius:18px;background:#d70015;color:#fff;font:600 15px/20px -apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.25)}#onward-net[hidden]{display:none}'
      + '@media (prefers-color-scheme:dark){#onward-dock{background:rgba(40,40,42,.72);color:#fff}#onward-dock button{color:#98989f}}@media print{#onward-dock,#onward-net{display:none}}';
    const st = document.createElement('style'); st.id = 'onward-skin'; st.textContent = (plain ? '' : SKIN) + DOCK;
    (root() || document).appendChild(st);
    const ready = () => {
      // Where this page sits in the student's queue: back to its task, and on to the next unread item.
      const id = (location.search.match(/[?&]id=(\d+)/) || [])[1], inMod = /^\/mod\//.test(location.pathname);
      let tasks = [], back = '/my/', next;
      try { tasks = JSON.parse(get('onward.data')).TASKS || []; } catch {}
      if (inMod && id) for (const t of tasks) {
        if (t.id === id) back = '/my/#task-' + id;
        const i = (t.steps || []).findIndex(s => s[2] && (s[2].match(/[?&]id=(\d+)/) || [])[1] === id);
        if (i >= 0) { back = '/my/#task-' + t.id; next = t.steps[i + 1]; }
      }
      const dock = document.createElement('nav'); dock.id = 'onward-dock'; dock.setAttribute('aria-label', 'Onward');
      const link = (text, href, cls) => { const a = document.createElement('a'); a.textContent = text; a.href = href; if (cls) a.className = cls; dock.appendChild(a); };
      link('‹ Onward', back);
      if (next && next[2]) link('Next: ' + next[0], next[2], 'next');
      const b = document.createElement('button'); b.type = 'button'; b.textContent = plain ? 'Glass look' : 'Plain look';
      b.onclick = () => { try { plain ? localStorage.removeItem('onward.plain') : localStorage.setItem('onward.plain', '1'); } catch {} location.reload(); };
      dock.appendChild(b);
      const net = document.createElement('div'); net.id = 'onward-net'; net.setAttribute('role', 'alert');
      const OFF = 'No connection. Keep this page open, your answers are still on it.';
      const paint = () => { net.hidden = navigator.onLine; net.textContent = OFF; };
      document.body.append(dock, net); paint();
      addEventListener('online', paint); addEventListener('offline', paint);
      // Sending a form with no connection swaps the page for a browser error and the answers go with it. Hold it instead.
      document.addEventListener('submit', e => {
        if (navigator.onLine) return;
        e.preventDefault(); e.stopImmediatePropagation();
        net.hidden = false; net.textContent = 'Not sent: no connection. Your answers are still on this page. Press the button again once you are back online.';
      }, true);
      // Keep the K-Hub session alive while the tab is in use, so a long quiz or essay is not signed out under you.
      setInterval(() => {
        const k = window.M && M.cfg && M.cfg.sesskey;
        if (k && !document.hidden && navigator.onLine) fetch('/lib/ajax/service.php?sesskey=' + k + '&info=core_session_touch', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify([{index: 0, methodname: 'core_session_touch', args: {}}])}).catch(() => {});
      }, 9e5);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, {once: true}); else ready();
  }
})();
"""
RAW = 'https://raw.githubusercontent.com/AllMites/onward-khub/main/onward.user.js'

def build():
    html = (here / 'app/dist/index.html').read_text(encoding='utf-8')
    css = (here / 'skin.css').read_text(encoding='utf-8')
    # Tampermonkey updates when @version goes up. Version = newest edit time of the sources, so it only moves when they do.
    t = time.gmtime(max((here / f).stat().st_mtime for f in ('app/dist/index.html', 'skin.css', 'dev.py')))
    meta = f'// @version      1.{time.strftime("%Y%m%d.%H%M", t)}\n// @updateURL    {RAW}\n// @downloadURL  {RAW}\n// @grant'
    (here / 'onward.user.js').write_text(HEAD.replace('// @grant', meta) + BODY % (json.dumps(html), json.dumps(css)), encoding='utf-8')
    # Install this one once. It loads onward.user.js from disk on every page, so a rebuild needs no re-paste.
    # Needs "Allow access to file URLs" on the Tampermonkey extension (Chrome, Edge). Firefox cannot read local files.
    # If the file could not be read the loader says so on the page, instead of silently doing nothing.
    (here / 'onward.loader.user.js').write_text(HEAD.replace('// @grant', '// @require      ' + (here / 'onward.user.js').as_uri() + '\n// @grant') + LOADER, encoding='utf-8')

LOADER = """(function () {
  if (window.top !== window || window.__onward) return;
  const say = () => {
    const d = document.createElement('div');
    d.setAttribute('role', 'alert');
    d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;padding:14px 16px;border-radius:16px;background:#1c1c1e;color:#fff;font:15px/21px -apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35)';
    d.textContent = 'Onward is installed but Tampermonkey could not read its file. Open your browser\\'s Extensions page, Tampermonkey, Details, switch on "Allow access to file URLs", then reload this page.';
    document.body.appendChild(d);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', say, {once: true}); else say();
})();
"""

class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):  # lets a K-Hub tab load the dev build for testing; nothing else may
        self.send_header('Access-Control-Allow-Origin', 'https://khub.mc.pshs.edu.ph')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def do_OPTIONS(self):
        self.send_response(204); self.end_headers()
    def do_GET(self):
        build()  # always serve a userscript that matches the app build and skin.css
        if self.path.split('?')[0] in ('/', '/index.html'): self.path = '/app/dist/index.html'
        super().do_GET()

if __name__ == '__main__':
    build()
    http.server.ThreadingHTTPServer(('127.0.0.1', 8097), functools.partial(H, directory=str(here))).serve_forever()
