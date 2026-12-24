/* Phones: the bar at the bottom (Home, Projects, WhatsApp, Menu) and the menu that opens upwards from it.
   It takes the place of the menu button at the top right and of the round WhatsApp button; styles are in styles.css.
   Loaded after whatsapp.js on the public pages only (not on the client portal or the staff pages). */
(() => {
  const wa = document.querySelector('.wa-float'); // its link already names the project on a project page
  const root = document.documentElement;
  const path = location.pathname.replace(/index\.html$/, '');
  const here = p => (p === '/' ? path === '/' : path.startsWith(p)) ? ' aria-current="page"' : '';

  const bar = document.createElement('nav');
  bar.className = 'pbar';
  bar.setAttribute('aria-label', 'Main pages');
  bar.innerHTML = `
    <a href="/"${here('/')}><i class="fa-solid fa-house" aria-hidden="true"></i>Home</a>
    <a href="/projects.html"${here('/projects')}><i class="fa-solid fa-table-cells-large" aria-hidden="true"></i>Projects</a>
    ${wa ? `<a href="${wa.getAttribute('href')}" target="_blank" rel="noopener">${wa.querySelector('svg').outerHTML}WhatsApp</a>` : ''}
    <button type="button" aria-haspopup="dialog"><i class="fa-solid fa-bars" aria-hidden="true"></i>Menu</button>`;

  // the pages used most are lowest, nearest the thumb; the close button is where the Menu button was
  const sheet = document.createElement('dialog');
  sheet.className = 'psheet';
  sheet.setAttribute('aria-label', 'Menu');
  sheet.tabIndex = -1;
  const row = (href, name, note, cur = '') => `<a href="${href}"${cur}><small>${note}</small><span>${name}</span></a>`;
  sheet.innerHTML = `
    <span class="psheet-grip" aria-hidden="true"></span>
    <div class="psheet-list">
      ${row('/portal.html', 'Client Login', 'For existing clients')}
      ${row('/urban-voices/', 'Urban Voices', 'Articles and ideas', here('/urban-voices/'))}
      ${row('/about.html', 'About', 'The studio', here('/about'))}
      ${row('/before-after/', 'Before and after', 'Drag to compare', here('/before-after/'))}
      ${row('/projects.html', 'Projects', 'Our work', here('/projects'))}
      ${row('/contact.html', 'Contact Us', 'Mumbai and Ranchi', here('/contact'))}
    </div>
    <div class="psheet-foot">
      <a href="tel:+919869825589"><i class="fa-solid fa-phone" aria-hidden="true"></i>Call</a>
      <a href="mailto:utkarsh@urbanarchstudio.in"><i class="fa-solid fa-envelope" aria-hidden="true"></i>Email</a>
      <button type="button" aria-label="Close menu"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
    </div>`;
  document.body.append(bar, sheet);
  root.classList.add('has-bar');

  bar.querySelector('button').addEventListener('click', () => { sheet.showModal(); sheet.focus(); }); // the menu itself, or an iPhone draws a box around the first name
  sheet.querySelector('button').addEventListener('click', () => sheet.close());
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); }); // a tap beside the menu
  window.addEventListener('pagehide', () => sheet.close()); // not still open after the back button
  matchMedia('(max-width: 760px)').addEventListener('change', e => { if (!e.matches) sheet.close(); });

  // swiping down closes the menu; it follows the finger
  let y0 = null, dy = 0;
  sheet.addEventListener('touchstart', e => { y0 = sheet.querySelector('.psheet-list').scrollTop > 0 ? null : e.touches[0].clientY; dy = 0; }, { passive: true });
  sheet.addEventListener('touchmove', e => {
    if (y0 === null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    sheet.style.transition = 'none';
    sheet.style.transform = dy ? `translateY(${dy}px)` : '';
  }, { passive: true });
  const drop = () => { sheet.style.transition = sheet.style.transform = ''; if (dy > 70) sheet.close(); y0 = null; dy = 0; };
  sheet.addEventListener('touchend', drop);
  sheet.addEventListener('touchcancel', drop);

  // out of the way while scrolling down, back on the way up and at the end of the page
  let last = scrollY;
  window.addEventListener('scroll', () => {
    const y = scrollY, end = y + innerHeight > root.scrollHeight - 40;
    if (y < 80 || end) root.classList.remove('bar-away');
    else if (Math.abs(y - last) < 8) return;
    else root.classList.toggle('bar-away', y > last);
    last = y;
  }, { passive: true });
  bar.addEventListener('focusin', () => root.classList.remove('bar-away'));
})();
