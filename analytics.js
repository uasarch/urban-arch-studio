/* Google Analytics (GA4) for the public pages of the website.
   Put the Measurement ID from analytics.google.com (it starts with "G-") between the quotes.
   While it is empty, nothing is loaded and nothing is counted.
   Not loaded on the client portal or the staff page. Visits from this computer's local preview are not counted. */
(function () {
  var ID = 'G-1RHVGQ6C85';
  if (!ID || location.protocol === 'file:' || /^(localhost|127\.)/.test(location.hostname)) return;
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
  document.head.appendChild(s);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { dataLayer.push(arguments); };
  gtag('js', new Date());
  gtag('config', ID);
})();
