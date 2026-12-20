/**
 * Creative Hub - working front-end app
 * Features:
 * - Canva-like navigation (Home / Templates / Projects / AI / Editor)
 * - Create designs from categories or templates
 * - Working editor: add text/shapes/images, move/resize-ish via drag, edit props, delete/duplicate, z-order
 * - Upload images
 * - Background color, zoom, rename
 * - Save projects to localStorage, open/duplicate/delete
 * - AI prompt box generates a design layout and can open it in editor
 * - Download design as PNG
 */
(function () {
  'use strict';

  // ---------- Utilities ----------
  var STORAGE_KEY = 'creative_hub_projects_v1';
  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };
  var uid = function () { return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8); };
  var nowISO = function () { return new Date().toISOString(); };
  var fmtDate = function (iso) {
    try { var d = new Date(iso); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
    catch (e) { return ''; }
  };
  var escapeHtml = function (str) {
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  };
  var clamp = function (n, min, max) { return Math.max(min, Math.min(max, n)); };

  function showToast(msg) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  function loadProjects() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function saveProjects(projects) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  }
  function upsertProject(project) {
    var projects = loadProjects();
    var idx = projects.findIndex(function (p) { return p.id === project.id; });
    project.updatedAt = nowISO();
    if (idx >= 0) projects[idx] = project;
    else projects.unshift(project);
    saveProjects(projects);
    return projects;
  }
  function getProject(id) {
    return loadProjects().find(function (p) { return p.id === id; }) || null;
  }
  function deleteProject(id) {
    var projects = loadProjects().filter(function (p) { return p.id !== id; });
    saveProjects(projects);
    return projects;
  }
  function duplicateProject(id) {
    var p = getProject(id);
    if (!p) return null;
    var copy = JSON.parse(JSON.stringify(p));
    copy.id = uid();
    copy.name = p.name + ' (copy)';
    copy.createdAt = nowISO();
    copy.updatedAt = nowISO();
    // new element ids
    copy.elements = (copy.elements || []).map(function (el) { var n = JSON.parse(JSON.stringify(el)); n.id = uid(); return n; });
    upsertProject(copy);
    return copy;
  }

  // ---------- State ----------
  var state = {
    view: 'home',
    currentProject: null,
    selectedElementId: null,
    zoom: 1,
    filter: 'all',
    search: ''
  };

  // ---------- View routing ----------
  var views = {
    home: $('#home-view'),
    projects: $('#projects-view'),
    ai: $('#ai-view'),
    editor: $('#editor-view')
  };

  function showView(name) {
    state.view = name;
    Object.keys(views).forEach(function (k) {
      if (views[k]) views[k].classList.toggle('active-view', k === name);
    });
    // nav pills
    $$('.nav-pill[data-nav]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === name);
    });
    // mobile drawer close
    var drawer = $('#mobile-drawer');
    var toggle = $('#mobile-nav-toggle');
    if (drawer) drawer.classList.remove('is-open');
    if (toggle) { toggle.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); }

    if (name === 'home') renderRecent();
    if (name === 'projects') renderProjects();
    if (name === 'templates') { showView('home'); scrollToSection('#templates-section'); return; }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function scrollToSection(sel) {
    var el = $(sel);
    if (!el) return;
    var header = $('#site-header');
    var offset = header ? header.offsetHeight : 0;
    var top = el.getBoundingClientRect().top + window.scrollY - offset - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }

  // ---------- Header nav ----------
  $$('.nav-pill[data-nav]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var nav = btn.getAttribute('data-nav');
      if (nav === 'templates') { showView('home'); setTimeout(function(){ scrollToSection('#templates-section'); }, 60); return; }
      showView(nav);
    });
  });
  $$('.mobile-drawer-link[data-nav], .footer-link[data-nav]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var nav = btn.getAttribute('data-nav');
      if (nav === 'templates') { showView('home'); setTimeout(function(){ scrollToSection('#templates-section'); }, 60); return; }
      showView(nav);
    });
  });
  $('#go-home-brand').addEventListener('click', function () { showView('home'); });

  // mobile menu
  var mobileToggle = $('#mobile-nav-toggle');
  var mobileDrawer = $('#mobile-drawer');
  if (mobileToggle && mobileDrawer) {
    mobileToggle.addEventListener('click', function () {
      var open = mobileDrawer.classList.toggle('is-open');
      mobileToggle.classList.toggle('is-open', open);
      mobileToggle.setAttribute('aria-expanded', String(open));
    });
  }

  // ---------- Templates filter ----------
  function applyTemplateFilter() {
    var q = (state.search || '').toLowerCase().trim();
    var filter = state.filter || 'all';
    var cards = $$('.tpl-card');
    var visible = 0;
    cards.forEach(function (card) {
      var cat = card.getAttribute('data-category') || '';
      var name = (card.querySelector('.tpl-name') ? card.querySelector('.tpl-name').textContent : '').toLowerCase();
      var matchFilter = (filter === 'all' || cat === filter);
      var matchSearch = !q || name.indexOf(q) !== -1 || cat.indexOf(q) !== -1 || (card.getAttribute('data-create') || '').toLowerCase().indexOf(q) !== -1;
      var show = matchFilter && matchSearch;
      card.classList.toggle('is-hidden', !show);
      if (show) visible++;
    });
    var empty = $('#templates-empty');
    if (empty) empty.style.display = visible === 0 ? 'block' : 'none';
  }

  $$('.tab-btn[data-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.filter = btn.getAttribute('data-filter') || 'all';
      $$('.tab-btn[data-filter]').forEach(function (b) { b.classList.toggle('active', b === btn); });
      applyTemplateFilter();
    });
  });

  // search
  function runGlobalSearch() {
    var input = $('#global-search');
    state.search = input ? input.value.trim() : '';
    // also filter category row
    var q = state.search.toLowerCase();
    $$('.cat-item').forEach(function (item) {
      var name = (item.getAttribute('data-create') || '').toLowerCase();
      var label = (item.querySelector('.cat-label') ? item.querySelector('.cat-label').textContent : '').toLowerCase();
      item.style.display = (!q || name.indexOf(q) !== -1 || label.indexOf(q) !== -1) ? '' : 'none';
    });
    applyTemplateFilter();
    if (state.search) scrollToSection('#templates-section');
  }
  $('#global-search-btn').addEventListener('click', runGlobalSearch);
  $('#global-search').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); runGlobalSearch(); } });
  $('#global-search').addEventListener('input', function () {
    if (!$('#global-search').value.trim()) { state.search = ''; $$('.cat-item').forEach(function(i){ i.style.display=''; }); applyTemplateFilter(); }
  });
  // ---------- Project factory / presets ----------
  function sizeFromString(str) {
    var parts = String(str || '1080x1080').toLowerCase().split('x');
    return { w: parseInt(parts[0], 10) || 1080, h: parseInt(parts[1], 10) || 1080 };
  }
  function canvasDisplaySize(size) {
    // fit within editor nicely while preserving ratio
    var maxW = 860, maxH = 560;
    var w = size.w, h = size.h;
    var scale = Math.min(maxW / w, maxH / h, 1);
    return { w: Math.round(w * scale), h: Math.round(h * scale), scale: scale };
  }

  function makeTextElement(text, opts) {
    opts = opts || {};
    return {
      id: uid(),
      type: 'text',
      text: text,
      x: opts.x != null ? opts.x : 60,
      y: opts.y != null ? opts.y : 60,
      w: opts.w != null ? opts.w : 420,
      fontSize: opts.fontSize || 36,
      fontFamily: opts.fontFamily || "'DM Sans', sans-serif",
      fontWeight: opts.fontWeight || '700',
      color: opts.color || '#1F2A3D',
      align: opts.align || 'left'
    };
  }
  function makeShapeElement(opts) {
    opts = opts || {};
    return {
      id: uid(),
      type: 'shape',
      shape: opts.shape || 'rect',
      x: opts.x != null ? opts.x : 60,
      y: opts.y != null ? opts.y : 60,
      w: opts.w || 180,
      h: opts.h || 120,
      fill: opts.fill || '#A78BFA',
      radius: opts.radius != null ? opts.radius : 10,
      opacity: opts.opacity != null ? opts.opacity : 1
    };
  }
  function makeImageElement(opts) {
    opts = opts || {};
    return {
      id: uid(),
      type: 'image',
      x: opts.x != null ? opts.x : 60,
      y: opts.y != null ? opts.y : 60,
      w: opts.w || 260,
      h: opts.h || 180,
      src: opts.src || '',
      bg: opts.bg || 'linear-gradient(135deg,#8EC5FC,#E0C3FC)',
      label: opts.label || 'Image'
    };
  }

  function presetElements(preset, W, H) {
    var els = [];
    var pad = Math.round(W * 0.08);
    if (preset === 'presentation' || preset === 'pitch') {
      els.push(makeShapeElement({ x: 0, y: 0, w: W, h: H, fill: preset === 'pitch' ? '#F3EEFF' : '#F4F8FC', radius: 0 }));
      els.push(makeShapeElement({ x: pad, y: pad, w: 90, h: 8, fill: preset === 'pitch' ? '#A78BFA' : '#5BA4F5', radius: 4 }));
      els.push(makeTextElement(preset === 'pitch' ? 'Startup\nPitch Deck' : 'Business\nStrategy', { x: pad, y: pad + 30, w: W * 0.6, fontSize: Math.round(W * 0.075), fontFamily: "'Playfair Display', serif", fontWeight: '700', color: preset === 'pitch' ? '#2A2250' : '#1F3F63' }));
      els.push(makeTextElement('Present your ideas clearly and confidently.', { x: pad, y: H - pad - 60, w: W * 0.6, fontSize: Math.max(14, Math.round(W * 0.024)), fontWeight: '500', color: '#5D718A' }));
      els.push(makeShapeElement({ x: W - pad - W*0.28, y: pad, w: W*0.28, h: H - pad*2, fill: preset === 'pitch' ? '#DDD3F7' : '#DCEAF8', radius: 14 }));
    } else if (preset === 'social-sale') {
      els.push(makeShapeElement({ x:0,y:0,w:W,h:H, fill:'linear-gradient(135deg,#F6A06A 0%, #F27C8E 40%, #A06AF6 100%)', radius:0 }));
      els.push(makeShapeElement({ x: pad, y: pad, w: 140, h: 34, fill: 'rgba(255,255,255,0.9)', radius: 4 }));
      els.push(makeTextElement('SUMMER SALE', { x: pad+12, y: pad+8, w: 160, fontSize: 14, fontWeight: '800', color: '#3A2430' }));
      els.push(makeTextElement('Up to 50% off', { x: pad, y: H*0.45, w: W - pad*2, fontSize: Math.round(W*0.11), fontFamily: "'Playfair Display', serif", fontWeight: '700', color: '#FFFFFF' }));
      els.push(makeTextElement('Shop the collection now', { x: pad, y: H*0.45 + Math.round(W*0.14), w: W*0.7, fontSize: Math.max(14, Math.round(W*0.03)), fontWeight: '500', color: 'rgba(255,255,255,0.92)' }));
    } else if (preset === 'story') {
      els.push(makeShapeElement({ x:0,y:0,w:W,h:H, fill:'linear-gradient(180deg,#F59E7B 0%, #EF6A93 45%, #8B5CF6 100%)', radius:0 }));
      els.push(makeTextElement('NEW ARRIVAL', { x: pad, y: H*0.18, w: W-pad*2, fontSize: Math.max(14, Math.round(W*0.03)), fontWeight: '800', color: 'rgba(255,255,255,0.95)', align:'center' }));
      els.push(makeTextElement('Fresh\nStyle', { x: pad, y: H*0.32, w: W-pad*2, fontSize: Math.round(W*0.14), fontFamily: "'Playfair Display', serif", fontWeight: '700', color: '#FFFFFF', align:'center' }));
      els.push(makeTextElement('Swipe up to explore', { x: pad, y: H*0.72, w: W-pad*2, fontSize: Math.max(14, Math.round(W*0.032)), fontWeight: '500', color: 'rgba(255,255,255,0.92)', align:'center' }));
    } else if (preset === 'poster') {
      els.push(makeShapeElement({ x:0,y:0,w:W,h:H, fill:'linear-gradient(180deg,#2B1A4A 0%, #7C3FA0 45%, #E87A8A 100%)', radius:0 }));
      els.push(makeTextElement('LIVE EVENT', { x: pad, y: H*0.16, w: W-pad*2, fontSize: Math.max(12, Math.round(W*0.03)), fontWeight:'800', color:'#F2D7FF', align:'center' }));
      els.push(makeTextElement('MUSIC\nNIGHT', { x: pad, y: H*0.28, w: W-pad*2, fontSize: Math.round(W*0.16), fontFamily:"'Playfair Display', serif", fontWeight:'700', color:'#FFFFFF', align:'center' }));
      els.push(makeTextElement('Saturday � 8:00 PM', { x: pad, y: H*0.72, w: W-pad*2, fontSize: Math.max(13, Math.round(W*0.035)), fontWeight:'600', color:'rgba(255,255,255,0.92)', align:'center' }));
    } else if (preset === 'youtube') {
      els.push(makeShapeElement({ x:0,y:0,w:W,h:H, fill:'linear-gradient(135deg,#6D4DE8 0%, #9B5CF0 40%, #F06A88 100%)', radius:0 }));
      els.push(makeTextElement('NEW VIDEO', { x: pad, y: pad, w: 200, fontSize: 16, fontWeight:'800', color:'rgba(255,255,255,0.92)' }));
      els.push(makeTextElement('HOW TO\nGROW FAST', { x: pad, y: H*0.32, w: W*0.7, fontSize: Math.round(W*0.085), fontFamily:"'Playfair Display', serif", fontWeight:'700', color:'#FFFFFF' }));
      els.push(makeTextElement('5 tips you need to know', { x: pad, y: H*0.78, w: W*0.7, fontSize: Math.max(14, Math.round(W*0.028)), fontWeight:'600', color:'rgba(255,255,255,0.92)' }));
      els.push(makeShapeElement({ x: W - pad - 150, y: H - pad - 150, w: 150, h: 150, fill:'rgba(255,255,255,0.18)', radius: 20 }));
    } else if (preset === 'resume') {
      els.push(makeShapeElement({ x:0,y:0,w:W,h:H, fill:'#F7F8FA', radius:0 }));
      els.push(makeShapeElement({ x:0,y:0,w:W, h: Math.round(H*0.18), fill:'#2F4463', radius:0 }));
      els.push(makeTextElement('ALEX MORGAN', { x: pad, y: Math.round(H*0.05), w: W-pad*2, fontSize: Math.max(22, Math.round(W*0.055)), fontWeight:'800', color:'#FFFFFF' }));
      els.push(makeTextElement('Graphic Designer', { x: pad, y: Math.round(H*0.11), w: W-pad*2, fontSize: Math.max(12, Math.round(W*0.024)), fontWeight:'500', color:'#D6E3F3' }));
      els.push(makeTextElement('Profile', { x: pad, y: Math.round(H*0.24), w: 200, fontSize: 16, fontWeight:'800', color:'#2F4463' }));
      els.push(makeTextElement('Creative designer with a passion for clean, beautiful visuals and thoughtful branding.', { x: pad, y: Math.round(H*0.28), w: W-pad*2, fontSize: Math.max(12, Math.round(W*0.022)), fontWeight:'400', color:'#4A5C72' }));
      els.push(makeTextElement('Experience', { x: pad, y: Math.round(H*0.45), w: 200, fontSize: 16, fontWeight:'800', color:'#2F4463' }));
      els.push(makeTextElement('Senior Designer � Studio Name\n2022 - Present\n\nDesigner � Creative Agency\n2020 - 2022', { x: pad, y: Math.round(H*0.5), w: W-pad*2, fontSize: Math.max(12, Math.round(W*0.022)), fontWeight:'400', color:'#4A5C72' }));
    } else if (preset === 'video') {
      els.push(makeShapeElement({ x:0,y:0,w:W,h:H, fill:'linear-gradient(180deg,#5A8FB8 0%, #87B8A8 50%, #D8C9A8 100%)', radius:0 }));
      els.push(makeShapeElement({ x: W/2 - 45, y: H*0.35, w: 90, h: 90, fill:'rgba(255,255,255,0.25)', radius: 999 }));
      els.push(makeTextElement('?', { x: W/2 - 16, y: H*0.35 + 18, w: 60, fontSize: 40, fontWeight:'700', color:'#FFFFFF', align:'center' }));
      els.push(makeTextElement('Travel Vlog', { x: pad, y: H*0.62, w: W-pad*2, fontSize: Math.round(W*0.07), fontFamily:"'Playfair Display', serif", fontWeight:'700', color:'#FFFFFF', align:'center' }));
      els.push(makeTextElement('Your adventure begins', { x: pad, y: H*0.74, w: W-pad*2, fontSize: Math.max(14, Math.round(W*0.024)), fontWeight:'500', color:'rgba(255,255,255,0.92)', align:'center' }));
    } else {
      // default blank / social post / doc / website / whiteboard / custom
      var bg = '#FFFFFF';
      if (preset === 'doc') bg = '#FAFCFF';
      if (preset === 'whiteboard') bg = '#FBFCFE';
      if (preset === 'website') bg = '#F4F7FB';
      els.push(makeShapeElement({ x:0,y:0,w:W,h:H, fill:bg, radius:0 }));
      var title = 'Your headline here';
      var sub = 'Add your message and make this design your own.';
      if (preset === 'social') { title = 'Your Post Title'; sub = 'Share something beautiful with your audience.'; }
      if (preset === 'doc') { title = 'Document Title'; sub = 'Start writing your document here. Click any text to edit.'; }
      if (preset === 'website') { title = 'Your Website'; sub = 'A beautiful place to tell your story.'; }
      if (preset === 'whiteboard') { title = 'Brainstorm ideas'; sub = 'Map out your thoughts, plans, and next steps.'; }
      els.push(makeTextElement(title, { x: pad, y: pad + 10, w: W - pad*2, fontSize: Math.max(28, Math.round(W*0.07)), fontFamily:"'Playfair Display', serif", fontWeight:'700', color:'#1F2A3D' }));
      els.push(makeTextElement(sub, { x: pad, y: pad + Math.max(70, Math.round(W*0.12)), w: W - pad*2 - 40, fontSize: Math.max(14, Math.round(W*0.028)), fontWeight:'500', color:'#5D718A' }));
    }
    // Give elements unique ids (already have) and return
    return els;
  }

  function createProjectFromPreset(name, sizeStr, preset) {
    var size = sizeFromString(sizeStr);
    var disp = canvasDisplaySize(size);
    var project = {
      id: uid(),
      name: name || 'Untitled design',
      type: name || 'Design',
      preset: preset || 'blank',
      width: disp.w,
      height: disp.h,
      originalSize: size,
      bg: '#FFFFFF',
      elements: presetElements(preset || 'blank', disp.w, disp.h),
      createdAt: nowISO(),
      updatedAt: nowISO()
    };
    // set bg based on bottom-most full-canvas shape if it exists
    if (project.elements.length && project.elements[0].type === 'shape' && project.elements[0].w >= disp.w && project.elements[0].h >= disp.h) {
      project.bg = project.elements[0].fill || '#FFFFFF';
    }
    upsertProject(project);
    return project;
  }
  // ---------- Create/open design ----------
  function openEditor(project) {
    state.currentProject = JSON.parse(JSON.stringify(project));
    state.selectedElementId = null;
    state.zoom = 1;
    renderEditor();
    showView('editor');
  }

  function createAndOpen(name, sizeStr, preset) {
    var project = createProjectFromPreset(name, sizeStr, preset);
    showToast('"' + name + '" created. You can edit it now.');
    openEditor(project);
  }

  // Category clicks
  $$('.cat-item[data-create]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var name = btn.getAttribute('data-create') || 'Design';
      var size = btn.getAttribute('data-size') || '1080x1080';
      var preset = presetForName(name);
      createAndOpen(name, size, preset);
    });
  });

  // Template clicks
  $$('.tpl-card[data-create]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var name = btn.getAttribute('data-create') || 'Design';
      var size = btn.getAttribute('data-size') || '1080x1080';
      var preset = btn.getAttribute('data-tpl') || presetForName(name);
      createAndOpen(name, size, preset);
    });
  });

  // Top "Create a design" button
  $('#create-new-btn').addEventListener('click', function () { createAndOpen('Custom design', '1080x1080', 'blank'); });
  $('#projects-new-btn').addEventListener('click', function () { createAndOpen('New design', '1080x1080', 'blank'); });

  $('#see-all-projects').addEventListener('click', function () { showView('projects'); });

  function presetForName(name) {
    var n = (name || '').toLowerCase();
    if (n.indexOf('presentation') !== -1) return 'presentation';
    if (n.indexOf('instagram story') !== -1 || n.indexOf('story') !== -1) return 'story';
    if (n.indexOf('instagram') !== -1 || n.indexOf('social') !== -1) return 'social-sale';
    if (n.indexOf('youtube') !== -1) return 'youtube';
    if (n.indexOf('poster') !== -1) return 'poster';
    if (n.indexOf('resume') !== -1 || n.indexOf('doc') !== -1) return 'resume';
    if (n.indexOf('video') !== -1) return 'video';
    if (n.indexOf('whiteboard') !== -1) return 'whiteboard';
    if (n.indexOf('website') !== -1) return 'website';
    return 'blank';
  }

  // ---------- Recent & Projects rendering ----------
  function projectThumbStyle(project) {
    // use the background/full-bleed shape if present
    var bg = project.bg || '#ffffff';
    return 'background:' + bg + ';';
  }

  function renderRecent() {
    var grid = $('#recent-grid');
    if (!grid) return;
    var projects = loadProjects().sort(function(a,b){ return (b.updatedAt||'').localeCompare(a.updatedAt||''); }).slice(0,4);
    var html = '';
    html += '<button class="new-design-card" id="recent-new-card" type="button">' +
      '<div class="new-design-thumb"><div class="new-design-plus">+</div><div class="new-design-label">Create a new design</div></div>' +
      '<div class="recent-meta"><span class="recent-name">Blank design</span><span class="recent-info">Start from scratch</span></div>' +
    '</button>';
    projects.forEach(function (p) {
      html += recentCardHtml(p);
    });
    grid.innerHTML = html;
    var newBtn = $('#recent-new-card');
    if (newBtn) newBtn.addEventListener('click', function () { createAndOpen('New design', '1080x1080', 'blank'); });
    bindCardMenus(grid);
  }

  function recentCardHtml(p) {
    var title = escapeHtml(getProjectTitle(p));
    var sub = escapeHtml((p.type || 'Design'));
    var bg = p.bg || '#FFFFFF';
    return '<div class="recent-card-wrap" data-project-id="' + escapeHtml(p.id) + '">' +
      '<button class="card-menu-btn" type="button" aria-label="Project options" data-menu-btn="' + escapeHtml(p.id) + '">?</button>' +
      '<div class="card-menu" data-menu="' + escapeHtml(p.id) + '">' +
        '<button type="button" data-action="open" data-id="' + escapeHtml(p.id) + '">Open</button>' +
        '<button type="button" data-action="duplicate" data-id="' + escapeHtml(p.id) + '">Duplicate</button>' +
        '<button type="button" class="danger" data-action="delete" data-id="' + escapeHtml(p.id) + '">Delete</button>' +
      '</div>' +
      '<button class="recent-card" type="button" data-open-project="' + escapeHtml(p.id) + '">' +
        '<div class="recent-thumb" style="' + projectThumbStyle(p) + '">' +
          '<div class="recent-thumb-inner">' +
            '<div class="recent-mini-title">' + title + '</div>' +
            '<div class="recent-mini-sub">' + sub + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="recent-meta"><span class="recent-name">' + escapeHtml(p.name || 'Untitled design') + '</span><span class="recent-info">Edited ' + escapeHtml(fmtDate(p.updatedAt || p.createdAt)) + '</span></div>' +
      '</button>' +
    '</div>';
  }

  function getProjectTitle(p) {
    // pick first text element as title preview
    var t = (p.elements || []).find(function (el) { return el.type === 'text' && (el.text || '').trim(); });
    if (t) return (t.text || '').split('\n')[0].slice(0, 28);
    return p.name || 'Design';
  }

  function renderProjects() {
    var grid = $('#projects-grid');
    var empty = $('#projects-empty');
    if (!grid) return;
    var q = ($('#project-search') ? $('#project-search').value : '').toLowerCase().trim();
    var projects = loadProjects().sort(function(a,b){ return (b.updatedAt||'').localeCompare(a.updatedAt||''); });
    if (q) projects = projects.filter(function (p) { return (p.name || '').toLowerCase().indexOf(q) !== -1 || (p.type || '').toLowerCase().indexOf(q) !== -1; });
    if (projects.length === 0) {
      grid.innerHTML = '';
      if (empty) { empty.style.display = 'block'; empty.textContent = q ? 'No projects match your search.' : 'No projects yet. Create your first design!'; }
      return;
    }
    if (empty) empty.style.display = 'none';
    grid.innerHTML = projects.map(recentCardHtml).join('');
    bindCardMenus(grid);
  }

  function bindCardMenus(container) {
    // open
    $$('.recent-card[data-open-project]', container).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-open-project');
        var p = getProject(id);
        if (p) openEditor(p);
      });
    });
    // menu toggle
    $$('.card-menu-btn[data-menu-btn]', container).forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-menu-btn');
        var menu = $('[data-menu="' + CSS.escape(id) + '"]', container);
        // close others
        $$('.card-menu', container).forEach(function (m) { if (m !== menu) m.classList.remove('open'); });
        if (menu) menu.classList.toggle('open');
      });
    });
    // actions
    $$('.card-menu [data-action]', container).forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var action = btn.getAttribute('data-action');
        var id = btn.getAttribute('data-id');
        var menu = btn.closest('.card-menu');
        if (menu) menu.classList.remove('open');
        if (action === 'open') { var p = getProject(id); if (p) openEditor(p); }
        if (action === 'duplicate') { duplicateProject(id); renderRecent(); renderProjects(); showToast('Project duplicated.'); }
        if (action === 'delete') {
          if (confirm('Delete this design?')) { deleteProject(id); renderRecent(); renderProjects(); showToast('Design deleted.'); }
        }
      });
    });
  }

  // close menus on outside click
  document.addEventListener('click', function () { $$('.card-menu.open').forEach(function(m){ m.classList.remove('open'); }); });

  // project search
  var projectSearch = $('#project-search');
  if (projectSearch) projectSearch.addEventListener('input', renderProjects);
  // ---------- Editor rendering ----------
  var canvas = $('#design-canvas');
  var canvasWrap = $('#canvas-wrap');

  function renderEditor() {
    var p = state.currentProject;
    if (!p) return;
    $('#editor-title').value = p.name || 'Untitled design';
    canvas.style.width = p.width + 'px';
    canvas.style.height = p.height + 'px';
    canvas.style.background = p.bg || '#FFFFFF';
    applyZoom();
    renderCanvasElements();
    syncPropsPanel();
    renderDrawer(currentPanel);
  }

  function renderCanvasElements() {
    var p = state.currentProject;
    if (!p) return;
    canvas.innerHTML = '';
    (p.elements || []).forEach(function (el) {
      var node = document.createElement('div');
      node.className = 'canvas-el' + (el.id === state.selectedElementId ? ' selected' : '');
      node.dataset.elId = el.id;
      node.style.left = (el.x || 0) + 'px';
      node.style.top = (el.y || 0) + 'px';
      node.style.width = (el.w || 100) + 'px';
      if (el.h) node.style.height = el.h + 'px';

      if (el.type === 'text') {
        node.classList.add('canvas-el-text');
        node.textContent = el.text || '';
        node.style.fontSize = (el.fontSize || 32) + 'px';
        node.style.fontFamily = el.fontFamily || "'DM Sans', sans-serif";
        node.style.fontWeight = el.fontWeight || '700';
        node.style.color = el.color || '#1F2A3D';
        node.style.textAlign = el.align || 'left';
        node.style.lineHeight = '1.15';
      } else if (el.type === 'shape') {
        node.classList.add('canvas-el-shape');
        node.style.height = (el.h || 100) + 'px';
        node.style.background = el.fill || '#A78BFA';
        node.style.borderRadius = (el.radius != null ? el.radius : 8) + 'px';
        node.style.opacity = (el.opacity != null ? el.opacity : 1);
      } else if (el.type === 'image') {
        node.classList.add('canvas-el-image');
        node.style.height = (el.h || 160) + 'px';
        node.style.borderRadius = '8px';
        if (el.src) {
          node.style.backgroundImage = 'url("' + el.src + '")';
        } else {
          node.style.background = el.bg || 'linear-gradient(135deg,#8EC5FC,#E0C3FC)';
        }
        if (!el.src) {
          node.style.display = 'flex';
          node.style.alignItems = 'flex-end';
          node.style.padding = '10px';
          var label = document.createElement('span');
          label.style.fontSize = '11px';
          label.style.fontWeight = '700';
          label.style.color = 'rgba(255,255,255,0.9)';
          label.style.background = 'rgba(0,0,0,0.2)';
          label.style.padding = '4px 6px';
          label.style.borderRadius = '4px';
          label.textContent = el.label || 'Image';
          node.appendChild(label);
        }
      }

      node.addEventListener('pointerdown', onElementPointerDown);
      node.addEventListener('click', function (e) { e.stopPropagation(); selectElement(el.id); });
      canvas.appendChild(node);
    });
  }

  function selectElement(id) {
    state.selectedElementId = id;
    $$('.canvas-el', canvas).forEach(function (n) { n.classList.toggle('selected', n.dataset.elId === id); });
    syncPropsPanel();
  }

  function getSelectedElement() {
    if (!state.currentProject || !state.selectedElementId) return null;
    return (state.currentProject.elements || []).find(function (el) { return el.id === state.selectedElementId; }) || null;
  }

  function updateSelected(mutator) {
    var el = getSelectedElement();
    if (!el) return;
    mutator(el);
    markDirtyAndSave();
    renderCanvasElements();
    syncPropsPanel();
  }

  // Deselect on canvas background click
  canvas.addEventListener('click', function (e) {
    if (e.target === canvas) { state.selectedElementId = null; renderCanvasElements(); syncPropsPanel(); }
  });

  // ---------- Dragging ----------
  var drag = null;
  function onElementPointerDown(e) {
    if (e.button !== 0) return;
    var id = this.dataset.elId;
    selectElement(id);
    var el = getSelectedElement();
    if (!el) return;
    drag = {
      id: id,
      startX: e.clientX,
      startY: e.clientY,
      origX: el.x || 0,
      origY: el.y || 0,
      pointerId: e.pointerId
    };
    this.setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  window.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var el = (state.currentProject.elements || []).find(function (x) { return x.id === drag.id; });
    if (!el) return;
    var dx = (e.clientX - drag.startX) / state.zoom;
    var dy = (e.clientY - drag.startY) / state.zoom;
    el.x = Math.round(drag.origX + dx);
    el.y = Math.round(drag.origY + dy);
    // live update node
    var node = canvas.querySelector('[data-el-id="' + CSS.escape(el.id) + '"]');
    if (node) { node.style.left = el.x + 'px'; node.style.top = el.y + 'px'; }
  });
  window.addEventListener('pointerup', function (e) {
    if (!drag) return;
    drag = null;
    markDirtyAndSave();
  });

  // ---------- Props panel ----------
  function syncPropsPanel() {
    var el = getSelectedElement();
    var textProps = $('#text-props');
    var textInput = $('#prop-text');
    var fontSel = $('#prop-font');
    var sizeInput = $('#prop-size');
    var colorInput = $('#prop-color');

    // background swatches
    $$('.color-swatch[data-bg]').forEach(function (sw) {
      sw.classList.toggle('active', (state.currentProject && sw.getAttribute('data-bg').toLowerCase() === (state.currentProject.bg || '').toLowerCase()));
    });

    if (!el || el.type !== 'text') {
      textProps.style.opacity = '0.55';
      textInput.value = '';
      textInput.placeholder = 'Select a text element to edit...';
      textInput.disabled = true;
      fontSel.disabled = true;
      sizeInput.disabled = true;
      colorInput.disabled = true;
      return;
    }
    textProps.style.opacity = '1';
    textInput.disabled = false;
    fontSel.disabled = false;
    sizeInput.disabled = false;
    colorInput.disabled = false;
    textInput.placeholder = 'Edit selected text...';
    textInput.value = el.text || '';
    fontSel.value = el.fontFamily || "'DM Sans', sans-serif";
    sizeInput.value = el.fontSize || 36;
    colorInput.value = toHexColor(el.color || '#1f2a3d');
  }

  function toHexColor(color) {
    // handle basic hex or rgb; fallback
    if (!color) return '#1f2a3d';
    if (color[0] === '#') {
      if (color.length === 4) {
        return '#' + color[1]+color[1]+color[2]+color[2]+color[3]+color[3];
      }
      return color.slice(0,7);
    }
    var m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (m) {
      return '#' + [m[1],m[2],m[3]].map(function(n){ var h=parseInt(n,10).toString(16); return h.length===1?'0'+h:h; }).join('');
    }
    return '#1f2a3d';
  }

  $('#prop-text').addEventListener('input', function () {
    updateSelected(function (el) { el.text = $('#prop-text').value; });
  });
  $('#prop-font').addEventListener('change', function () {
    updateSelected(function (el) { el.fontFamily = $('#prop-font').value; });
  });
  $('#prop-size').addEventListener('input', function () {
    var v = clamp(parseInt($('#prop-size').value, 10) || 36, 10, 200);
    updateSelected(function (el) { el.fontSize = v; });
  });
  $('#prop-color').addEventListener('input', function () {
    updateSelected(function (el) { el.color = $('#prop-color').value; });
  });
  $('#prop-bold').addEventListener('click', function () {
    updateSelected(function (el) { el.fontWeight = (el.fontWeight === '800' || el.fontWeight === '700') ? '500' : '800'; });
  });

  // background
  $$('.color-swatch[data-bg]').forEach(function (sw) {
    sw.addEventListener('click', function () {
      if (!state.currentProject) return;
      var bg = sw.getAttribute('data-bg');
      state.currentProject.bg = bg;
      // also update first full background shape if present
      var first = state.currentProject.elements[0];
      if (first && first.type === 'shape' && first.w >= state.currentProject.width && first.h >= state.currentProject.height) {
        first.fill = bg;
      }
      markDirtyAndSave();
      renderEditor();
    });
  });
  $('#bg-color-picker').addEventListener('input', function (e) {
    if (!state.currentProject) return;
    state.currentProject.bg = e.target.value;
    var first = state.currentProject.elements[0];
    if (first && first.type === 'shape' && first.w >= state.currentProject.width && first.h >= state.currentProject.height) {
      first.fill = e.target.value;
    }
    markDirtyAndSave();
    renderEditor();
  });

  // quick add
  $('#quick-add-heading').addEventListener('click', function () { addText('Add a heading', 44, '800'); });
  $('#quick-add-subheading').addEventListener('click', function () { addText('Add a subheading', 26, '700'); });
  $('#quick-add-body').addEventListener('click', function () { addText('Add a little bit of body text', 16, '500'); });
  $('#quick-add-rect').addEventListener('click', function () { addShape(); });

  function addText(text, size, weight) {
    if (!state.currentProject) return;
    var el = makeTextElement(text, { x: 80, y: 80 + (state.currentProject.elements.length * 10) % 180, w: Math.round(state.currentProject.width * 0.6), fontSize: size, fontWeight: weight, color: isDarkBg(state.currentProject.bg) ? '#FFFFFF' : '#1F2A3D' });
    state.currentProject.elements.push(el);
    state.selectedElementId = el.id;
    markDirtyAndSave();
    renderEditor();
    showToast('Text added.');
  }
  function addShape() {
    if (!state.currentProject) return;
    var el = makeShapeElement({ x: 100, y: 100, w: 200, h: 130, fill: '#A78BFA', radius: 14 });
    state.currentProject.elements.push(el);
    state.selectedElementId = el.id;
    markDirtyAndSave();
    renderEditor();
    showToast('Shape added.');
  }
  function isDarkBg(bg) {
    if (!bg) return false;
    if (bg.indexOf('gradient') !== -1) return true;
    var hex = toHexColor(bg);
    var r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
    return (r*299 + g*587 + b*114) / 1000 < 140;
  }
  // ---------- Editor actions ----------
  $('#ctx-delete').addEventListener('click', function () {
    if (!state.currentProject || !state.selectedElementId) { showToast('Select an element to delete.'); return; }
    state.currentProject.elements = state.currentProject.elements.filter(function (el) { return el.id !== state.selectedElementId; });
    state.selectedElementId = null;
    markDirtyAndSave();
    renderEditor();
  });
  $('#ctx-duplicate').addEventListener('click', function () {
    var el = getSelectedElement();
    if (!el) { showToast('Select an element to duplicate.'); return; }
    var copy = JSON.parse(JSON.stringify(el));
    copy.id = uid();
    copy.x = (copy.x || 0) + 20;
    copy.y = (copy.y || 0) + 20;
    state.currentProject.elements.push(copy);
    state.selectedElementId = copy.id;
    markDirtyAndSave();
    renderEditor();
  });
  $('#ctx-forward').addEventListener('click', function () { moveLayer(1); });
  $('#ctx-backward').addEventListener('click', function () { moveLayer(-1); });
  function moveLayer(dir) {
    if (!state.currentProject || !state.selectedElementId) { showToast('Select an element first.'); return; }
    var arr = state.currentProject.elements;
    var idx = arr.findIndex(function (el) { return el.id === state.selectedElementId; });
    if (idx < 0) return;
    var newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= arr.length) return;
    var item = arr.splice(idx, 1)[0];
    arr.splice(newIdx, 0, item);
    markDirtyAndSave();
    renderEditor();
  }

  // zoom
  function applyZoom() {
    canvasWrap.style.transform = 'scale(' + state.zoom + ')';
    $('#zoom-label').textContent = Math.round(state.zoom * 100) + '%';
  }
  $('#zoom-in').addEventListener('click', function () { state.zoom = clamp(state.zoom + 0.1, 0.3, 2); applyZoom(); });
  $('#zoom-out').addEventListener('click', function () { state.zoom = clamp(state.zoom - 0.1, 0.3, 2); applyZoom(); });
  $('#zoom-fit').addEventListener('click', function () {
    var stage = $('#canvas-stage');
    if (!stage || !state.currentProject) return;
    var pad = 80;
    var availW = stage.clientWidth - pad;
    var availH = stage.clientHeight - pad;
    state.zoom = clamp(Math.min(availW / state.currentProject.width, availH / state.currentProject.height, 1), 0.2, 2);
    applyZoom();
  });

  // title rename
  $('#editor-title').addEventListener('input', function () {
    if (!state.currentProject) return;
    state.currentProject.name = $('#editor-title').value.trim() || 'Untitled design';
    markDirtyAndSave();
  });

  // save indicator
  var saveTimer = null;
  function markDirtyAndSave() {
    if (!state.currentProject) return;
    upsertProject(state.currentProject);
    var ind = $('#save-indicator');
    if (ind) ind.textContent = 'Saving...';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { if (ind) ind.textContent = 'All changes saved'; renderRecent(); }, 500);
  }

  // back to home
  $('#editor-back').addEventListener('click', function () {
    markDirtyAndSave();
    showView('home');
  });

  // resize
  $('#editor-resize-btn').addEventListener('click', function () {
    if (!state.currentProject) return;
    var current = state.currentProject.width + 'x' + state.currentProject.height;
    var input = prompt('Enter new size as width x height (example: 1080x1080, 1920x1080, 1280x720):', current);
    if (!input) return;
    var size = sizeFromString(input);
    var disp = canvasDisplaySize(size);
    state.currentProject.width = disp.w;
    state.currentProject.height = disp.h;
    state.currentProject.originalSize = size;
    // adjust background shape
    var first = state.currentProject.elements[0];
    if (first && first.type === 'shape' && first.w >= 100 && first.h >= 100) { first.w = disp.w; first.h = disp.h; }
    markDirtyAndSave();
    renderEditor();
    showToast('Canvas resized.');
  });

  function preloadProjectImages(project, cb) {
    var imgs = (project.elements || []).filter(function(el){ return el.type === 'image' && el.src && el.src.indexOf('data:') === 0; });
    if (imgs.length === 0) { cb(); return; }
    var remaining = imgs.length;
    imgs.forEach(function(el){
      var img = getCachedImage(el.src);
      if (img.complete && img.naturalWidth) { remaining--; if (remaining === 0) cb(); }
      else {
        var done = function(){ remaining--; if (remaining === 0) cb(); };
        img.onload = done; img.onerror = done;
      }
    });
  }

  // preview
  $('#editor-preview-btn').addEventListener('click', function () {
    if (!state.currentProject) return;
    preloadProjectImages(state.currentProject, function(){
      var data = renderProjectToDataUrl(state.currentProject);
      var w = window.open('', '_blank');
      if (!w) { showToast('Popup blocked. Please allow popups to preview.'); return; }
      w.document.write('<!DOCTYPE html><html><head><title>' + escapeHtml(state.currentProject.name) + ' - Preview</title>' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B1020;padding:24px;font-family:Arial,sans-serif}img{max-width:100%;height:auto;box-shadow:0 20px 60px rgba(0,0,0,.4);border-radius:6px;background:#fff}</style></head>' +
        '<body><img src="' + data + '" alt="Design preview"></body></html>');
      w.document.close();
    });
  });

  // download
  $('#editor-download-btn').addEventListener('click', function () {
    if (!state.currentProject) return;
    preloadProjectImages(state.currentProject, function(){
      var data = renderProjectToDataUrl(state.currentProject);
      var a = document.createElement('a');
      var safeName = (state.currentProject.name || 'creative-hub-design').replace(/[^a-z0-9\-_ ]/gi, '').trim() || 'creative-hub-design';
      a.href = data;
      a.download = safeName + '.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('Design downloaded as PNG.');
    });
  });

  // ---------- Render project to PNG (canvas) ----------
  function renderProjectToDataUrl(project) {
    var c = document.createElement('canvas');
    c.width = project.width;
    c.height = project.height;
    var ctx = c.getContext('2d');

    // background
    paintBackground(ctx, project.bg || '#FFFFFF', c.width, c.height);

    (project.elements || []).forEach(function (el) {
      if (el.type === 'shape') {
        drawShape(ctx, el, c.width, c.height);
      } else if (el.type === 'text') {
        drawText(ctx, el);
      } else if (el.type === 'image') {
        drawImagePlaceholder(ctx, el);
      }
    });

    return c.toDataURL('image/png');
  }

  function paintBackground(ctx, bg, w, h) {
    if (!bg || bg.indexOf('gradient') === -1) {
      ctx.fillStyle = bg || '#FFFFFF';
      ctx.fillRect(0,0,w,h);
      return;
    }
    // simple gradient parsing (linear)
    var grad = ctx.createLinearGradient(0,0,w,h);
    // extract color stops roughly
    var colors = bg.match(/#(?:[0-9a-fA-F]{3,8})|rgba?\([^)]+\)/g) || ['#7C5CFC', '#5BA4F5'];
    if (colors.length === 1) colors.push(colors[0]);
    colors.forEach(function (color, i) {
      grad.addColorStop(colors.length === 1 ? 0 : i / (colors.length - 1), color);
    });
    ctx.fillStyle = grad;
    ctx.fillRect(0,0,w,h);
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r || 0, w/2, h/2);
    ctx.beginPath();
    ctx.moveTo(x+r, y);
    ctx.arcTo(x+w, y, x+w, y+h, r);
    ctx.arcTo(x+w, y+h, x, y+h, r);
    ctx.arcTo(x, y+h, x, y, r);
    ctx.arcTo(x, y, x+w, y, r);
    ctx.closePath();
  }

  function drawShape(ctx, el, cw, ch) {
    ctx.save();
    ctx.globalAlpha = (el.opacity != null ? el.opacity : 1);
    var fill = el.fill || '#A78BFA';
    if (fill.indexOf('gradient') !== -1) {
      var g = ctx.createLinearGradient(el.x||0, el.y||0, (el.x||0)+(el.w||100), (el.y||0)+(el.h||100));
      var colors = fill.match(/#(?:[0-9a-fA-F]{3,8})|rgba?\([^)]+\)/g) || ['#A78BFA','#60A5FA'];
      if (colors.length === 1) colors.push(colors[0]);
      colors.forEach(function (c,i){ g.addColorStop(colors.length===1?0:i/(colors.length-1), c); });
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = fill;
    }
    roundRect(ctx, el.x||0, el.y||0, el.w||100, el.h||100, el.radius||0);
    ctx.fill();
    ctx.restore();
  }

  function drawText(ctx, el) {
    var text = String(el.text || '');
    var lines = text.split('\n');
    var fontSize = el.fontSize || 32;
    var fontFamily = (el.fontFamily || "DM Sans, sans-serif").replace(/'/g, '');
    var weight = el.fontWeight || '700';
    ctx.save();
    ctx.fillStyle = el.color || '#1F2A3D';
    ctx.font = weight + ' ' + fontSize + 'px ' + fontFamily;
    ctx.textBaseline = 'top';
    var align = el.align || 'left';
    ctx.textAlign = align;
    var x = el.x || 0;
    var maxW = el.w || 400;
    if (align === 'center') x = (el.x || 0) + maxW / 2;
    if (align === 'right') x = (el.x || 0) + maxW;
    var lineH = fontSize * 1.2;
    var y = (el.y || 0) + 6;
    lines.forEach(function (line) {
      // simple wrap
      wrapTextLine(ctx, line, x, y, maxW, lineH, align);
      // count wrapped lines to advance y
      var wrapped = countWrappedLines(ctx, line, maxW);
      y += lineH * wrapped;
    });
    ctx.restore();
  }

  function countWrappedLines(ctx, text, maxWidth) {
    if (!text) return 1;
    var words = text.split(' ');
    var line = '';
    var count = 1;
    for (var n = 0; n < words.length; n++) {
      var test = line ? line + ' ' + words[n] : words[n];
      if (ctx.measureText(test).width > maxWidth && line) { line = words[n]; count++; }
      else { line = test; }
    }
    return count;
  }
  function wrapTextLine(ctx, text, x, y, maxWidth, lineHeight, align) {
    if (!text) { return; }
    var words = text.split(' ');
    var line = '';
    var curY = y;
    for (var n = 0; n < words.length; n++) {
      var test = line ? line + ' ' + words[n] : words[n];
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, curY);
        line = words[n];
        curY += lineHeight;
      } else {
        line = test;
      }
    }
    ctx.fillText(line, x, curY);
  }

  function drawImagePlaceholder(ctx, el) {
    ctx.save();
    roundRect(ctx, el.x||0, el.y||0, el.w||100, el.h||100, 8);
    ctx.clip();
    if (el.src && el.src.indexOf('data:') === 0) {
      // can't draw async here; draw placeholder. (For uploaded images we also store dataURL and draw synchronously via cached Image)
      var img = getCachedImage(el.src);
      if (img && img.complete && img.naturalWidth) {
        ctx.drawImage(img, el.x||0, el.y||0, el.w||100, el.h||100);
      } else {
        drawPhotoGradient(ctx, el);
      }
    } else {
      drawPhotoGradient(ctx, el);
    }
    ctx.restore();
  }

  function drawPhotoGradient(ctx, el) {
    var g = ctx.createLinearGradient(el.x||0, el.y||0, (el.x||0)+(el.w||100), (el.y||0)+(el.h||100));
    g.addColorStop(0, '#8EC5FC');
    g.addColorStop(1, '#B69DF8');
    ctx.fillStyle = g;
    ctx.fillRect(el.x||0, el.y||0, el.w||100, el.h||100);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '700 14px DM Sans, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(el.label || 'Image', (el.x||0) + (el.w||100)/2, (el.y||0) + (el.h||100)/2);
  }

  var imageCache = {};
  function getCachedImage(src) {
    if (imageCache[src]) return imageCache[src];
    var img = new Image();
    img.src = src;
    imageCache[src] = img;
    return img;
  }
  // ---------- Drawer panels ----------
  var currentPanel = 'templates';

  function setPanel(panel) {
    currentPanel = panel;
    $$('.side-tool[data-panel]').forEach(function (btn) { btn.classList.toggle('active', btn.getAttribute('data-panel') === panel); });
    renderDrawer(panel);
  }
  $$('.side-tool[data-panel]').forEach(function (btn) {
    btn.addEventListener('click', function () { setPanel(btn.getAttribute('data-panel')); });
  });
  $('#drawer-close').addEventListener('click', function () {
    // just show templates as default "closed-ish" state; keep drawer visible but simple
    setPanel('templates');
    showToast('Panel reset to Templates.');
  });

  function renderDrawer(panel) {
    var title = $('#drawer-title');
    var body = $('#drawer-body');
    if (!title || !body) return;
    if (!state.currentProject) return;

    if (panel === 'templates') {
      title.textContent = 'Templates';
      body.innerHTML =
        '<p class="drawer-hint">Switch this design to a different template layout.</p>' +
        '<div class="drawer-grid">' +
          drawerTpl('Presentation', 'presentation', 'linear-gradient(180deg,#F1F5F9,#DCE8F4)') +
          drawerTpl('Social Post', 'social-sale', 'linear-gradient(135deg,#F6A06A,#A06AF6)') +
          drawerTpl('Poster', 'poster', 'linear-gradient(180deg,#2B1A4A,#E87A8A)') +
          drawerTpl('YouTube', 'youtube', 'linear-gradient(135deg,#6D4DE8,#F06A88)') +
          drawerTpl('Resume', 'resume', 'linear-gradient(180deg,#2F4463,#F7F8FA)') +
          drawerTpl('Video', 'video', 'linear-gradient(180deg,#5A8FB8,#D8C9A8)') +
        '</div>';
      $$('.drawer-tpl[data-preset]', body).forEach(function (btn) {
        btn.addEventListener('click', function () {
          applyPresetToCurrent(btn.getAttribute('data-preset'));
        });
      });
      return;
    }

    if (panel === 'elements') {
      title.textContent = 'Elements';
      body.innerHTML =
        '<p class="drawer-hint">Add shapes and simple elements to your design.</p>' +
        '<div class="drawer-list">' +
          drawerBtn('rect', 'Rectangle', 'Add a rectangle shape') +
          drawerBtn('circle', 'Circle', 'Add a circle shape') +
          drawerBtn('line', 'Line', 'Add a line shape') +
        '</div>' +
        '<p class="drawer-subhead">Stickers / accents</p>' +
        '<div class="drawer-list">' +
          drawerBtn('star', 'Star accent', 'Add a highlight shape') +
          drawerBtn('badge', 'Badge', 'Add a badge block') +
        '</div>';
      body.querySelectorAll('[data-shape]').forEach(function (btn) {
        btn.addEventListener('click', function () { addShapeByKind(btn.getAttribute('data-shape')); });
      });
      return;
    }

    if (panel === 'text') {
      title.textContent = 'Text';
      body.innerHTML =
        '<p class="drawer-hint">Add text to your design. Click text on the canvas to edit it.</p>' +
        '<div class="drawer-list">' +
          '<button class="drawer-btn" id="drawer-add-heading" type="button"><span class="drawer-btn-icon" style="font-family:Georgia,serif;font-weight:700;">H</span><span><strong style="display:block;color:#1f2a3d;">Add a heading</strong><span style="font-size:12px;color:#6A7C92;font-weight:500;">Big bold title</span></span></button>' +
          '<button class="drawer-btn" id="drawer-add-sub" type="button"><span class="drawer-btn-icon" style="font-weight:700;">S</span><span><strong style="display:block;color:#1f2a3d;">Add a subheading</strong><span style="font-size:12px;color:#6A7C92;font-weight:500;">Medium subtitle</span></span></button>' +
          '<button class="drawer-btn" id="drawer-add-body" type="button"><span class="drawer-btn-icon" style="font-size:13px;">Aa</span><span><strong style="display:block;color:#1f2a3d;">Add body text</strong><span style="font-size:12px;color:#6A7C92;font-weight:500;">Small paragraph text</span></span></button>' +
        '</div>';
      $('#drawer-add-heading').addEventListener('click', function(){ addText('Add a heading', 46, '800'); });
      $('#drawer-add-sub').addEventListener('click', function(){ addText('Add a subheading', 26, '700'); });
      $('#drawer-add-body').addEventListener('click', function(){ addText('Add a little bit of body text', 16, '500'); });
      return;
    }

    if (panel === 'uploads') {
      title.textContent = 'Uploads';
      body.innerHTML =
        '<p class="drawer-hint">Upload an image from your device and add it to your design.</p>' +
        '<div class="upload-box">' +
          '<p>Upload a JPG or PNG image from your computer.</p>' +
          '<button class="btn btn-primary" id="upload-trigger" type="button">Upload image</button>' +
          '<input type="file" id="upload-input" class="upload-input" accept="image/*">' +
        '</div>' +
        '<p class="drawer-subhead">Tip</p>' +
        '<p class="drawer-hint" style="margin-bottom:0;">Uploaded images are added to the canvas. You can drag them to reposition.</p>';
      $('#upload-trigger').addEventListener('click', function () { $('#upload-input').click(); });
      $('#upload-input').addEventListener('change', handleUpload);
      return;
    }

    if (panel === 'photos') {
      title.textContent = 'Photos';
      body.innerHTML =
        '<p class="drawer-hint">Add a photo-style block (free gradient placeholders you can replace with uploads).</p>' +
        '<div class="photo-grid">' +
          photoBtn('Sunset', 'linear-gradient(135deg,#F6A06A,#F27C8E)') +
          photoBtn('Ocean', 'linear-gradient(135deg,#5BA4F5,#7DDCEA)') +
          photoBtn('Lavender', 'linear-gradient(135deg,#A78BFA,#F0ABFC)') +
          photoBtn('Forest', 'linear-gradient(135deg,#34D399,#6EE7B7)') +
          photoBtn('Warm', 'linear-gradient(135deg,#F2C98A,#F59E7B)') +
          photoBtn('Night', 'linear-gradient(135deg,#2B3A67,#7C5CFC)') +
        '</div>';
      $$('.photo-btn[data-photo-bg]', body).forEach(function (btn) {
        btn.addEventListener('click', function () { addPhotoBlock(btn.getAttribute('data-photo-bg'), btn.getAttribute('data-photo-label')); });
      });
      return;
    }

    if (panel === 'ai') {
      title.textContent = 'Creative Hub AI';
      body.innerHTML =
        '<div class="ai-panel-box">' +
          '<p><strong style="color:#3F2E7A;">Describe what you want.</strong><br>AI will generate a new layout on your canvas.</p>' +
          '<input type="text" class="ai-panel-input" id="drawer-ai-input" placeholder="e.g. A poster for a coffee shop">' +
          '<button class="btn btn-primary btn-block" id="drawer-ai-generate" type="button">Generate design</button>' +
        '</div>' +
        '<p class="drawer-subhead">Quick ideas</p>' +
        '<div class="drawer-list">' +
          '<button class="drawer-btn" data-ai-prompt="Instagram post for a summer sale"><span class="drawer-btn-icon">?</span><span>Summer sale post</span></button>' +
          '<button class="drawer-btn" data-ai-prompt="Business presentation about marketing strategy"><span class="drawer-btn-icon">?</span><span>Marketing presentation</span></button>' +
          '<button class="drawer-btn" data-ai-prompt="Poster for a music night event"><span class="drawer-btn-icon">?</span><span>Music night poster</span></button>' +
        '</div>';
      $('#drawer-ai-generate').addEventListener('click', function () {
        var v = ($('#drawer-ai-input').value || '').trim();
        if (!v) { showToast('Type a prompt first.'); return; }
        generateDesignFromPrompt(v);
      });
      $('#drawer-ai-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#drawer-ai-generate').click(); } });
      $$('.drawer-btn[data-ai-prompt]', body).forEach(function (btn) {
        btn.addEventListener('click', function () { $('#drawer-ai-input').value = btn.getAttribute('data-ai-prompt'); $('#drawer-ai-generate').click(); });
      });
      return;
    }

    if (panel === 'projects') {
      title.textContent = 'Projects';
      var projects = loadProjects().sort(function(a,b){ return (b.updatedAt||'').localeCompare(a.updatedAt||''); }).slice(0,8);
      var list = projects.map(function (p) {
        return '<button class="drawer-btn" data-open-project-id="' + escapeHtml(p.id) + '">' +
          '<span class="drawer-btn-icon" style="background:#EEF2F8;color:#5A6C84;">?</span>' +
          '<span><strong style="display:block;color:#1f2a3d;">' + escapeHtml(p.name || 'Untitled') + '</strong>' +
          '<span style="font-size:12px;color:#6A7C92;font-weight:500;">' + escapeHtml(p.type || 'Design') + '</span></span></button>';
      }).join('');
      body.innerHTML = '<p class="drawer-hint">Open one of your saved projects.</p><div class="drawer-list">' +
        (list || '<p class="drawer-hint">No saved projects yet.</p>') + '</div>';
      $$('.drawer-btn[data-open-project-id]', body).forEach(function (btn) {
        btn.addEventListener('click', function () {
          var p = getProject(btn.getAttribute('data-open-project-id'));
          if (p) openEditor(p);
        });
      });
      return;
    }
  }

  function drawerTpl(name, preset, bg) {
    return '<button class="drawer-tpl" data-preset="' + escapeHtml(preset) + '" type="button">' +
      '<div class="drawer-tpl-thumb" style="background:' + bg + ';"></div>' +
      '<span class="drawer-tpl-name">' + escapeHtml(name) + '</span>' +
    '</button>';
  }
  function drawerBtn(kind, title, desc) {
    var icon = kind === 'circle' ? '?' : kind === 'line' ? '�' : kind === 'star' ? '?' : kind === 'badge' ? '?' : '?';
    return '<button class="drawer-btn" data-shape="' + escapeHtml(kind) + '" type="button">' +
      '<span class="drawer-btn-icon">' + icon + '</span>' +
      '<span><strong style="display:block;color:#1f2a3d;">' + escapeHtml(title) + '</strong>' +
      '<span style="font-size:12px;color:#6A7C92;font-weight:500;">' + escapeHtml(desc) + '</span></span></button>';
  }
  function photoBtn(label, bg) {
    return '<button class="photo-btn" data-photo-bg="' + escapeHtml(bg) + '" data-photo-label="' + escapeHtml(label) + '" style="background:' + bg + ';" type="button"><span>' + escapeHtml(label) + '</span></button>';
  }

  function applyPresetToCurrent(preset) {
    if (!state.currentProject) return;
    var p = state.currentProject;
    p.preset = preset;
    p.elements = presetElements(preset, p.width, p.height);
    if (p.elements.length && p.elements[0].type === 'shape') p.bg = p.elements[0].fill || p.bg;
    state.selectedElementId = null;
    markDirtyAndSave();
    renderEditor();
    showToast('Template applied.');
  }

  function addShapeByKind(kind) {
    if (!state.currentProject) return;
    var el;
    if (kind === 'circle') el = makeShapeElement({ x: 120, y: 120, w: 140, h: 140, fill: '#F2C98A', radius: 999 });
    else if (kind === 'line') el = makeShapeElement({ x: 100, y: 140, w: 260, h: 8, fill: '#5BA4F5', radius: 8 });
    else if (kind === 'star') el = makeTextElement('?', { x: 120, y: 100, w: 100, fontSize: 72, fontWeight: '700', color: '#F2C98A', fontFamily: "Arial, sans-serif" });
    else if (kind === 'badge') {
      el = makeShapeElement({ x: 100, y: 100, w: 180, h: 54, fill: '#7C5CFC', radius: 999 });
      state.currentProject.elements.push(el);
      var label = makeTextElement('Your badge', { x: 126, y: 114, w: 140, fontSize: 18, fontWeight: '700', color: '#FFFFFF' });
      state.currentProject.elements.push(label);
      state.selectedElementId = label.id;
      markDirtyAndSave(); renderEditor(); showToast('Badge added.'); return;
    } else {
      el = makeShapeElement({ x: 100, y: 100, w: 220, h: 140, fill: '#A78BFA', radius: 12 });
    }
    state.currentProject.elements.push(el);
    state.selectedElementId = el.id;
    markDirtyAndSave();
    renderEditor();
    showToast('Element added.');
  }

  function addPhotoBlock(bg, label) {
    if (!state.currentProject) return;
    var el = makeImageElement({ x: 120, y: 100, w: 260, h: 180, bg: bg, label: label || 'Photo' });
    state.currentProject.elements.push(el);
    state.selectedElementId = el.id;
    markDirtyAndSave();
    renderEditor();
    showToast('Photo added. Drag to move it.');
  }

  function handleUpload(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function (ev) {
      var src = ev.target.result;
      var img = new Image();
      img.onload = function () {
        getCachedImage(src); // warm cache
        if (!state.currentProject) return;
        var maxW = Math.round(state.currentProject.width * 0.6);
        var scale = Math.min(1, maxW / img.naturalWidth);
        var el = makeImageElement({ x: 80, y: 80, w: Math.round(img.naturalWidth * scale), h: Math.round(img.naturalHeight * scale), src: src, label: 'Upload' });
        state.currentProject.elements.push(el);
        state.selectedElementId = el.id;
        markDirtyAndSave();
        renderEditor();
        showToast('Image uploaded to canvas.');
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }
  // ---------- AI page ----------
  function appendAiMessage(role, contentHtml, isHtml) {
    var wrap = $('#ai-chat-messages');
    if (!wrap) return;
    var div = document.createElement('div');
    div.className = 'ai-msg ' + role;
    if (role === 'user') {
      div.innerHTML = '<p>' + escapeHtml(contentHtml) + '</p>';
    } else {
      div.innerHTML = '<div class="ai-msg-label"><svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z" fill="#A78BFA"/></svg> Creative Hub AI</div>' +
        (isHtml ? contentHtml : '<p>' + escapeHtml(contentHtml) + '</p>');
    }
    wrap.appendChild(div);
    wrap.scrollTop = wrap.scrollHeight;
  }

  function aiDesignFromPrompt(prompt) {
    var p = prompt.toLowerCase();
    var preset = 'social-sale';
    var name = 'AI Design';
    var size = '1080x1080';
    if (p.indexOf('presentation') !== -1 || p.indexOf('pitch') !== -1 || p.indexOf('slide') !== -1) { preset = 'presentation'; name = 'AI Presentation'; size = '1280x720'; }
    else if (p.indexOf('story') !== -1) { preset = 'story'; name = 'AI Story'; size = '1080x1920'; }
    else if (p.indexOf('poster') !== -1 || p.indexOf('event') !== -1 || p.indexOf('music') !== -1) { preset = 'poster'; name = 'AI Poster'; size = '1748x2480'; }
    else if (p.indexOf('youtube') !== -1 || p.indexOf('thumbnail') !== -1) { preset = 'youtube'; name = 'AI Thumbnail'; size = '1280x720'; }
    else if (p.indexOf('resume') !== -1 || p.indexOf('cv') !== -1) { preset = 'resume'; name = 'AI Resume'; size = '794x1123'; }
    else if (p.indexOf('video') !== -1) { preset = 'video'; name = 'AI Video Cover'; size = '1920x1080'; }
    else if (p.indexOf('logo') !== -1) { preset = 'blank'; name = 'AI Logo'; size = '1080x1080'; }
    else if (p.indexOf('doc') !== -1) { preset = 'resume'; name = 'AI Document'; size = '794x1123'; }
    else if (p.indexOf('instagram') !== -1 || p.indexOf('post') !== -1 || p.indexOf('sale') !== -1) { preset = 'social-sale'; name = 'AI Social Post'; size = '1080x1080'; }

    var project = createProjectFromPreset(name, size, preset);
    // customize text a bit based on prompt
    var titleEl = (project.elements || []).find(function (el) { return el.type === 'text' && (el.fontSize || 0) >= 28; });
    if (titleEl) {
      var nice = makeHeadlineFromPrompt(prompt);
      if (nice) titleEl.text = nice;
    }
    upsertProject(project);
    return project;
  }

  function makeHeadlineFromPrompt(prompt) {
    var p = prompt.trim();
    // pull a simple headline
    var lower = p.toLowerCase();
    if (lower.indexOf('summer sale') !== -1) return 'Summer\nSale';
    if (lower.indexOf('music night') !== -1) return 'Music\nNight';
    if (lower.indexOf('travel vlog') !== -1) return 'Travel\nVlog';
    if (lower.indexOf('marketing') !== -1) return 'Marketing\nStrategy';
    if (lower.indexOf('coffee') !== -1) return 'Morning\nBrew';
    if (lower.indexOf('resume') !== -1) return 'Your Name';
    // fallback: use first few words
    var words = p.replace(/^(create|make|design|write|a|an|for|about)\s+/i, '').split(/\s+/).slice(0, 4);
    if (words.length === 0) return null;
    var line = words.map(function(w){ return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
    if (line.length > 26) return line.slice(0, 26);
    return line;
  }

  function generateDesignFromPrompt(prompt) {
    var project = aiDesignFromPrompt(prompt);
    // show result in AI page chat if visible
    var artStyle = 'background:' + (project.bg || 'linear-gradient(135deg,#F6A06A,#A06AF6)') + ';';
    var title = escapeHtml(getProjectTitle(project)).replace(/\n/g, '<br>');
    var html = '<p>Here\'s a design based on your idea. You can open it in the editor and customize it.</p>' +
      '<div class="ai-generated-card">' +
        '<div class="ai-generated-art" style="' + artStyle + '">' +
          '<div><span class="ai-gen-kicker">CREATIVE HUB AI</span><span class="ai-gen-title">' + title + '</span><span class="ai-gen-sub">' + escapeHtml(prompt).slice(0, 50) + '</span></div>' +
        '</div>' +
        '<div class="ai-generated-meta"><span>' + project.width + ' � ' + project.height + '</span>' +
        '<button class="ai-open-editor-btn" data-open-ai-project="' + escapeHtml(project.id) + '" type="button">Open in editor &rarr;</button></div>' +
      '</div>';
    appendAiMessage('bot', html, true);
    // bind open button
    $$('.ai-open-editor-btn[data-open-ai-project]').forEach(function (btn) {
      btn.onclick = function () { var p = getProject(btn.getAttribute('data-open-ai-project')); if (p) openEditor(p); };
    });
    // If called from editor drawer, open directly too
    if (state.view === 'editor') {
      openEditor(project);
      showToast('AI design created!');
    }
    return project;
  }

  // AI page send
  function handleAiSend() {
    var input = $('#ai-input');
    if (!input) return;
    var v = input.value.trim();
    if (!v) return;
    appendAiMessage('user', v, false);
    input.value = '';
    // small fake "thinking" delay
    setTimeout(function () { generateDesignFromPrompt(v); }, 450);
  }
  $('#ai-send-btn').addEventListener('click', handleAiSend);
  $('#ai-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); handleAiSend(); } });

  // AI suggestions
  $$('.ai-suggestion[data-prompt]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var prompt = btn.getAttribute('data-prompt') || '';
      $('#ai-input').value = prompt;
      handleAiSend();
    });
  });

  // AI banner button
  $('#open-ai-banner').addEventListener('click', function () { showView('ai'); });

  // Editor AI headline button
  $('#ai-generate-headline').addEventListener('click', function () {
    if (!state.currentProject) return;
    var el = getSelectedElement();
    var ideas = [
      'Make it happen.',
      'Your next big idea starts here.',
      'Create something amazing.',
      'Designed to stand out.',
      'Big ideas. Bold design.',
      'Bring your vision to life.'
    ];
    var pick = ideas[Math.floor(Math.random() * ideas.length)];
    if (el && el.type === 'text') {
      updateSelected(function (e) { e.text = pick; });
      showToast('Headline generated.');
    } else {
      addText(pick, 44, '800');
    }
  });

  // ---------- Pricing buttons ----------
  $('#free-plan-btn').addEventListener('click', function () {
    showToast('You are already on the Free plan. All features are available!');
  });
  $('#notify-pro-btn').addEventListener('click', function () {
    this.textContent = "You're on the list!";
    this.disabled = true;
    this.style.opacity = '0.75';
    this.style.cursor = 'default';
    var note = $('#notify-pro-note');
    if (note) note.textContent = "Thanks! We'll let you know when Pro and the mobile app launch.";
    showToast('Thanks! We will notify you when Pro launches.');
  });

  // ---------- Keyboard shortcuts in editor ----------
  document.addEventListener('keydown', function (e) {
    if (state.view !== 'editor') return;
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedElementId) {
      e.preventDefault();
      $('#ctx-delete').click();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      $('#ctx-duplicate').click();
    }
  });
  // ---------- Init ----------
  function init() {
    renderRecent();
    applyTemplateFilter();
    // open editor if hash asks? no
    showView('home');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
