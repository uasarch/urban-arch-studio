/* Phones: the bar at the bottom (Home, Projects, WhatsApp, Menu) and the menu that opens upwards from it.
   It takes the place of the menu button at the top right and of the round WhatsApp button; styles are in styles.css.
   Loaded after whatsapp.js on the public pages only (not on the client portal or the staff pages). */
(() => {
  // the photos at the top of the menu (this list is written by tools/build_project_pages.py from tools/menu-photos.txt)
  const photos = [
    {"title": "Reve_Your Serene Abode", "place": "Jambrung, Karjat, Maharashtra", "href": "/projects/reve-your-serene-abode/", "photo": "/thumbs/project-photos/reve-your-serene-abode/02.jpg?v=0ec7fd50"},
    {"title": "Statue of Oneness", "place": "Omkareshwar, Madhya Pradesh", "href": "/projects/statue-of-oneness/", "photo": "/thumbs/project-photos/statue-of-oneness/06.jpg?v=3b9f8161"},
    {"title": "Ekal Foundation – Skill Development Centre", "place": "Jarangloi, Odisha", "href": "/projects/ekal-foundation-skill-development-centre/", "photo": "/thumbs/project-photos/ekal-foundation-skill-development-centre/01.jpg?v=54762baf"},
    {"title": "The Curve Dental Solutions", "place": "Andheri West, Mumbai", "href": "/projects/the-curve-dental-solutions/", "photo": "/thumbs/assets/uploads/2025/09/8-8.jpg"},
    {"title": "Sports Complex", "place": "First Al Khail St - Jumeirah Heights, Dubai", "href": "/projects/sports-complex/", "photo": "/thumbs/project-photos/sports-complex/04.jpg?v=4dbe70a7"},
    {"title": "Triveni Garden", "place": "Ranchi", "href": "/projects/triveni-garden/", "photo": "/thumbs/project-photos/triveni-garden/01.jpg?v=90e76ab1"},
    {"title": "GGFMC Physiotherapy Center", "place": "Andheri East, Mumbai", "href": "/projects/ggfmc-physiotherapy-center/", "photo": "/thumbs/project-photos/ggfmc-physiotherapy-center/01.jpg?v=0d5722c8"},
    {"title": "RV Temple", "place": "Rameshwaram Village, Dumardaga, Khunti", "href": "/projects/rv-temple/", "photo": "/thumbs/project-photos/rv-temple/04.jpg?v=11c40e67"},
    {"title": "Bungalow Interiors, Harmu", "place": "Harmu, Ranchi", "href": "/projects/bungalow-interiors-harmu/", "photo": "/thumbs/project-photos/bungalow-interiors-harmu/02.jpg?v=65368d6f"},
    {"title": "Reve_Your Serene Abode", "place": "Jambrung, Karjat, Maharashtra", "href": "/projects/reve-your-serene-abode/", "photo": "/thumbs/project-photos/reve-your-serene-abode/05.JPG?v=c1697c77"},
    {"title": "Statue of Oneness", "place": "Omkareshwar, Madhya Pradesh", "href": "/projects/statue-of-oneness/", "photo": "/thumbs/project-photos/statue-of-oneness/08.jpg?v=1338afb1"},
    {"title": "Ekal Foundation – Skill Development Centre", "place": "Jarangloi, Odisha", "href": "/projects/ekal-foundation-skill-development-centre/", "photo": "/thumbs/project-photos/ekal-foundation-skill-development-centre/05.jpg?v=3299cc10"},
    {"title": "Sports Complex", "place": "First Al Khail St - Jumeirah Heights, Dubai", "href": "/projects/sports-complex/", "photo": "/thumbs/project-photos/sports-complex/01.jpg?v=a8d3deca"},
    {"title": "RV Temple", "place": "Rameshwaram Village, Dumardaga, Khunti", "href": "/projects/rv-temple/", "photo": "/thumbs/project-photos/rv-temple/02.jpg?v=22661a7b"},
    {"title": "Reve_Your Serene Abode", "place": "Jambrung, Karjat, Maharashtra", "href": "/projects/reve-your-serene-abode/", "photo": "/thumbs/project-photos/reve-your-serene-abode/11.JPG?v=dd279068"},
    {"title": "Statue of Oneness", "place": "Omkareshwar, Madhya Pradesh", "href": "/projects/statue-of-oneness/", "photo": "/thumbs/project-photos/statue-of-oneness/11.jpg?v=739dc4c3"},
    {"title": "Ekal Foundation – Skill Development Centre", "place": "Jarangloi, Odisha", "href": "/projects/ekal-foundation-skill-development-centre/", "photo": "/thumbs/project-photos/ekal-foundation-skill-development-centre/06.jpg?v=020a5e78"},
    {"title": "Sports Complex", "place": "First Al Khail St - Jumeirah Heights, Dubai", "href": "/projects/sports-complex/", "photo": "/thumbs/project-photos/sports-complex/05.jpg?v=73fec7a6"},
    {"title": "Reve_Your Serene Abode", "place": "Jambrung, Karjat, Maharashtra", "href": "/projects/reve-your-serene-abode/", "photo": "/thumbs/project-photos/reve-your-serene-abode/15.JPG?v=b94bd59a"},
    {"title": "Statue of Oneness", "place": "Omkareshwar, Madhya Pradesh", "href": "/projects/statue-of-oneness/", "photo": "/thumbs/project-photos/statue-of-oneness/10.jpg?v=fe490a98"}
  ];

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
    ${photos.length ? '<a class="psheet-photo"><img alt="" decoding="async"><span></span><small></small></a>' : ''}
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
  // a different photo each time the menu is opened: they come in turn, also from page to page, starting anywhere
  const photo = sheet.querySelector('.psheet-photo');
  let turn = 0, used = false; // used: the photo in place has been seen
  const showPhoto = () => {
    used = false;
    const p = photos[turn % photos.length], img = photo.querySelector('img');
    photo.href = p.href;
    photo.querySelector('span').textContent = p.title;
    photo.querySelector('small').textContent = p.place;
    photo.style.display = '';
    img.onerror = () => { photo.style.display = 'none'; };
    img.src = p.photo;
  };
  const nextPhoto = () => { // when the menu opens: the next one is due
    used = true;
    turn = (turn + 1) % photos.length;
    try { localStorage.setItem('uas-menu-photo', turn); } catch (e) { /* private mode */ }
  };
  if (photo) {
    turn = Math.floor(Math.random() * photos.length);
    try { const t = parseInt(localStorage.getItem('uas-menu-photo'), 10); if (t >= 0) turn = t % photos.length; } catch (e) { /* private mode */ }
    // fetched on phones only, once the page itself has loaded, so it is there when the menu opens
    const phone = matchMedia('(max-width: 760px)');
    const first = () => { if (phone.matches && !photo.href) showPhoto(); };
    if (document.readyState === 'complete') first(); else window.addEventListener('load', first);
    phone.addEventListener('change', first);
    sheet.addEventListener('close', () => setTimeout(() => { if (used && !sheet.open) showPhoto(); }, 400)); // once it is out of sight
  }
  document.body.append(bar, sheet);
  root.classList.add('has-bar');

  bar.querySelector('button').addEventListener('click', () => {
    if (photo) { if (used || !photo.href) showPhoto(); nextPhoto(); }
    sheet.showModal(); sheet.focus();
  }); // the menu itself, or an iPhone draws a box around the first name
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
