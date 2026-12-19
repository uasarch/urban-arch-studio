/* Connection to the studio's private database (Supabase), shared by portal.html and admin.html.
   The URL and publishable key below are meant to be public: the database's own rules (Row Level Security,
   see supabase/setup.sql) decide what each login may read, so a client only ever receives their own projects.
   Clients and staff keep separate sessions ('client' / 'staff'), so staff stay logged in on the admin page
   while they open a client's view. */
(() => {
  const URL = 'https://jizzfigopbpootrshmrv.supabase.co';
  const KEY = 'sb_publishable_leh_7NxWqQAReN6Ru7puCQ_Y83I9CBt';
  const DOMAIN = 'portal.urbanarchstudio.in'; // username "sharma" logs in as sharma@portal.urbanarchstudio.in
  const BUCKET = 'site-photos';
  const PHOTO = 'sp:'; // a site photo kept in private storage is saved as "sp:<project id>/<file>"
  const DRAWINGS = 'drawings'; // drawings bucket: files under "<project id>/<file>"; a drawing keeps that path in "file"
  if (!window.supabase || !window.supabase.createClient) { window.UASDB = null; return; }

  const clients = {};
  const client = kind => clients[kind] || (clients[kind] = window.supabase.createClient(URL, KEY, {
    auth: { storageKey: `uas-${kind}-auth`, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  }));
  const emailOf = u => { u = String(u).trim().toLowerCase(); return u.includes('@') ? u : `${u}@${DOMAIN}`; }; // the full email works too
  const usernameOf = user => (user && user.email ? user.email.split('@')[0] : null);
  const fail = (error, fallback) => {
    const e = new Error(error && error.message ? error.message : fallback);
    e.status = error && error.status; e.code = error && error.code;
    return e;
  };

  // a row from the database <-> a project as the portal and admin pages use it
  const fromRow = r => Object.assign({ stages: [], boq: [], payments: [], designPays: [], vendorPays: [], updates: [], drawings: [], rooms: [] }, r.data, { id: r.id, login: { username: r.client_username } });
  // boqDraft: the studio's BOQ changes not yet sent to the client (the client is shown boq; see admin.js)
  const toData = p => ({ project: p.project || {}, stages: p.stages || [], boq: p.boq || [], boqDraft: p.boqDraft || null, payments: p.payments || [], designPays: p.designPays || [], vendorPays: p.vendorPays || [], updates: p.updates || [], drawings: p.drawings || [], rooms: p.rooms || [] });

  // private photos need short-lived signed links; keep them in a map from "sp:..." to the link
  const photoUrls = new Map();
  async function signPhotos(kind, projects) {
    const paths = [...new Set(projects.flatMap(p => (p.updates || []).flatMap(u => u.photos || [])))]
      .filter(s => typeof s === 'string' && s.startsWith(PHOTO) && !photoUrls.has(s)).map(s => s.slice(PHOTO.length));
    for (let i = 0; i < paths.length; i += 100) {
      const { data, error } = await client(kind).storage.from(BUCKET).createSignedUrls(paths.slice(i, i + 100), 6 * 3600);
      if (error) { console.warn('Site photos could not be loaded:', error.message); return; }
      (data || []).forEach(d => { if (d.signedUrl) photoUrls.set(PHOTO + d.path, d.signedUrl); });
    }
  }
  const dataUrlToBlob = async dataUrl => (await fetch(dataUrl)).blob();
  // storage keys: keep the original name readable but safe ("Ground floor plan R2.pdf" -> "ground-floor-plan-r2.pdf")
  const safeName = n => {
    const m = String(n).toLowerCase().match(/^(.*?)(\.[a-z0-9]{1,6})?$/);
    return (m[1].replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'drawing') + (m[2] || '');
  };

  // when a file in the studio-library folder was last written; null if it isn't there
  async function studioVer(name) {
    const [file, ...dirs] = `studio-library/${name}`.split('/').reverse();
    const { data, error } = await client('staff').storage.from(DRAWINGS).list(dirs.reverse().join('/'), { search: file });
    if (error) throw fail(error, 'Could not reach the studio\'s lists');
    const f = data.find(x => x.name === file);
    return f ? f.updated_at : null;
  }

  window.UASDB = {
    usernameOf,
    async login(kind, username, password) {
      const { data, error } = await client(kind).auth.signInWithPassword({ email: emailOf(username), password });
      if (error) throw fail(error, 'Login failed');
      return data.user;
    },
    async logout(kind) { try { await client(kind).auth.signOut(); } catch (e) { /* already logged out */ } },
    async user(kind) {
      const { data } = await client(kind).auth.getSession();
      return data && data.session ? data.session.user : null;
    },
    async isStaff(kind) {
      const { data, error } = await client(kind).from('staff').select('user_id').maybeSingle();
      if (error) throw fail(error, 'Could not check the staff login');
      return !!data;
    },
    // everything this login is allowed to see: { clients: [{username, name}], projects: [...] }
    async load(kind) {
      const c = client(kind);
      const [pr, cl] = await Promise.all([
        c.from('projects').select('id, client_username, data, updated_at').order('updated_at', { ascending: false }),
        c.from('clients').select('username, name').order('username')
      ]);
      if (pr.error) throw fail(pr.error, 'Could not load projects');
      if (cl.error) throw fail(cl.error, 'Could not load clients');
      const projects = pr.data.map(fromRow);
      // BOQ approvals, oldest first, on each project. Before supabase/boq-approvals.sql is run the table is missing:
      // the pages then work as before, and say approvals aren't switched on yet.
      const ap = await c.from('boq_approvals').select('id, project_id, version, boq, gst, client_username, signed_name, approved_at').order('version');
      projects.forEach(p => { p.approvals = ap.error ? [] : ap.data.filter(a => a.project_id === p.id); });
      if (ap.error) console.warn('BOQ approvals could not be loaded:', ap.error.message);
      await signPhotos(kind, projects);
      return { clients: cl.data, projects, approvalsOff: !!ap.error };
    },
    // tell the studio that this client is in the portal (the database notes it at most once an hour; staff page, Notifications)
    async visited() {
      try { const { error } = await client('client').rpc('portal_visit'); if (error) console.warn('Visit not noted:', error.message); }
      catch (e) { /* never in the client's way */ }
    },
    // a client approves the BOQ they are shown; the database stamps the time, login and version (boq-approvals.sql)
    async approveBoq(projectId, boq, name) {
      const { data, error } = await client('client').from('boq_approvals')
        .insert({ project_id: projectId, version: 0, boq, client_username: '', signed_name: name })
        .select('id, project_id, version, boq, gst, client_username, signed_name, approved_at').single();
      if (error) {
        const e = fail(error, 'Could not save the approval');
        if (/BOQ_CHANGED/.test(error.message || '')) { e.changed = true; e.message = 'The studio updated the BOQ after this page was opened. Please refresh the page, check the BOQ again, and approve.'; }
        else if (/boq_approvals/.test(error.message || '') && /exist|schema cache/i.test(error.message || '')) e.message = 'Approvals are not switched on yet. Please tell the studio.';
        throw e;
      }
      return data;
    },
    // client logins for the staff page's Notifications (supabase/client-logins.sql), newest first. off = not set up yet
    async logins() {
      const { data, error } = await client('staff').from('portal_visits')
        .select('id, client_username, visited_at, seen_at').order('id', { ascending: false }).limit(300);
      if (error) {
        if (/portal_visits/.test(error.message || '') && /exist|schema cache/i.test(error.message || '')) return { off: true, list: [] };
        throw fail(error, 'Could not load the notifications');
      }
      return { off: false, list: data };
    },
    async loginsSeen(upToId) {
      const { error } = await client('staff').from('portal_visits').update({ seen_at: new Date().toISOString() }).is('seen_at', null).lte('id', upToId);
      if (error) throw fail(error, 'Could not mark the notifications as seen');
    },
    // website enquiries (supabase/enquiries.sql), newest first; staff only. off = the table isn't set up yet
    async enquiries() {
      const { data, error } = await client('staff').from('enquiries')
        .select('id, kind, name, email, phone, message, details, page, status, created_at').order('created_at', { ascending: false }).limit(500);
      if (error) {
        if (/enquiries/.test(error.message || '') && /exist|schema cache/i.test(error.message || '')) return { off: true, list: [] };
        throw fail(error, 'Could not load the enquiries');
      }
      return { off: false, list: data };
    },
    async setEnquiry(id, status) {
      const { error } = await client('staff').from('enquiries').update({ status }).eq('id', id);
      if (error) throw fail(error, 'Could not update the enquiry');
    },
    async deleteEnquiry(id) {
      const { error } = await client('staff').from('enquiries').delete().eq('id', id);
      if (error) throw fail(error, 'Could not delete the enquiry');
    },
    // staff only (the database refuses anyone else)
    async saveProject(p) {
      const { error } = await client('staff').from('projects')
        .upsert({ id: p.id, client_username: p.login.username, data: toData(p), updated_at: new Date().toISOString() });
      if (error) throw fail(error, 'Could not save the project');
    },
    async deleteProject(id) {
      const { error } = await client('staff').from('projects').delete().eq('id', id);
      if (error) throw fail(error, 'Could not delete the project');
    },
    async setClientName(username, name) {
      const { error } = await client('staff').from('clients').update({ name }).eq('username', username);
      if (error) throw fail(error, 'Could not save the client name');
    },
    // create / password / rename / delete a client login (runs on the server, see supabase/manage-client.ts)
    async manage(action, body) {
      const { data, error } = await client('staff').functions.invoke('manage-client', { body: Object.assign({ action }, body) });
      if (error) {
        let msg = error.message;
        try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep the generic message */ }
        if (/Failed to send|fetch/i.test(msg)) msg = 'The login service isn\'t reachable. Check the internet connection, or that the manage-client function is deployed.';
        throw new Error(msg);
      }
      return data;
    },
    // upload one photo (a data: URL from the admin page); returns what to store in the update
    async uploadPhoto(projectId, dataUrl) {
      const path = `${projectId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.jpg`;
      const { error } = await client('staff').storage.from(BUCKET).upload(path, await dataUrlToBlob(dataUrl), { contentType: 'image/jpeg', upsert: false });
      if (error) throw fail(error, 'Could not upload the photo');
      photoUrls.set(PHOTO + path, dataUrl); // show it straight away without another download
      return PHOTO + path;
    },
    // upload one drawing file (any type); returns the details to keep in the project's drawing list
    async uploadDrawing(projectId, file) {
      const path = `${projectId}/${Date.now().toString(36)}-${safeName(file.name)}`;
      const { error } = await client('staff').storage.from(DRAWINGS).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) throw fail(error, `Could not upload ${file.name}`);
      return { file: path, fname: file.name, size: file.size, mime: file.type || '' };
    },
    // the studio's rate list (BOQ master) for the Rooms tab. It sits in the drawings bucket in a folder that is no
    // project's, so the storage rules let staff read it and no client. null = not uploaded yet
    async rateList() {
      const box = client('staff').storage.from(DRAWINGS);
      const { data: found, error } = await box.list('studio-library', { search: 'boq-master.json' });
      if (error) throw fail(error, 'Could not load the rate list');
      if (!found.length) return null;
      const { data, error: e2 } = await box.download('studio-library/boq-master.json');
      if (e2) throw fail(e2, 'Could not load the rate list');
      return JSON.parse(await data.text());
    },
    async saveRateList(list) {
      const { error } = await client('staff').storage.from(DRAWINGS)
        .upload('studio-library/boq-master.json', new Blob([JSON.stringify(list)], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '0', upsert: true });
      if (error) throw fail(error, 'Could not save the rate list');
    },
    // the studio's own lists (materials, purchases), kept beside the rate list in the same staff-only folder:
    // { data, ver }, where ver tells which version was read; both null when there is no such file yet
    async studioFile(name) {
      const ver = await studioVer(name);
      if (!ver) return { data: null, ver: null };
      const { data, error } = await client('staff').storage.from(DRAWINGS).download(`studio-library/${name}`, { cacheNonce: ver });
      if (error) throw fail(error, 'Could not load the list');
      return { data: JSON.parse(await data.text()), ver };
    },
    // saves only over the version that was read, so two open windows can't undo each other's work; returns the new version
    async saveStudioFile(name, value, ver) {
      if (await studioVer(name) !== ver) throw new Error('They were changed in another window. Note your changes, refresh the page, and enter them again.');
      const { error } = await client('staff').storage.from(DRAWINGS)
        .upload(`studio-library/${name}`, new Blob([JSON.stringify(value)], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '0', upsert: true });
      if (error) throw fail(error, 'Could not save the list');
      return studioVer(name);
    },
    signLibrary: photos => signPhotos('staff', [{ updates: [{ photos }] }]), // links for the material photos
    // a short-lived link to a drawing; download = true makes the browser save it under its original name
    async drawingUrl(kind, d, download) {
      const { data, error } = await client(kind).storage.from(DRAWINGS).createSignedUrl(d.file, 3600, download ? { download: d.fname || true } : undefined);
      if (error) throw fail(error, 'Could not open the drawing');
      return data.signedUrl;
    },
    async drawingBlob(kind, d) {
      const { data, error } = await client(kind).storage.from(DRAWINGS).download(d.file);
      if (error) throw fail(error, `Could not download ${d.fname || d.name}`);
      return data;
    },
    // staff: remove stored files (drawings and/or site photos) that are no longer used
    async removeFiles({ drawings = [], photos = [] }) {
      const ph = photos.filter(s => typeof s === 'string' && s.startsWith(PHOTO)).map(s => s.slice(PHOTO.length));
      if (drawings.length) { const { error } = await client('staff').storage.from(DRAWINGS).remove(drawings); if (error) console.warn(error.message); }
      if (ph.length) { const { error } = await client('staff').storage.from(BUCKET).remove(ph); if (error) console.warn(error.message); }
    },
    // the address to show a photo at: signed link for private photos, anything else unchanged
    photoUrl: src => (typeof src === 'string' && src.startsWith(PHOTO) ? photoUrls.get(src) || '' : src)
  };
})();
