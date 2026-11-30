// Token Radar dashboard — static, no network. Reads window.RADAR from data.js
// beside this folder and renders the pre-token board, the live-token table,
// a per-protocol detail view and the model's what-if calculator.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) {
    if (app) app.innerHTML = '<p class="loading">Radar data (data.js) is not loaded yet. The board appears once data.js sits next to the dashboard folder.</p>';
    return;
  }

  var M = DATA.model || {};
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
  var whatif = { slug: null, base: M.base_multiple, weight: M.growth_weight };

  /* ---------- formatting ---------- */
  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return 'x' + n.toFixed(3);
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtNum(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(digits === undefined ? 2 : digits);
  }
  function chainsText(r, max) {
    var c = r.chains || [];
    if (!c.length) return 'an unnamed chain';
    return max ? c.slice(0, max).join(', ') : c.join(', ');
  }
  function catOf(r) { return r.category || 'Other'; }

  /* ---------- tiny DOM helper (textContent only, no HTML injection) ---------- */
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  /* ---------- hash: #p=<slug> opens detail, #q=&category=&chain= filter ---------- */
  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    state.q = params.get('q') || '';
    state.category = params.get('category') || 'all';
    state.chain = params.get('chain') || 'all';
    state.selected = params.get('p') || null;
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }

  /* ---------- filtering + sorting ---------- */
  function matchRow(r) {
    if (state.category !== 'all' && catOf(r) !== state.category) return false;
    if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
    var q = state.q.trim().toLowerCase();
    if (!q) return true;
    var hay = [r.name, r.slug, catOf(r), (r.chains || []).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }
  function sortKey(r) {
    if (state.sort === 'name') return r.name.toLowerCase();
    if (state.sort === 'tvl') return r.tvl_usd;
    if (state.sort === 'mcap') return (r.mcap_usd === null || r.mcap_usd === undefined) ? -Infinity : r.mcap_usd;
    if (state.sort === 'growth') return (r.change_7d === null || r.change_7d === undefined) ? -Infinity : r.change_7d;
    if (state.sort === 'age') return (r.age_days === null || r.age_days === undefined) ? Infinity : r.age_days;
    return r.implied_value_usd;
  }
  function sortList(list) {
    return list.slice().sort(function (a, b) {
      var av = sortKey(a), bv = sortKey(b);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function distinct(values) {
    var out = [];
    values.forEach(function (v) { if (v && out.indexOf(v) < 0) out.push(v); });
    return out.sort();
  }

  /* ---------- model arithmetic (same inputs the board carries) ---------- */
  function clampGrowth(change7d) {
    var g = (change7d === null || change7d === undefined) ? 0 : change7d;
    return Math.min(M.growth_cap, Math.max(M.growth_floor, g));
  }
  function growthMult(change7d, weight) {
    return 1 + (clampGrowth(change7d) / 100) * weight;
  }
  function impliedFrom(row, base, weight) {
    return Math.max(1, Math.round(
      row.tvl_usd * base * growthMult(row.change_7d, weight) *
      (row.maturity_multiplier || 1) * (row.category_multiplier || 1) * (row.chain_multiplier || 1)
    ));
  }

  /* ---------- header + lede ---------- */
  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark', 'aria-hidden': 'true' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of || 'n/a' })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version || 'n/a' })),
        el('span', null, 'Watchlist floor ', el('b', { text: fmtUsd(DATA.floor_usd) }))
      )
    );
  }
  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: (DATA.watchlist_size || DATA.rows.length) + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'Every protocol here has no token on record. Implied value is one model applied to the snapshot figures — TVL, seven-day growth, age with no token, category and chain count — not a promise of a launch or a price. The early radar adds ' + (DATA.early_size || 0) + ' smaller pre-token protocols below the watchlist floor, and ' + (DATA.live_size || 0) + ' protocols that already trade are set aside on the Live tab.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist' }), el('b', { text: String(DATA.watchlist_size || DATA.rows.length) })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size || DATA.rows.length) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size || 0) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size || (DATA.live || []).length) }))
      )
    );
  }

  /* ---------- controls ---------- */
  function controls() {
    var categories = distinct(DATA.rows.map(catOf));
    var chains = distinct(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []));
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, slug, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var shown = state.tab === 'pre-token'
      ? DATA.rows.filter(matchRow).length + ' of ' + DATA.rows.length + ' rows shown'
      : (DATA.live || []).filter(matchRow).length + ' of ' + (DATA.live || []).length + ' live-token protocols';
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('span', { class: 'lbl', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: shown })
    );
  }

  /* ---------- tables ---------- */
  function sortHeader(key, label) {
    var active = state.sort === key;
    return el('th', { scope: 'col', class: (key === 'name') ? '' : 'num' },
      el('button', { type: 'button', onclick: function () {
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
        render();
      } }, label, active ? el('span', { class: 'arrow', 'aria-hidden': 'true', text: state.dir < 0 ? ' \u25bc' : ' \u25b2' }) : null)
    );
  }
  function growthCell(r) {
    var cls = (r.change_7d === null || r.change_7d === undefined) ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
    return el('td', { class: 'num ' + cls, text: fmtPct(r.change_7d) });
  }
  function nameCell(r) {
    return el('td', null, el('div', { class: 'name' },
      el('b', { text: r.name }),
      el('span', { class: 'sub', text: catOf(r) + ' on ' + chainsText(r, 2) })
    ));
  }

  function boardTable() {
    var list = sortList(DATA.rows.filter(matchRow));
    if (!list.length) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })
      ));
    }
    var max = Math.max.apply(null, DATA.rows.map(function (r) { return r.implied_value_usd || 1; }));
    var tbody = el('tbody');
    list.forEach(function (r) {
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        nameCell(r),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        growthCell(r),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols, strongest implied value first. Select a row for its model inputs and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var list = sortList((DATA.live || []).filter(matchRow));
    if (!list.length) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No live-token protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })
      ));
    }
    var tbody = el('tbody');
    list.forEach(function (r) {
      tbody.appendChild(el('tr', { tabindex: '0' },
        el('td', null, el('span', { class: 'status live', text: 'live' })),
        nameCell(r),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        growthCell(r),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Live-token protocols: their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Status' }),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('mcap', 'Market cap'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  /* ---------- model panel + what-if calculator ---------- */
  function modelPanel() {
    var catMults = M.category_multipliers || {};
    var catNames = Object.keys(catMults).sort();
    var chips = catNames.map(function (c) {
      return el('span', { class: 'chip' }, c + ' ', el('b', { text: fmtMult(catMults[c]) }));
    });
    var formula = el('div', { class: 'formula' },
      'implied = TVL \u00d7 ' + fmtNum(M.base_multiple) + ' \u00d7 growth \u00d7 maturity \u00d7 category \u00d7 chain',
      el('br'),
      el('span', { class: 'dim', text: 'growth = 1 + clamp(7d %, ' + fmtNum(M.growth_floor) + ', ' + fmtNum(M.growth_cap) + ') / 100 \u00d7 ' + fmtNum(M.growth_weight) }),
      el('br'),
      el('span', { class: 'dim', text: 'maturity = ' + fmtNum(M.maturity_floor) + ' + min(age_days, ' + M.maturity_days + ') / ' + M.maturity_days + ' \u00d7 ' + fmtNum(M.maturity_range) + '  (unknown age = ' + M.unknown_age_days + ' days)' })
    );
    var constants = el('div', { class: 'constants' }, [
      ['Base multiple', fmtNum(M.base_multiple)],
      ['Growth weight', fmtNum(M.growth_weight)],
      ['Growth clamp', fmtNum(M.growth_floor) + '% to ' + fmtNum(M.growth_cap) + '%'],
      ['Maturity floor / range', fmtNum(M.maturity_floor) + ' / ' + fmtNum(M.maturity_range)],
      ['Maturity horizon', String(M.maturity_days) + ' days'],
      ['Chain step / cap', fmtNum(M.chain_step) + ' / ' + fmtNum(M.chain_cap)]
    ].map(function (pair) {
      return el('div', { class: 'const' }, el('span', { text: pair[0] }), el('b', { text: pair[1] }));
    }));
    var panel = el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'One function scores every row from the snapshot figures. No protocol name is special-cased and no row is hand-picked. Category multipliers depend only on the protocol\u2019s category; the chain multiplier depends only on how many chains it runs on.' }),
      formula,
      constants,
      el('div', null, el('p', { class: 'sub', text: 'Category multipliers:' }), el('div', { class: 'chips' }, chips.length ? chips : el('span', { class: 'sub', text: 'none recorded' }))),
      whatIf()
    );
    return panel;
  }

  function whatIf() {
    var row = DATA.rows.filter(function (r) { return r.slug === whatif.slug; })[0] || DATA.rows[0];
    if (!row) return el('div');
    whatif.slug = row.slug;
    var baseInput = el('input', { type: 'number', id: 'wi-base', min: '0', step: '0.01', value: String(whatif.base === undefined ? M.base_multiple : whatif.base), 'aria-label': 'Base multiple' });
    var weightInput = el('input', { type: 'number', id: 'wi-weight', min: '0', step: '0.01', value: String(whatif.weight === undefined ? M.growth_weight : whatif.weight), 'aria-label': 'Growth weight' });
    var rowSel = el('select', { id: 'wi-row', 'aria-label': 'Protocol to simulate' },
      DATA.rows.map(function (r) { return el('option', { value: r.slug, text: '#' + r.rank + ' ' + r.name, selected: r.slug === row.slug ? 'selected' : null }); })
    );
    var out = el('div', { class: 'whatif-out' });
    function recompute() {
      var base = parseFloat(baseInput.value);
      var weight = parseFloat(weightInput.value);
      if (!isFinite(base)) base = M.base_multiple;
      if (!isFinite(weight)) weight = M.growth_weight;
      whatif.base = base; whatif.weight = weight;
      var sim = impliedFrom(row, base, weight);
      var delta = row.implied_value_usd ? ((sim - row.implied_value_usd) / row.implied_value_usd) * 100 : 0;
      var deltaCls = delta >= 0 ? 'delta-pos' : 'delta-neg';
      out.textContent = '';
      out.appendChild(el('div', { class: 'const' }, el('span', { text: 'Board implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) })));
      out.appendChild(el('div', { class: 'const' }, el('span', { text: 'Simulated growth multiplier' }), el('b', { text: fmtMult(growthMult(row.change_7d, weight)) })));
      out.appendChild(el('div', { class: 'const' }, el('span', { text: 'Simulated implied value' }), el('b', { text: fmtUsd(sim) })));
      out.appendChild(el('div', { class: 'const' }, el('span', { text: 'Change vs board' }), el('b', { class: deltaCls, text: (delta >= 0 ? '+' : '') + delta.toFixed(2) + '%' })));
    }
    baseInput.addEventListener('input', recompute);
    weightInput.addEventListener('input', recompute);
    rowSel.addEventListener('change', function () {
      whatif.slug = rowSel.value;
      var next = DATA.rows.filter(function (r) { return r.slug === whatif.slug; })[0];
      if (next) { row = next; recompute(); }
    });
    recompute();
    return el('div', { class: 'whatif' },
      el('h3', null, 'What-if calculator ', el('span', { class: 'sim-tag', text: 'Simulation' })),
      el('p', { class: 'sub', text: 'Change the two inputs for one protocol and see its implied value move. Only this row is recomputed — the board above does not change and is not re-ranked. This is a simulation, not the submitted board.' }),
      el('div', { class: 'whatif-grid' },
        el('div', { class: 'field' }, el('label', { for: 'wi-row', text: 'Protocol' }), rowSel),
        el('div', { class: 'field' }, el('label', { for: 'wi-base', text: 'Base multiple' }), baseInput),
        el('div', { class: 'field' }, el('label', { for: 'wi-weight', text: 'Growth weight' }), weightInput)
      ),
      out,
      el('p', { class: 'sim-note', text: 'Maturity, category and chain multipliers stay exactly as the board computed them for this row; only base multiple and growth weight move.' })
    );
  }

  /* ---------- detail dialog ---------- */
  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () {
    if (state.selected) { state.selected = null; writeHash(); render(); }
  });

  function splitStep(s) {
    var ci = s.indexOf(' Cost: ');
    var ti = s.indexOf(' Time: ');
    if (ci < 0 && ti < 0) return { action: s, meta: '' };
    var action = ci >= 0 ? s.slice(0, ci) : s.slice(0, ti);
    var meta = '';
    if (ci >= 0 && ti > ci) meta = 'Cost: ' + s.slice(ci + 7, ti) + '  ·  Time: ' + s.slice(ti + 7);
    else if (ci >= 0) meta = 'Cost: ' + s.slice(ci + 7);
    else meta = 'Time: ' + s.slice(ti + 7);
    return { action: action, meta: meta };
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    whatif.slug = slug;
    writeHash();
    dialog.textContent = '';
    var recomputed = Math.max(1, Math.round(
      row.tvl_usd * M.base_multiple * (row.growth_multiplier || 1) *
      (row.maturity_multiplier || 1) * (row.category_multiplier || 1) * (row.chain_multiplier || 1)
    ));
    var matchesBoard = row.implied_value_usd && Math.abs(recomputed - row.implied_value_usd) / row.implied_value_usd < 0.001;
    var steps = (row.farm_steps || []).map(splitStep);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + (DATA.board_size || DATA.rows.length) }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: catOf(row) + ' on ' + chainsText(row, 0) })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Snapshot' }),
      el('div', { class: 'kv' },
        el('div', { class: 'const' }, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
        el('div', { class: 'const' }, el('span', { text: '7-day change' }), el('b', { text: fmtPct(row.change_7d) })),
        el('div', { class: 'const' }, el('span', { text: 'Listed' }), el('b', { text: row.listed_at || 'unknown' })),
        el('div', { class: 'const' }, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
        el('div', { class: 'const' }, el('span', { text: 'Token status' }), el('b', { text: 'Pre-token — no token on record' }))
      )
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Base multiple' }), el('b', { text: fmtNum(M.base_multiple) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { text: fmtMult(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { text: fmtMult(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Category multiplier (' + catOf(row) + ')' }), el('b', { text: fmtMult(row.category_multiplier) })),
        el('div', null, el('span', { text: 'Chain multiplier (' + (row.chains || []).length + ' chain' + ((row.chains || []).length === 1 ? '' : 's') + ')' }), el('b', { text: fmtMult(row.chain_multiplier) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'eq-line', text: 'implied = TVL \u00d7 ' + fmtNum(M.base_multiple) + ' \u00d7 ' + fmtMult(row.growth_multiplier) + ' \u00d7 ' + fmtMult(row.maturity_multiplier) + ' \u00d7 ' + fmtMult(row.category_multiplier) + ' \u00d7 ' + fmtMult(row.chain_multiplier) + ' = ' + fmtUsd(recomputed) + (matchesBoard ? ' — matches the board (within rounding).' : ' (board carries ' + fmtUsd(row.implied_value_usd) + ').') })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      steps.length
        ? el('ol', { class: 'steps' }, steps.map(function (s) {
            return el('li', null, el('b', { text: s.action }), s.meta ? el('span', { class: 'meta', text: s.meta }) : null);
          }))
        : el('p', { class: 'sub', text: 'No farm plan recorded for this protocol.' })
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  /* ---------- render ---------- */
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) document.body.appendChild(dialog);
    if (state.selected && !dialog.open) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('hashchange', function () {
    readHash();
    render();
    if (state.selected) openDetail(state.selected);
  });
})();
