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
  const CHOICE = 'id, project_id, selection_id, round, selection, option_id, note, client_username, signed_name, chosen_at, seen_at';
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
  const fromRow = r => Object.assign({ stages: [], boq: [], payments: [], designPays: [], vendorPays: [], updates: [], drawings: [], rooms: [], snags: [], changes: [], selections: [] }, r.data, { id: r.id, rowAt: r.updated_at, login: { username: r.client_username } });
  // What goes in the project's row. A client's login can read its whole row, so nothing private may be in it: rooms,
  // vendor payments and selections the client isn't shown, how a vendor was paid (mode: cash or online) or commented on (note), and BOQ changes made after the client approved are left out (see loadPrivate).
  // boqDraft goes in only while the client is shown it, as a tentative schedule (draftShown; portalBoq.payState).
  // split marks a row written this way; a row without it still has everything in it.
  const toData = (p, draftShown) => ({ split: 1, snags: p.snags || [], changes: p.changes || [], project: p.project || {}, stages: p.stages || [], boq: p.boq || [], boqDraft: (draftShown && p.boqDraft) || null, payments: p.payments || [], designPays: p.designPays || [], vendorPays: (p.vendorPays || []).filter(v => v.show).map(({ mode, note, ...v }) => v), updates: p.updates || [], drawings: p.drawings || [], selections: (p.selections || []).filter(s => s.show) });
  const privFile = id => `private/${id}.json`, privText = new Map(); // project id -> { ver, text } as last read or written here
  // writes the project's private file if it changed, and notes its new version on the project
  async function savePrivate(p) {
    const priv = { vendorPays: p.vendorPays || [], rooms: p.rooms || [], boqDraft: p.boqDraft || null, selections: p.selections || [] };
    if (!p.privVer && !priv.rooms.length && priv.selections.every(s => s.show) && !priv.boqDraft && priv.vendorPays.every(v => v.show && !v.mode && !v.note)) return; // nothing private yet
    const text = JSON.stringify(priv), was = privText.get(p.id);
    if (was && was.text === text) return;
    p.privVer = await window.UASDB.saveStudioFile(privFile(p.id), priv, p.privVer || null);
    privText.set(p.id, { ver: p.privVer, text });
  }

  // private photos need short-lived signed links; keep them in a map from "sp:..." to the link
  const photoUrls = new Map();
  async function signPhotos(kind, projects) {
    const paths = [...new Set(projects.flatMap(p => [...[...(p.updates || []), ...(p.snags || [])].flatMap(u => u.photos || []), ...[...(p.selections || []), ...(p.choices || []).map(c => c.selection)].flatMap(s => ((s && s.opts) || []).map(o => o.photo))]))]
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

  // changes a project's row: fn gets the data there now and returns the new data. It is written only over the row that was
  // read, so what another window or phone saved meanwhile is never undone; then fn runs again on the newer row
  async function patchRow(id, problem, fn) {
    const rows = () => client('staff').from('projects');
    for (let tries = 0; ; tries++) {
      const { data: row, error } = await rows().select('data, updated_at').eq('id', id).maybeSingle();
      if (error) throw fail(error, problem);
      if (!row) throw new Error('This project is no longer there');
      const data = fn(row.data);
      const { data: done, error: e2 } = await rows().update({ data, updated_at: new Date().toISOString() }).eq('id', id).eq('updated_at', row.updated_at).select('id');
      if (e2) throw fail(e2, problem);
      if (done.length) return data;
      if (tries > 3) throw new Error(problem);
    }
  }
  // what tells one site update from another; those posted before 22 Dec 2026 have no id
  const updateKey = u => u.id || JSON.stringify([u.date || '', u.stage || '', u.note || '', u.photos || []]);
  // the staff page's list (mine) and the list on the server (theirs), which the site page may have changed since the staff
  // page read it; base = the keys it read. Keeps what was posted or changed there, and what was added or deleted here
  function mergeUpdates(mine, base, theirs) {
    const my = new Set(mine.map(updateKey)), was = new Set(base), there = new Set(theirs.map(updateKey));
    return [...mine.filter(u => !was.has(updateKey(u)) && !there.has(updateKey(u))), ...theirs.filter(u => my.has(updateKey(u)) || !was.has(updateKey(u)))];
  }

  window.UASDB = {
    usernameOf, updateKey, mergeUpdates,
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
      // what the client chose (supabase/selections.sql), oldest first. Until that is run, selections stay hidden from clients
      const ch = await c.from('selection_choices').select(CHOICE).order('chosen_at');
      projects.forEach(p => { p.choices = ch.error ? [] : ch.data.filter(x => x.project_id === p.id); });
      if (ch.error) console.warn('Selections could not be loaded:', ch.error.message);
      await signPhotos(kind, projects);
      return { clients: cl.data, projects, approvalsOff: !!ap.error, choicesOff: !!ch.error };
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
    // a client chooses one of the options they are shown; the database stamps the time, login and round (selections.sql)
    async choose(projectId, selection, option, note, name) {
      const { data, error } = await client('client').from('selection_choices')
        .insert({ project_id: projectId, selection_id: selection.id, round: 0, selection, option_id: option, note: note || null, client_username: '', signed_name: name })
        .select(CHOICE).single();
      if (error) {
        const e = fail(error, 'Could not save your choice'), m = error.message || '';
        if (/SELECTION_CHANGED/.test(m)) e.message = 'The studio updated these options after this page was opened. Please refresh the page and choose again.';
        else if (error.code === '23505') e.message = 'This has already been chosen. Refresh the page to see the choice.';
        throw e;
      }
      return data;
    },
    // every client's choices for Notifications, newest first
    async choices() {
      const { data, error } = await client('staff').from('selection_choices').select(CHOICE).order('chosen_at', { ascending: false }).limit(300);
      return error ? [] : data;
    },
    async choicesSeen(ids) {
      const { error } = await client('staff').from('selection_choices').update({ seen_at: new Date().toISOString() }).in('id', ids);
      if (error) throw fail(error, 'Could not mark the notifications as seen');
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
    // staff only (the database refuses anyone else). The private file goes first: it holds everything that is left out of the row
    // changesNew: p.changes (the part of the change log the client sees) was changed here; otherwise it stays as it is there
    async saveProject(p, draftShown, changesNew) {
      await savePrivate(p);
      const rows = () => client('staff').from('projects'), mine = p.updates || [];
      for (let tries = 0; ; tries++) {
        const { data: row, error: e0 } = await rows().select('snags:data->snags, changes:data->changes, updates:data->updates, updated_at').eq('id', p.id).maybeSingle();
        if (e0) throw fail(e0, 'Could not save the project');
        // the snags shown to the client are written by the site page (shareSnags): keep them as they are now
        p.snags = (row && row.snags) || [];
        if (!changesNew) p.changes = (row && row.changes) || [];
        // site updates come from both pages; updatesWere = the keys of those this page read
        if (row && p.updatesWere) p.updates = mergeUpdates(mine, p.updatesWere, row.updates || []);
        const now = { client_username: p.login.username, data: toData(p, draftShown), updated_at: new Date().toISOString() };
        const { data: done, error } = await (row ? rows().update(now).eq('id', p.id).eq('updated_at', row.updated_at) : rows().insert({ id: p.id, ...now })).select('id');
        if (error) throw fail(error, 'Could not save the project');
        if (done.length) return;
        if (tries > 3) throw new Error('Could not save the project. Please try again.'); // the row changed each time it was read
      }
    },
    // the studio's private side of each project (all vendor payments, rooms, the unsent BOQ), put back on the projects
    // for the staff page. Files: studio-library/private/<project id>.json, which only staff can read
    async loadPrivate(projects) {
      const { data: files, error } = await client('staff').storage.from(DRAWINGS).list('studio-library/private', { limit: 1000 });
      if (error) throw fail(error, 'Could not load the studio\'s private details');
      await Promise.all(projects.map(async p => {
        const f = files.find(x => x.name === `${p.id}.json`);
        p.rowDraft = !!p.boqDraft; // the row itself has a BOQ draft
        if (!f) return;
        let had = privText.get(p.id);
        if (!had || had.ver !== f.updated_at) {
          const r = await window.UASDB.studioFile(privFile(p.id));
          had = { ver: r.ver, text: JSON.stringify(r.data) };
          privText.set(p.id, had);
        }
        const priv = JSON.parse(had.text);
        p.privVer = had.ver;
        if (p.split) { Object.assign(p, priv); return; }
        // the row was saved by a page opened before the split: keep what it has, and add what it didn't know about
        if (!p.rooms.length) p.rooms = priv.rooms;
        if (p.vendorPays.every(v => v.show)) p.vendorPays = [...p.vendorPays, ...priv.vendorPays.filter(v => !v.show)];
        p.boqDraft = p.boqDraft || priv.boqDraft;
        if (p.selections.every(s => s.show)) p.selections = [...p.selections, ...(priv.selections || []).filter(s => !s.show)];
      }));
      await signPhotos('staff', projects); // the photos of selections the client isn't shown yet
    },
    // a project whose row still has private details in it: move them out. The first time, the row is copied to
    // studio-library/private-backup as it was. false = the row changed meanwhile, so it is left for the next time
    async splitProject(p, draftShown) {
      const rows = () => client('staff').from('projects');
      if (!p.split) {
        const { data, error } = await rows().select('data').eq('id', p.id).maybeSingle();
        if (error || !data) throw fail(error, 'Could not read the project');
        const name = `private-backup/${p.id}.json`;
        if (!(await studioVer(name))) await window.UASDB.saveStudioFile(name, data.data, null);
      }
      await savePrivate(p);
      const { data, error } = await rows().update({ data: toData(p, draftShown) }).eq('id', p.id).eq('updated_at', p.rowAt).select('id');
      if (error) throw fail(error, 'Could not save the project');
      if (!data.length) return false;
      p.split = 1; p.rowDraft = !!(draftShown && p.boqDraft);
      return true;
    },
    // A client's login can open every file in its project's folder, so the invoice of a vendor payment the client isn't
    // shown is kept in studio-library instead. Copies the ones that are in the wrong place; returns the old paths, to delete after saving
    async placeInvoices(p) {
      const old = [];
      for (const v of p.vendorPays || []) {
        if (!v.inv || !v.inv.file) continue;
        const to = `${v.show ? '' : 'studio-library/invoices/'}${p.id}/${v.inv.file.split('/').pop()}`;
        if (to === v.inv.file) continue;
        const { error } = await client('staff').storage.from(DRAWINGS).copy(v.inv.file, to);
        if (error && !/exist|duplicate/i.test(error.message || '')) throw fail(error, 'Could not move an invoice');
        old.push(v.inv.file); v.inv.file = to;
      }
      return old;
    },
    // the approvals of one project as they are now, oldest first
    async approvals(id) {
      const { data, error } = await client('staff').from('boq_approvals')
        .select('id, project_id, version, boq, gst, client_username, signed_name, approved_at').eq('project_id', id).order('version');
      if (error) throw fail(error, 'Could not load the approvals');
      return data;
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
    // email the client that their project has an update (runs on the server, see supabase/notify-client.ts)
    async notifyClient(project, message) {
      const { error } = await client('staff').functions.invoke('notify-client', { body: { project, message } });
      if (!error) return;
      let msg = '';
      try { const j = await error.context.json(); msg = (j && j.error) || ''; } catch (e) { /* no answer from the function */ }
      throw new Error(msg || 'The email service isn\'t reachable. Check the internet connection, or that the notify-client function is deployed in Supabase.');
    },
    // the website's visitor numbers from Google Analytics (runs on the server, see supabase/website-reach.ts).
    // off = the function isn't there, or can't be reached
    async reach(days) {
      const { data, error } = await client('staff').functions.invoke('website-reach', { body: { days } });
      if (!error) return data;
      let msg = '';
      try { const j = await error.context.json(); msg = (j && j.error) || ''; } catch (e) { /* no answer from the function */ }
      return msg ? { problem: msg } : { off: true };
    },
    // one photo picked in Google Photos, as a file (runs on the server, see supabase/google-photo.ts)
    async googlePhoto(url, pass) {
      const { data, error } = await client('staff').functions.invoke('google-photo', { body: { url, pass } });
      if (!error) return new Blob([data], { type: 'image/jpeg' });
      let msg = '';
      try { const j = await error.context.json(); msg = (j && j.error) || ''; } catch (e) { /* no answer from the function */ }
      throw new Error(msg || 'The server did not answer. Check the connection and try again.');
    },
    // upload one photo (a data: URL from the admin page); returns what to store in the update
    async uploadPhoto(projectId, dataUrl) {
      const path = `${projectId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.jpg`;
      const { error } = await client('staff').storage.from(BUCKET).upload(path, await dataUrlToBlob(dataUrl), { contentType: 'image/jpeg', upsert: false });
      if (error) throw fail(error, 'Could not upload the photo');
      photoUrls.set(PHOTO + path, dataUrl); // show it straight away without another download
      return PHOTO + path;
    },
    // a copy of a material's photo for a project, where its client can open it
    async copyPhoto(photo, projectId) {
      const path = `${projectId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.jpg`;
      const { error } = await client('staff').storage.from(BUCKET).copy(photo.slice(PHOTO.length), path);
      if (error) throw fail(error, 'Could not copy the photo');
      photoUrls.set(PHOTO + path, photoUrls.get(photo) || ''); // the same picture
      return PHOTO + path;
    },
    // upload one drawing file (any type) to a project's folder; returns the details to keep in the project's drawing list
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
    // the studio's own lists (materials, purchases, changes and work orders), kept beside the rate list in the same staff-only folder:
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
      if (await studioVer(name) !== ver) throw Object.assign(new Error('This was changed in another window. Note your changes, refresh the page, and enter them again.'), { conflict: true });
      const { error } = await client('staff').storage.from(DRAWINGS)
        .upload(`studio-library/${name}`, new Blob([JSON.stringify(value)], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '0', upsert: true });
      if (error) throw fail(error, 'Could not save the list');
      return studioVer(name);
    },
    /* The site page (site.html). Checklists and snags are the studio's own: studio-library/site/<project id>.json, with
       the photos in site-photos/studio-library/site/<project id>/. Only the snags marked "Client sees" are copied to
       where that client can read them: the project's row, and site-photos/<project id>/snags/. */
    async siteProjects() {
      const { data, error } = await client('staff').from('projects').select('id, project:data->project, snags:data->snags').order('updated_at', { ascending: false });
      if (error) throw fail(error, 'Could not load projects');
      return data.map(r => ({ id: r.id, project: r.project || {}, snags: r.snags || [] }));
    },
    // site updates are the client's to see, so they are kept in the project's row, with the photos in site-photos/<project id>/
    async siteUpdates(id) {
      const { data, error } = await client('staff').from('projects').select('stages:data->stages, updates:data->updates').eq('id', id).maybeSingle();
      if (error) throw fail(error, 'Could not load the site updates');
      if (!data) throw new Error('This project is no longer there');
      return { stages: data.stages || [], updates: data.updates || [] };
    },
    // fn gets the list there now and returns the new one; the client sees it at once. Returns the list as saved
    async changeUpdates(id, day, fn) {
      return (await patchRow(id, 'Could not save the site update', data => ({ ...data, updates: fn(data.updates || []), project: { ...data.project, updated: day } }))).updates;
    },
    async roomNames(id) { // from the project's Rooms tab, to suggest while typing
      const { data } = await window.UASDB.studioFile(privFile(id));
      return ((data && data.rooms) || []).map(r => r.name).filter(Boolean);
    },
    // the vendors the studio has used, for the site page: from the material library and this project's purchases, work orders
    // and vendor payments. [{ name, phone }], one per name; a list that can't be read is left out
    async siteVendors(id) {
      const read = (f, pick) => window.UASDB.studioFile(f).then(r => pick(r.data || {}) || []).catch(() => []), out = new Map();
      const got = await Promise.all([read(`works/${id}.json`, d => d.orders), read(`purchases/${id}.json`, d => d.items), read('materials.json', d => d.items), read(privFile(id), d => d.vendorPays)]);
      got.forEach(l => [...l].reverse().forEach(x => { // the newest first
        const name = String(x.vendor || '').trim().replace(/\s+/g, ' '), k = name.toLowerCase(), v = out.get(k) || { name, phone: '' };
        if (!name) return;
        v.phone = v.phone || String(x.phone || '').trim(); out.set(k, v);
      }));
      return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    },
    uploadSnagPhoto: (id, dataUrl) => window.UASDB.uploadPhoto(`studio-library/site/${id}`, dataUrl),
    snagPhotoFor: (id, photo) => `${PHOTO}${id}/snags/${photo.split('/').pop()}`, // where the client's copy of a photo is kept
    // makes what the client sees match list, whose photos are the studio's own ("sp:studio-library/site/…"); returns the list as saved
    async shareSnags(id, list) {
      const box = client('staff').storage.from(BUCKET);
      const { data: there, error } = await box.list(`${id}/snags`, { limit: 1000 });
      if (error) throw fail(error, 'Could not update what the client sees');
      const have = new Set(there.map(f => f.name)), need = new Set();
      for (const photo of list.flatMap(s => s.photos)) {
        const file = photo.split('/').pop();
        need.add(file);
        if (have.has(file)) continue;
        const { error: e1 } = await box.copy(photo.slice(PHOTO.length), `${id}/snags/${file}`);
        if (e1 && !/exist|duplicate/i.test(e1.message || '')) throw fail(e1, 'Could not share a photo with the client');
      }
      const shared = list.map(s => ({ ...s, photos: s.photos.map(p => window.UASDB.snagPhotoFor(id, p)) }));
      await patchRow(id, 'Could not update what the client sees', data => ({ ...data, snags: shared }));
      const extra = [...have].filter(f => !need.has(f));
      if (extra.length) { const { error: e4 } = await box.remove(extra.map(f => `${id}/snags/${f}`)); if (e4) throw fail(e4, 'Could not remove a photo the client should no longer see'); }
      return shared;
    },
    async removeSite(id) { // the project is being deleted
      const box = client('staff').storage.from(BUCKET);
      for (const dir of [`studio-library/site/${id}`, `${id}/snags`]) {
        const { data } = await box.list(dir, { limit: 1000 });
        if (data && data.length) await box.remove(data.map(f => `${dir}/${f.name}`));
      }
      await client('staff').storage.from(DRAWINGS).remove([`studio-library/site/${id}.json`]);
    },
    signLibrary: photos => signPhotos('staff', [{ updates: [{ photos }] }]), // links for the material photos
    // a short-lived link to a drawing; download = true makes the browser save it under its original name
    async drawingUrl(kind, d, download) {
      const { data, error } = await client(kind).storage.from(DRAWINGS).createSignedUrl(d.file, 3600, download ? { download: d.fname || true } : undefined);
      if (error) throw fail(error, 'Could not open the drawing');
      return data.signedUrl;
    },
    // links for several small pictures at once: { path: link }
    async drawingLinks(kind, paths) {
      if (!paths.length) return {};
      const { data, error } = await client(kind).storage.from(DRAWINGS).createSignedUrls(paths, 3600);
      if (error) throw fail(error, 'Could not load the pictures');
      return Object.fromEntries((data || []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]));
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
