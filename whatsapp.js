/* "Chat on WhatsApp" button at the bottom right of the public pages. It opens a chat with the studio
   with a first message ready; on a project page the message names the project.
   On the home page it appears once the visitor scrolls past the slideshow, so it doesn't cover its arrows,
   and it steps aside while a project or photo is open full screen. Not loaded on the client portal or staff page. */
(function () {
  var NUMBER = '919869825589'; // country code + number, no spaces or +
  var GREETING = 'Hello Urban Arch Studio, I found you on your website and would like to talk about a project.';

  function message() {
    var m = location.pathname.match(/\/projects\/([^/]+)\/?$/);
    var h1 = m && document.querySelector('h1');
    if (h1 && h1.textContent.trim()) {
      return 'Hello Urban Arch Studio, I saw your project “' + h1.textContent.trim() + '” on your website and would like to talk about a project of mine.';
    }
    return GREETING;
  }

  var css =
    '.wa-float{position:fixed;right:24px;bottom:24px;z-index:70;display:flex;align-items:center;gap:10px;height:56px;padding:0 20px 0 16px;' +
    'border-radius:999px;border:1px solid var(--ink,#010c11);background:var(--ink,#010c11);color:var(--on-ink,#fff);text-decoration:none;font:500 15px/1 var(--head,system-ui,sans-serif);letter-spacing:.01em;' +
    'box-shadow:0 8px 24px -8px rgba(0,0,0,.35);transition:opacity .25s,transform .25s,background .2s,color .2s,visibility 0s}' +
    '.wa-float svg{width:26px;height:26px;fill:currentColor;flex:none}' +
    '.wa-float:hover{background:var(--surface,#fff);color:var(--ink,#010c11)}' +
    '.wa-float:active{transform:scale(.96)}' +
    '.wa-float:focus-visible{outline:2px solid var(--ink,#010c11);outline-offset:3px}' +
    '.wa-float.away{opacity:0;visibility:hidden;transform:translateY(12px);transition:opacity .25s,transform .25s,visibility 0s .25s}' +
    'html.ga-mode .wa-float,.pv-lock .wa-float{opacity:0;visibility:hidden}' +
    '@media (max-width:760px){.wa-float{right:16px;bottom:max(16px,env(safe-area-inset-bottom));width:56px;padding:0;justify-content:center}' +
    '.wa-float span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}' +
    'body:has(.wk-switch) .wa-float{bottom:max(84px,calc(env(safe-area-inset-bottom) + 68px))}}' +
    '@media (prefers-reduced-motion:reduce){.wa-float,.wa-float.away{transition:none}}' +
    '@media print{.wa-float{display:none}}';

  var ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.39-1.47-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.6-.91-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.06 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.48.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35zM12.04 21.5h-.01a9.4 9.4 0 0 1-4.8-1.31l-.34-.2-3.57.93.95-3.48-.22-.36a9.4 9.4 0 0 1-1.44-5.02c0-5.2 4.23-9.43 9.44-9.43a9.37 9.37 0 0 1 9.43 9.44c0 5.2-4.23 9.43-9.44 9.43zm8.03-17.46A11.27 11.27 0 0 0 12.04.7C5.78.7.69 5.79.69 12.05c0 2 .52 3.95 1.52 5.67L.6 23.6l6.02-1.58a11.3 11.3 0 0 0 5.42 1.38h.01c6.25 0 11.34-5.09 11.35-11.35 0-3.03-1.18-5.88-3.33-8.02z"/></svg>';

  function start() {
    if (document.querySelector('.wa-float')) return;
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
    var a = document.createElement('a');
    a.className = 'wa-float';
    a.href = 'https://wa.me/' + NUMBER + '?text=' + encodeURIComponent(message());
    a.target = '_blank';
    a.rel = 'noopener';
    a.setAttribute('aria-label', 'Chat with the studio on WhatsApp');
    a.innerHTML = ICON + '<span>WhatsApp</span>';
    document.body.appendChild(a);

    // home page: wait until the slideshow has scrolled away
    var hero = document.querySelector('.hero');
    if (hero && 'IntersectionObserver' in window) {
      a.classList.add('away');
      new IntersectionObserver(function (es) {
        a.classList.toggle('away', es[0].isIntersecting);
      }, { threshold: 0.15 }).observe(hero);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
