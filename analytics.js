/* Google Analytics (GA4) for the public pages of the website, with an optional cookie notice.
   ASK = false: analytics loads for every visitor and no notice is shown (the owner's choice on 2026-12-08).
   ASK = true: analytics loads only after the visitor clicks "Allow". The choice is kept in this browser, and
   "Cookie settings" in the footer brings the notice back, so a visitor can change their mind.
   Not loaded on the client portal or the staff page. Visits from this computer's local preview are not counted. */
(function () {
  var ID = 'G-1RHVGQ6C85';
  var ASK = false; // switch to true before the DPDP Act consent rules apply (about mid-2027)
  var KEY = 'uas-analytics';
  var local = location.protocol === 'file:' || /^(localhost|127\.)/.test(location.hostname);

  function choice() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function remember(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }

  var loaded = false;
  function load() {
    if (loaded || !ID || local) return;
    loaded = true;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('config', ID);
  }

  // Removes the Google Analytics cookies when a visitor withdraws consent.
  function clearCookies() {
    var host = location.hostname.replace(/^www\./, '');
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (!/^_ga/.test(name)) return;
      ['', '; domain=' + host, '; domain=.' + host].forEach(function (d) {
        document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + d;
      });
    });
  }

  var css =
    '.ck{position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;max-width:560px;margin:0 auto;' +
    'background:var(--surface,#fff);color:var(--text,#4a4f52);border:1px solid var(--line,#e2dedc);border-radius:var(--radius,10px);' +
    'box-shadow:0 8px 32px rgba(0,0,0,.12);padding:20px 24px;font:400 15px/1.5 var(--body,system-ui,sans-serif)}' +
    '.ck p{margin:0 0 16px;text-wrap:pretty}' +
    '.ck-acts{display:flex;gap:12px;flex-wrap:wrap}' +
    '.ck button{min-height:44px;padding:0 24px;border-radius:999px;border:1px solid var(--ink,#010c11);cursor:pointer;' +
    'font:500 15px/1 var(--head,system-ui,sans-serif);letter-spacing:.02em}' +
    '.ck .ck-yes{background:var(--ink,#010c11);color:var(--on-ink,#fff)}' +
    '.ck .ck-no{background:transparent;color:var(--ink,#010c11)}' +
    '.ck button:focus-visible,.ck-set:focus-visible{outline:2px solid var(--ink,#010c11);outline-offset:2px}' +
    '.ck-set{background:none;border:0;padding:0;margin:0;color:inherit;font:inherit;text-decoration:underline;text-underline-offset:3px;cursor:pointer}';

  var box = null;
  function addCss() {
    if (document.getElementById('ck-css')) return;
    var st = document.createElement('style');
    st.id = 'ck-css';
    st.textContent = css;
    document.head.appendChild(st);
  }
  function show() {
    if (box) return;
    addCss();
    box = document.createElement('div');
    box.className = 'ck';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Cookie notice');
    box.innerHTML =
      '<p>We would like to use Google Analytics cookies to count visits and see which pages people read. ' +
      'Nothing is collected unless you allow it.</p>' +
      '<div class="ck-acts"><button type="button" class="ck-yes">Allow</button>' +
      '<button type="button" class="ck-no">No thanks</button></div>';
    box.querySelector('.ck-yes').onclick = function () { remember('yes'); hide(); load(); };
    box.querySelector('.ck-no').onclick = function () {
      var was = choice() === 'yes';
      remember('no'); hide(); clearCookies();
      if (was && loaded) location.reload(); // stop the analytics already running on this page
    };
    document.body.appendChild(box);
  }
  function hide() { if (box) { box.remove(); box = null; } }

  // "Cookie settings" at the end of the footer's copyright line.
  function addSettingsLink() {
    var bottom = document.querySelector('.footer-bottom');
    if (!bottom || bottom.querySelector('.ck-set')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ck-set';
    b.textContent = 'Cookie settings';
    b.onclick = show;
    bottom.appendChild(document.createTextNode(' · '));
    bottom.appendChild(b);
  }

  // Events: uasTrack('generate_lead', {...}) from the page scripts, plus every click on a phone number,
  // email address or WhatsApp link. They show in Google Analytics → Reports → Engagement → Events.
  window.uasTrack = function (name, params) { if (window.gtag) window.gtag('event', name, params || {}); };
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var href = a.getAttribute('href') || '';
    var where = a.closest('.wa-float') ? 'floating button' : a.closest('.pbar, .psheet') ? 'phone bar' : a.closest('footer') ? 'footer' : 'page';
    if (/^tel:/i.test(href)) window.uasTrack('phone_click', { number: href.slice(4), link_location: where });
    else if (/^mailto:/i.test(href)) window.uasTrack('email_click', { link_location: where });
    else if (/^https:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(href)) window.uasTrack('whatsapp_click', { link_location: where });
  }, true);

  if (!ASK) { load(); return; }
  if (choice() === 'yes') load();
  function start() {
    addCss();
    addSettingsLink();
    if (!choice()) show();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
