/* Easy Center v2 - mission map (#/easy), guided lab runner (#/easy/<labId>)
 * and the free-play sandbox (#/easy/sandbox). Depends only on the ctx contract
 * { api, target, t, lang, h, navigate, toast, params } and the edu modules. */
import { h, L, rich, store, cat, paw, ensureCss, sleep } from './dom.js';
import { createTopology, SITE_CHIPS } from './topology.js';
import { makeKit, SITES, HOST_IP, LAB_DNS, baselineOk } from './kit.js';
import { alertList } from './viz.js';
import { LABS, LAB_TRACKS } from './content/labs.js';
import { UI } from './content/ui.js';
import { LESSONS } from './content/lessons.js';
import { labProgress as progress, isComplete, stats, bumpSandbox, pendingSnapshots } from './progress.js';

export async function renderEasyCenter(el, ctx) {
  ensureCss();
  const lang = ctx.lang === 'en' ? 'en' : 'ko';
  const t = (o) => L(o, lang);
  const id = (ctx.params || [])[0];
  const root = h('div.edu.edu-easy', { lang });
  el.replaceChildren(root);
  if (id === 'sandbox') return sandbox(root, ctx, t, lang);
  if (id) {
    const lab = LABS.find((x) => x.id === id);
    if (lab) return runner(root, ctx, lab, t, lang);
    root.appendChild(h('p.edu-empty', { role: 'status' }, t(UI.notFound) + ': ' + id));
  }
  missionMap(root, ctx, t, lang);
}

/* ------------------------------------------------------------ mission map */
function rj45(state) {
  // front view of an RJ45 socket with a link LED: the lab "port"
  return h('span.edu-port-jack', { 'aria-hidden': 'true', class: state },
    h('span.edu-port-led'), h('span.edu-port-hole'));
}

function rankCard(st, t) {
  const pct = st.next ? Math.round(((st.xp - st.level.xp) / (st.next.xp - st.level.xp)) * 100) : 100;
  return h('div.edu-rank', { 'aria-label': `${t(UI.level)}: ${t(st.level.name)}, ${st.xp} XP` },
    h('div.edu-rank-top', h('span', t(UI.level) + ' ' + (st.levelIndex + 1)), h('strong', `${st.xp} XP`)),
    h('div.edu-rank-name', t(st.level.name)),
    h('div.edu-rank-bar', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct }, h('span', { style: { width: pct + '%' } })),
    h('div.edu-rank-next', st.next ? t({ ko: `다음 등급 "${st.next.name.ko}"까지 ${st.next.xp - st.xp} XP`, en: `${st.next.xp - st.xp} XP to "${st.next.name.en}"` }) : t({ ko: '최고 등급!', en: 'Top rank!' })));
}

function badgeIcon(kind) {
  const paths = {
    pkt: 'M4 12h10M10 7l5 5-5 5M18 6v12',
    track: 'M4 18h16M6 18V9M12 18V5M18 18v-7',
    eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
    broom: 'M14 4l6 6M5 19l6-6M9 11l4 4-4 5-5-5z',
    mag: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5',
    map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  };
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '20'); svg.setAttribute('height', '20'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(svgNS, 'path');
  p.setAttribute('d', paths[kind] || paths.pkt); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.8'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(p);
  return svg;
}

function missionMap(root, ctx, t, lang) {
  const st = stats();
  const next = LABS.find((x) => !isComplete(x)) || LABS[0];
  const detail = h('aside.edu-portinfo', { 'aria-live': 'polite' });
  const showDetail = (lab) => {
    const i = LABS.indexOf(lab);
    const pr = progress.of(lab.id);
    const done = isComplete(lab);
    const tr = LAB_TRACKS.find((x) => x.id === lab.track);
    detail.replaceChildren(
      h('div.edu-portinfo-head', h('span.edu-portinfo-no', `${t(UI.port)} ${String(i + 1).padStart(2, '0')}`), h('span', tr ? t(tr.title) : ''), lab.challenge ? h('span.edu-tag.is-challenge', t(UI.challenge)) : null),
      h('h2', t(lab.title)),
      h('p', t(lab.goal)),
      h('div.edu-portinfo-meta',
        h('span.edu-diff', [1, 2, 3].map((n) => paw(n <= lab.difficulty)), h('span', t(UI.difficulty[lab.difficulty - 1]))),
        h('span', `${lab.minutes} ${t(UI.minutes)}`),
        h('span', `${pr.done.length}/${lab.steps.length} ${t(UI.stepOf)}`)),
      h('ul.edu-skills', L(lab.skills, lang).map((sk) => h('li', sk))),
      h('button.edu-btn.is-primary', { type: 'button', onclick: () => ctx.navigate('#/easy/' + lab.id) }, done ? t(UI.again) : pr.done.length ? t(UI.continue) : t(UI.start)));
  };
  showDetail(next);

  const pending = pendingSnapshots();
  const pendingBox = pending.length ? h('div.edu-callout.is-warn',
    h('p', t({ ko: '변경을 되돌리지 않고 나간 실습이 있습니다. 실습 방화벽에 실습용 정책이 남아 있을 수 있어요.', en: 'Some labs were left without restoring. Lab-only policies may still be in the lab firewall.' }) + ' (' + pending.join(', ') + ')'),
    h('button.edu-btn.is-small', { type: 'button', onclick: async (e) => {
      e.currentTarget.disabled = true;
      for (const id of pending) { try { await makeKit(ctx, { labId: id }).restore(); } catch (err) { ctx.toast && ctx.toast(String(err.message || err), 'error'); } }
      pendingBox.remove();
    } }, t(UI.restoreAll))) : null;

  const rack = h('div.edu-rack', { role: 'list', 'aria-label': t(UI.missionMap) },
    LAB_TRACKS.map((tr) => {
      const labs = LABS.filter((l) => l.track === tr.id);
      const n = labs.filter(isComplete).length;
      return h('section.edu-panel', { role: 'listitem', class: n === labs.length ? 'is-done' : '' },
        h('header.edu-panel-plate',
          h('span.edu-panel-screw'),
          h('div', h('h3', t(tr.title)), h('p', t(tr.lead))),
          h('span.edu-panel-count', `${n}/${labs.length}`)),
        h('ol.edu-ports', labs.map((lab) => {
          const i = LABS.indexOf(lab);
          const pr = progress.of(lab.id);
          const state = isComplete(lab) ? 'is-done' : pr.done.length ? 'is-part' : lab === next ? 'is-next' : '';
          const label = `${String(i + 1).padStart(2, '0')}. ${t(lab.title)} — ${state === 'is-done' ? t(UI.done) : state === 'is-part' ? `${pr.done.length}/${lab.steps.length}` : t(UI.notStarted)}`;
          return h('li', h('a.edu-port', { href: '#/easy/' + lab.id, class: [state, lab.challenge ? 'is-challenge' : ''], 'aria-label': label, dataset: { lab: lab.id },
            onmouseenter: () => showDetail(lab), onfocus: () => showDetail(lab) },
          rj45(state), h('span.edu-port-no', String(i + 1).padStart(2, '0')), h('span.edu-port-title', t(lab.title))));
        })));
    }));

  root.append(...[
    h('header.edu-hero.is-map',
      h('div.edu-hero-cat', cat(st.complete.size === LABS.length ? 'happy' : 'idle', 86)),
      h('div.edu-hero-text', h('h1', t(UI.easyTitle)), h('p.edu-lead', t(UI.easyLead))),
      rankCard(st, t)),
    h('p.edu-realnote', h('span.edu-realnote-dot'), t(UI.realNote)),
    pendingBox,
    h('div.edu-mapgrid', h('div.edu-mapcol', h('h2.edu-sec-h', t(UI.missionMap)), rack), detail),
    h('section.edu-lower',
      h('a.edu-sandbox-card', { href: '#/easy/sandbox' },
        h('span.edu-sandbox-ps', '>_'),
        h('span', h('strong', t(UI.sandboxTitle)), h('span', t(UI.sandboxLead)))),
      h('div.edu-badges',
        h('h2.edu-sec-h', t(UI.badges), h('span.edu-muted', ` ${st.badges.filter((b) => b.earned).length}/${st.badges.length}`)),
        h('ul', st.badges.map((b) => h('li.edu-badge', { class: b.earned ? 'is-earned' : '', title: t(b.desc) },
          h('span.edu-badge-ico', badgeIcon(b.icon)), h('span', h('strong', t(b.title)), h('small', t(b.desc)))))))),
  ].filter(Boolean));
}

/* ------------------------------------------------------------ runner */
function runner(root, ctx, lab, t, lang) {
  const topo = createTopology(lang);
  if (lab.path) topo.path(lab.path.nodes || [], lab.path.sites || []);
  const kit = makeKit(ctx, { labId: lab.id, topo });
  const pr = progress.of(lab.id);
  const done = new Set(pr.done);
  const pred = { ...(pr.pred || {}) };
  const evs = {};
  const idx = LABS.indexOf(lab);
  const track = LAB_TRACKS.find((x) => x.id === lab.track);
  const statusLamp = h('span.edu-lamp');
  const statusText = h('span');
  const resetBtn = h('button.edu-btn.is-ghost.is-small', { type: 'button', onclick: resetCfg, hidden: !kit.hasSnapshot() }, t(UI.resetCfg));
  const xpStart = stats().xp;

  async function refreshStatus() {
    try {
      const st = await kit.labStatus();
      topo.setUp(st.up);
      statusLamp.className = 'edu-lamp ' + (st.up ? 'is-on' : '');
      statusText.textContent = st.up ? t(UI.labUp) : t(UI.labDown);
    } catch { statusText.textContent = '?'; }
    resetBtn.hidden = !kit.hasSnapshot();
  }
  async function resetCfg() {
    resetBtn.disabled = true;
    try { await kit.restore(); ctx.toast && ctx.toast(t(UI.resetDone), 'ok'); } catch (e) { ctx.toast && ctx.toast(String(e.message || e), 'error'); }
    resetBtn.disabled = false; refreshStatus();
  }

  const save = () => { progress.set(lab.id, { done: [...done].sort((a, b) => a - b), pred }); };
  const stepEls = lab.steps.map((st, i) => stepView(st, i));
  const finale = h('section.edu-finale', { hidden: true, tabindex: '-1' });
  let finaleShown = false;

  function updateCurrent() {
    const cur = lab.steps.findIndex((_, i) => !done.has(i));
    stepEls.forEach((s, i) => { s.classList.toggle('is-current', i === cur); s.classList.toggle('is-done', done.has(i)); });
    objList.forEach((li, i) => li.classList.toggle('is-done', objDone(i)));
    if (cur === -1) showFinale(); else finale.hidden = true;
  }
  // objectives tick off proportionally to finished steps
  const objectives = lab.objectives ? L(lab.objectives, lang) : [t(lab.goal)];
  const objDone = (i) => done.size >= Math.ceil(((i + 1) / objectives.length) * lab.steps.length) || done.size === lab.steps.length;
  const objList = objectives.map((o) => h('li', o));

  async function showFinale() {
    const next = LABS[idx + 1];
    const lessons = (lab.lessons || []).map((id) => LESSONS.find((x) => x.id === id)).filter(Boolean);
    const note = h('p.edu-finale-note');
    const gained = stats().xp - xpStart;
    finale.replaceChildren(
      h('div.edu-finale-cat', cat('happy', 110), h('div.edu-confetti', Array.from({ length: 14 }, (_, i) => h('i', { style: { '--k': i } })))),
      h('div',
        h('h2', t(UI.labDone)), h('p', t(UI.labDoneSub)),
        gained > 0 ? h('p.edu-finale-xp', `+${gained} XP`) : null,
        note,
        lessons.length ? h('div.edu-finale-links', h('span', t(UI.relatedLessons)), lessons.map((ls) => h('a.edu-pill', { href: '#/learn/' + ls.id }, t(ls.title)))) : null,
        h('div.edu-finale-btns',
          next ? h('button.edu-btn.is-primary', { type: 'button', onclick: () => ctx.navigate('#/easy/' + next.id) }, t(UI.nextLab) + ': ' + t(next.title)) : null,
          h('a.edu-btn.is-ghost.is-onvisor', { href: '#/easy' }, t(UI.back)))));
    finale.hidden = false;
    if (!finaleShown) { finaleShown = true; finale.focus({ preventScroll: true }); }
    if (kit.hasSnapshot()) {
      note.textContent = t({ ko: '시작 전 설정으로 자동 복구 중...', en: 'Restoring your starting config automatically...' });
      try { const r = await kit.restore(); note.textContent = t({ ko: `자동 복구 완료 (리비전 ${r.revision}).`, en: `Auto-restored (revision ${r.revision}).` }); } catch (e) { note.textContent = String(e.message || e); }
      refreshStatus();
    }
  }

  function stepView(st, i) {
    const out = h('div.edu-out');
    const verdict = h('div.edu-verdict', { hidden: true, 'aria-live': 'polite' });
    const runBtn = st.action ? h('button.edu-btn.is-primary', { type: 'button', onclick: () => doRun() }, t(st.action.label)) : null;
    const verBtn = h('button.edu-btn.is-ghost', { type: 'button', onclick: () => doVerify() }, t(UI.verify));
    let guess = null;
    let guessBox = null;
    if (st.guess) {
      const opts = st.guess.options.map((o, gi) => h('button.edu-chip-btn', { type: 'button', role: 'radio', 'aria-checked': 'false', onclick: () => pick(gi),
        onkeydown: (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); pick((gi + 1) % opts.length); opts[(gi + 1) % opts.length].focus(); } if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); const n = (gi - 1 + opts.length) % opts.length; pick(n); opts[n].focus(); } } }, t(o)));
      const pick = (gi) => {
        guess = gi;
        opts.forEach((b, j) => { b.classList.toggle('is-on', j === gi); b.setAttribute('aria-checked', j === gi ? 'true' : 'false'); b.tabIndex = j === gi ? 0 : -1; });
        if (runBtn) { runBtn.disabled = false; runBtn.title = ''; }
      };
      opts.forEach((b, j) => { b.tabIndex = j === 0 ? 0 : -1; });
      guessBox = h('div.edu-guess', { role: 'radiogroup', 'aria-label': t(st.guess.q) }, h('span.edu-guess-q', h('b', t(UI.predictFirst)), ' ', t(st.guess.q)), opts);
      if (runBtn && !done.has(i)) { runBtn.disabled = true; runBtn.title = t(UI.predictHint); }
    }
    const inter = st.interactive ? st.interactive(kit, t) : null;

    async function doRun() {
      runBtn.disabled = true; runBtn.textContent = t(UI.running);
      verdict.hidden = true; out.replaceChildren(h('div.edu-skeleton', { 'aria-label': t(UI.running) }));
      try {
        const { out: ev, cmds } = await kit.track(() => st.action.run(kit));
        evs[i] = ev;
        out.replaceChildren(...[terminal(cmds, t), ev && ev.view ? ev.view : null].filter(Boolean));
        refreshStatus();
        await doVerify();
      } catch (e) {
        const msg = String((e && e.message) || e);
        const hint = /waiting for confirmation/.test(msg) ? UI.errHintPending : /netns|No such file|lab|Cannot open network namespace/i.test(msg) ? UI.errHintLab : UI.errHintGeneric;
        out.replaceChildren(h('div.edu-error', h('strong', t(UI.errorTitle)), h('pre', msg), h('p', t(hint))));
        topo.clear();
      }
      runBtn.disabled = false; runBtn.textContent = t(st.action.label);
    }

    async function doVerify() {
      verBtn.disabled = true;
      let r;
      try { r = await st.verify(kit, evs[i]); } catch (e) { r = { ok: false, msg: { ko: '확인 실패: ' + e.message, en: 'Verify failed: ' + e.message } }; }
      verBtn.disabled = false; verBtn.textContent = t(UI.verifyAgain);
      const parts = [h('div.edu-verdict-main', h('span.edu-verdict-icon', r.ok ? '✓' : '!'), h('span', rich(t(r.msg))))];
      if (st.guess && guess != null && r.ok) {
        const right = guess === st.guess.answer;
        if (pred[i] == null) pred[i] = right;
        parts.push(h('p.edu-guess-res', { class: right ? 'is-ok' : '' }, right ? t(UI.guessRight) : t(UI.guessWrong)));
      }
      if (!r.ok && r.hint) parts.push(h('p.edu-hint', h('b', t(UI.hint) + ' '), t(r.hint)));
      if (r.ok && st.explain) parts.push(h('details.edu-explain', { open: true }, h('summary', t(UI.why)), h('p', rich(t(st.explain)))));
      verdict.replaceChildren(...parts);
      verdict.className = 'edu-verdict ' + (r.ok ? 'is-ok' : 'is-bad');
      verdict.hidden = false;
      const wasDone = done.has(i);
      if (r.ok) done.add(i); else done.delete(i);
      save(); updateCurrent();
      if (r.ok && !wasDone) celebrate(); else if (!r.ok) mood('sad');
    }

    return h('li.edu-step', { dataset: { step: i } },
      h('div.edu-step-rail', h('span.edu-step-no', String(i + 1))),
      h('div.edu-step-body',
        h('h3', t(st.title)),
        h('p.edu-step-text', rich(t(st.body))),
        inter,
        guessBox,
        h('div.edu-step-actions', runBtn, verBtn,
          st.admin ? h('a.edu-link', { href: st.admin.href }, t(st.admin.label)) : null),
        out, verdict));
  }

  const briefCat = h('div.edu-brief-cat', cat('idle', 72));
  let moodTimer;
  function mood(m) { briefCat.replaceChildren(cat(m, 72)); clearTimeout(moodTimer); moodTimer = setTimeout(() => briefCat.replaceChildren(cat('idle', 72)), 2400); }
  function celebrate() { mood('happy'); briefCat.classList.remove('is-bounce'); void briefCat.offsetWidth; briefCat.classList.add('is-bounce'); }

  root.append(
    h('nav.edu-crumbs', h('a', { href: '#/easy' }, '‹ ' + t(UI.back)), h('span', `${track ? t(track.title) + ' · ' : ''}${idx + 1} / ${LABS.length}`)),
    h('header.edu-brief', { class: 'tone-' + lab.tone },
      briefCat,
      h('div.edu-visor',
        h('div.edu-visor-prompt', '>_ ' + t(lab.challenge ? UI.challenge : UI.mission)),
        h('h1', t(lab.title)),
        h('p', t(lab.story)),
        h('div.edu-visor-obj', h('b', t(UI.objectives)), h('ol', objList)),
        h('div.edu-visor-meta',
          h('span.edu-diff', [1, 2, 3].map((n) => paw(n <= lab.difficulty)), h('span', t(UI.difficulty[lab.difficulty - 1]))),
          h('span', `${lab.minutes} ${t(UI.minutes)}`),
          h('span', `${lab.steps.length} ${t(UI.stepOf)}`)))),
    h('div.edu-runner',
      h('ol.edu-steps', stepEls),
      h('aside.edu-side',
        h('div.edu-side-card',
          h('div.edu-side-head', h('strong', t(UI.topoTitle)), h('span.edu-status', statusLamp, statusText)),
          topo.el,
          h('p.edu-topo-legend', h('span.is-path', t(UI.pathLegend))),
          h('div.edu-side-foot', resetBtn)))),
    finale,
  );
  updateCurrent();
  refreshStatus();
}

function terminal(cmds, t) {
  const max = 6;
  const lines = cmds.map((c) => h('div.edu-term-line', { class: c.rc ? 'is-err' : '' }, h('span.edu-term-ps', '#'), h('span', c.cmd)));
  const body = h('div.edu-term-body', lines.length ? lines.slice(0, max) : h('div.edu-term-line.is-muted', t(UI.noCli)));
  const wrap = h('div.edu-term', h('div.edu-term-head', h('span.edu-term-dots', h('i'), h('i'), h('i')), h('span', t(UI.cliTitle))), body);
  if (lines.length > max) {
    const more = h('button.edu-term-more', { type: 'button', onclick: () => { body.replaceChildren(...lines); more.remove(); } }, `+${lines.length - max} ${t(UI.more)}`);
    wrap.appendChild(more);
  }
  return wrap;
}

/* ------------------------------------------------------------ sandbox */
const TOOLS = [
  { id: 'ping', port: null }, { id: 'tcp', port: 80 }, { id: 'udp', port: 53 },
  { id: 'http', port: 80 }, { id: 'dns', port: 53 }, { id: 'tls', port: 443 }, { id: 'bulk', port: 80 },
];
const SRCS = [
  { id: 'fac-lan', label: { ko: 'LAN 클라이언트', en: 'LAN client' } },
  { id: 'fac-wan', label: { ko: '인터넷 호스트', en: 'Internet host' } },
  { id: 'fac-dmz', label: { ko: 'DMZ 서버', en: 'DMZ server' } },
];

function segmented(name, items, value, onChange, t) {
  const btns = items.map((it, i) => h('button.edu-seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(it.id === value), tabindex: it.id === value ? '0' : '-1', dataset: { v: it.id },
    onclick: () => set(it.id),
    onkeydown: (e) => {
      const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (d) { e.preventDefault(); const n = items[(i + d + items.length) % items.length]; set(n.id); btns[items.indexOf(n)].focus(); }
    } }, typeof it.label === 'object' ? t(it.label) : (it.label || it.id)));
  function set(v) { btns.forEach((b) => { const on = b.dataset.v === v; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; b.classList.toggle('is-on', on); }); onChange(v); }
  btns.forEach((b) => b.classList.toggle('is-on', b.dataset.v === value));
  return h('div.edu-seg', { role: 'radiogroup', 'aria-label': name }, btns);
}

function sandbox(root, ctx, t, lang) {
  const topo = createTopology(lang);
  const kit = makeKit(ctx, { labId: 'sandbox', topo });
  const s = { src: 'fac-lan', tool: 'http', target: '203.0.113.60', port: 80, host: 'www.example.com', name: 'www.example.com', ua: '', predict: null, sim: true };
  const targets = [
    ...SITES.map((x) => ({ ip: x.ip, label: `${x.name} (${x.ip})`, name: x.name })),
    { ip: '203.0.113.50', label: t({ ko: '인터넷 호스트 / DNS (203.0.113.50)', en: 'Internet host / DNS (203.0.113.50)' }), name: '' },
    { ip: '203.0.113.1', label: t({ ko: '방화벽 WAN 주소 (203.0.113.1)', en: 'Firewall WAN address (203.0.113.1)' }), name: '' },
    { ip: '172.16.10.10', label: t({ ko: 'DMZ 웹서버 (172.16.10.10)', en: 'DMZ web server (172.16.10.10)' }), name: '' },
    { ip: '192.168.10.10', label: t({ ko: 'LAN 클라이언트 (192.168.10.10)', en: 'LAN client (192.168.10.10)' }), name: '' },
  ];
  const names = [...SITES.map((x) => x.name), 'cdn.streamcat.example', 'c2.badcat.example', 'nope.example'];

  const targetSel = h('select.edu-input', { id: 'sb-target', onchange: () => { s.target = targetSel.value; const tg = targets.find((x) => x.ip === s.target); if (tg && tg.name) { s.host = tg.name; hostIn.value = tg.name; } } },
    targets.map((x) => h('option', { value: x.ip, selected: x.ip === s.target }, x.label)));
  const nameSel = h('input.edu-input', { id: 'sb-name', list: 'sb-names', value: s.name, spellcheck: 'false', oninput: () => { s.name = nameSel.value.trim(); } });
  const nameList = h('datalist', { id: 'sb-names' }, names.map((n) => h('option', { value: n })));
  const portIn = h('input.edu-input.is-short', { id: 'sb-port', type: 'number', min: 1, max: 65535, value: s.port, oninput: () => { s.port = +portIn.value; } });
  const hostIn = h('input.edu-input', { id: 'sb-host', value: s.host, spellcheck: 'false', oninput: () => { s.host = hostIn.value.trim(); } });
  const fTarget = h('label.edu-field', h('span', t({ ko: '목적지', en: 'Target' })), targetSel);
  const fName = h('label.edu-field', h('span', t({ ko: '질의할 이름', en: 'Name to resolve' })), nameSel, nameList);
  const fPort = h('label.edu-field', h('span', t({ ko: '포트', en: 'Port' })), portIn);
  const fHost = h('label.edu-field', h('span', ''), hostIn);
  const uaIn = h('input.edu-input', { id: 'sb-ua', value: '', placeholder: 'FAC-Lab/1.0', spellcheck: 'false', list: 'sb-uas', oninput: () => { s.ua = uaIn.value.trim(); } });
  const fUa = h('label.edu-field', h('span', 'User-Agent'), uaIn, h('datalist', { id: 'sb-uas' }, ['sqlmap/1.7', 'Nikto/2.5', 'Mozilla/5.0'].map((v) => h('option', { value: v }))));
  const simChk = h('input', { type: 'checkbox', checked: true, onchange: (e) => { s.sim = e.target.checked; } });

  const syncFields = () => {
    const tool = s.tool;
    fName.hidden = tool !== 'dns';
    fTarget.hidden = tool === 'dns';
    fPort.hidden = tool === 'ping' || tool === 'dns';
    fHost.hidden = !(tool === 'http' || tool === 'tls');
    fUa.hidden = tool !== 'http';
    fHost.querySelector('span').textContent = tool === 'tls' ? 'SNI' : 'Host';
    const def = TOOLS.find((x) => x.id === tool).port;
    if (def) { s.port = def; portIn.value = def; }
  };

  const result = h('div.edu-sb-result', { 'aria-live': 'polite' });
  const histBody = h('tbody');
  const history = [];
  const runBtn = h('button.edu-btn.is-primary', { type: 'button', onclick: () => go() }, t(UI.run));
  const predictSeg = segmented(t(UI.predictFirst), [{ id: 'pass', label: { ko: '통과할 것', en: 'Will pass' } }, { id: 'block', label: { ko: '막힐 것', en: 'Will be blocked' } }, { id: 'none', label: { ko: '건너뛰기', en: 'Skip' } }], 'none', (v) => { s.predict = v === 'none' ? null : v; }, t);

  const statusBox = h('div.edu-callout', { hidden: true });
  async function checkLab() {
    try {
      const st = await kit.labStatus();
      topo.setUp(st.up);
      const c = st.up ? await kit.counters() : {};
      if (st.up && c['fac:sys:fwd-default']) { statusBox.hidden = true; return; }
      const b1 = h('button.edu-btn.is-primary.is-small', { type: 'button', onclick: async () => { b1.disabled = true; try { if (!st.up) await kit.createLab(); await kit.apply('edu sandbox'); } catch (e) { ctx.toast && ctx.toast(String(e.message || e), 'error'); } checkLab(); } }, t({ ko: '실습망 만들고 현재 설정 적용', en: 'Build the lab and apply current config' }));
      statusBox.replaceChildren(h('p', t({ ko: '실습 네트워크가 꺼져 있거나 규칙이 적용되지 않았습니다.', en: 'The practice network is down or has no rules loaded.' })), b1);
      statusBox.hidden = false;
    } catch { /* ignore */ }
  }
  const baseBtn = h('button.edu-btn.is-ghost.is-small', { type: 'button', onclick: async () => {
    baseBtn.disabled = true;
    try { if (kit.hasSnapshot()) { await kit.restore(); } else { await kit.prepare(); } } catch (e) { ctx.toast && ctx.toast(String(e.message || e), 'error'); }
    baseBtn.disabled = false; baseBtn.textContent = kit.hasSnapshot() ? t(UI.resetCfg) : t(UI.loadBaseline); checkLab();
  } }, kit.hasSnapshot() ? t(UI.resetCfg) : t(UI.loadBaseline));

  /* engine toggles: real config changes on the lab, snapshot first, auto-restore when leaving */
  const ENG = [
    { id: 'ids', label: { ko: 'Suricata IDS + 능동 대응', en: 'Suricata IDS + active response' }, hint: { ko: 'WAN에서 http + User-Agent sqlmap/1.7 → 203.0.113.1', en: 'From WAN: http + User-Agent sqlmap/1.7 → 203.0.113.1' }, need: 'suricata',
      on: (c) => !!(c.ips && c.ips.enabled), set: (on) => kit.eng.setSection('ips', (x) => { x.enabled = on; x.mode = 'ids'; x.active_response = { ...x.active_response, enabled: true, severity_threshold: 1, block_timeout_sec: 300 }; }) },
    { id: 'dns', label: { ko: 'DNS 필터 (광고·악성)', en: 'DNS filter (ads, malware)' }, hint: { ko: 'dns → ads.tracker.example 또는 c2.badcat.example', en: 'dns → ads.tracker.example or c2.badcat.example' }, need: 'dnsmasq',
      on: (c) => !!(c.dns_filter && c.dns_filter.enabled), set: (on) => kit.eng.setSection('dns_filter', (x) => { x.enabled = on; x.categories = ['ads', 'malware']; x.force_redirect = true; }) },
    { id: 'app', label: { ko: '앱 차단: StreamCat', en: 'App block: StreamCat' }, hint: { ko: 'tls → 203.0.113.62, SNI video.streamcat.example', en: 'tls → 203.0.113.62, SNI video.streamcat.example' }, need: null,
      on: (c) => !!(c.app_control && c.app_control.enabled && (c.app_control.rules || []).some((r) => r.app === 'streamcat' && r.action === 'block')),
      set: (on) => kit.eng.setSection('app_control', (x) => { x.enabled = on; x.rules = (x.rules || []).filter((r) => r.app !== 'streamcat').concat(on ? [{ app: 'streamcat', action: 'block', src_zone: 'any', src: ['any'], enabled: true, comment: 'edu lab' }] : []); }) },
  ];
  const eng = { state: {}, busy: false };
  const engMsg = h('p.edu-muted.edu-eng-msg', { 'aria-live': 'polite' });
  const engRestore = h('button.edu-btn.is-ghost.is-small', { type: 'button', hidden: !kit.hasSnapshot(), onclick: async () => {
    engRestore.disabled = true;
    try { await kit.restore(); engMsg.textContent = t({ ko: '샌드박스 시작 전 설정과 엔진 상태로 되돌렸습니다.', en: 'Restored the config and engine state from before the sandbox.' }); } catch (e) { engMsg.textContent = String(e.message || e); }
    engRestore.disabled = false; engRestore.hidden = !kit.hasSnapshot(); baseBtn.textContent = t(UI.loadBaseline); await syncEng();
  } }, t({ ko: '엔진 원래대로', en: 'Restore engines' }));
  const engSwitches = ENG.map((x) => {
    const input = h('input', { type: 'checkbox', role: 'switch', dataset: { eng: x.id }, onchange: () => toggle(x, input) });
    return { x, input, el: h('label.edu-eng', h('span.edu-eng-sw', input, h('i', { 'aria-hidden': 'true' })), h('span', h('b', t(x.label)), h('small', t(x.hint)))) };
  });
  async function syncEng() {
    try { const c = await kit.config(); engSwitches.forEach((w) => { const on = w.x.on(c); w.input.checked = on; eng.state[w.x.id] = on; }); } catch { /* ignore */ }
  }
  async function toggle(x, input) {
    if (eng.busy) { input.checked = !input.checked; return; }
    eng.busy = true; engSwitches.forEach((w) => { w.input.disabled = true; });
    const want = input.checked;
    engMsg.textContent = t({ ko: '적용 중...', en: 'Applying…' });
    try {
      if (x.need) { const cap = await kit.eng.capability(); if (!cap[x.need]) throw new Error(x.need + ' is not installed'); }
      const lab = await kit.labStatus();
      if (!lab.up) await kit.createLab();
      await kit.snapshot();
      await x.set(want);
      const r = await kit.apply('edu sandbox engines');
      engMsg.textContent = t({ ko: `${t(x.label)}: ${want ? '켜짐' : '꺼짐'} (리비전 ${r.revision}). 샌드박스를 떠나면 자동으로 원래대로 돌아갑니다.`, en: `${t(x.label)}: ${want ? 'on' : 'off'} (revision ${r.revision}). Leaving the sandbox restores it automatically.` });
    } catch (e) { input.checked = !want; engMsg.textContent = String(e.message || e); }
    engSwitches.forEach((w) => { w.input.disabled = false; });
    engRestore.hidden = !kit.hasSnapshot();
    eng.busy = false;
    await syncEng();
  }
  const engPanel = h('section.edu-eng-panel', { 'aria-label': t({ ko: '보안 엔진', en: 'Security engines' }) },
    h('div.edu-eng-head', h('h2.edu-sec-h', t({ ko: '보안 엔진 켜고 끄기', en: 'Switch security engines' })), engRestore),
    h('div.edu-eng-list', engSwitches.map((w) => w.el)), engMsg);
  const onLeave = () => {
    if (!location.hash.startsWith('#/easy/sandbox')) {
      window.removeEventListener('hashchange', onLeave);
      window.facEduSbLeave = null;
      if (kit.hasSnapshot()) kit.restore().catch(() => null);
    }
  };
  if (window.facEduSbLeave) window.removeEventListener('hashchange', window.facEduSbLeave);
  window.facEduSbLeave = onLeave;
  window.addEventListener('hashchange', onLeave);

  async function go() {
    runBtn.disabled = true; runBtn.textContent = t(UI.running);
    result.replaceChildren(h('div.edu-skeleton'));
    const a = { src: s.src, dst: s.target, port: s.port, host: s.host, sni: s.host, name: s.name, path: '/', ua: s.ua || undefined };
    const lastAlert = eng.state.ids ? await kit.eng.lastAlertId() : 0;
    try {
      let simView = null;
      if (s.sim && s.tool !== 'dns') {
        const inIf = { 'fac-lan': 'ens34', 'fac-wan': 'ens33', 'fac-dmz': 'ens35' }[s.src];
        const proto = s.tool === 'ping' ? 'icmp' : s.tool === 'udp' ? 'udp' : 'tcp';
        try { const r = await kit.simulate({ src: HOST_IP[s.src], dst: s.target, proto, dport: proto === 'icmp' ? undefined : s.port, in_if: inIf }); simView = h('details.edu-sb-sim', h('summary', t({ ko: '시뮬레이터 예측: ', en: 'Simulator predicted: ' }) + r.verdict.toUpperCase()), kit.view.sim(r)); } catch { /* ignore */ }
      } else if (s.sim && s.tool === 'dns') {
        const inIf = { 'fac-lan': 'ens34', 'fac-wan': 'ens33', 'fac-dmz': 'ens35' }[s.src];
        try { const r = await kit.simulate({ src: HOST_IP[s.src], dst: LAB_DNS, proto: 'udp', dport: 53, in_if: inIf }); simView = h('details.edu-sb-sim', h('summary', t({ ko: '시뮬레이터 예측: ', en: 'Simulator predicted: ' }) + r.verdict.toUpperCase()), kit.view.sim(r)); } catch { /* ignore */ }
      }
      const { out: p, cmds } = await kit.track(() => kit.run(s.tool, a));
      bumpSandbox();
      let predView = null;
      if (s.predict) {
        const right = (s.predict === 'pass') === p.reached;
        predView = h('p.edu-guess-res', { class: right ? 'is-ok' : '' }, right ? t(UI.guessRight) : t(UI.guessWrong));
      }
      let alertsView = null;
      if (eng.state.ids) {
        const al = await kit.eng.waitAlerts(lastAlert, { seconds: 3, pred: () => true });
        const b = await kit.eng.blocks().catch(() => ({ active: [] }));
        alertsView = h('section.edu-sb-alerts', h('h3', t({ ko: 'Suricata가 본 것', en: 'What Suricata saw' })), alertList(kit, al),
          b.active.length ? h('p.edu-muted', t({ ko: '격리 중: ', en: 'Quarantined: ' }) + b.active.map((x) => x.ip).join(', ')) : null);
      }
      result.replaceChildren(...[predView, kit.view.result(p), alertsView, simView, terminal(cmds, t)].filter(Boolean));
      const tgt = s.tool === 'dns' ? s.name : `${s.target}${s.tool === 'ping' ? '' : ':' + s.port}`;
      history.unshift({ when: new Date().toLocaleTimeString(lang), src: s.src, tool: s.tool, tgt, ok: p.ok, reached: p.reached, rule: p.rule, a: { ...a }, tsrc: s.src, ttool: s.tool });
      history.length = Math.min(history.length, 10);
      histBody.replaceChildren(...history.map((r) => h('tr', { class: r.ok ? 'is-ok' : r.reached ? '' : 'is-deny' },
        h('td', r.when), h('td', r.src.replace('fac-', '')), h('td', r.tool), h('td', h('code', r.tgt)), h('td', r.ok ? t(UI.ok) : r.reached ? t(UI.failed) : t(UI.blocked)), h('td', r.rule ? h('code', r.rule) : '—'))));
    } catch (e) {
      result.replaceChildren(h('div.edu-error', h('strong', t(UI.errorTitle)), h('pre', String(e.message || e)), h('p', t(UI.errHintLab))));
      checkLab();
    }
    runBtn.disabled = false; runBtn.textContent = t(UI.run);
  }

  root.append(
    h('nav.edu-crumbs', h('a', { href: '#/easy' }, '‹ ' + t(UI.back)), h('span', t(UI.sandboxTitle))),
    h('header.edu-sb-head', h('h1', t(UI.sandboxTitle)), h('p.edu-lead', t(UI.sandboxLong))),
    statusBox,
    h('div.edu-runner.edu-sb',
      h('div.edu-sb-main',
        h('form.edu-sb-form', { onsubmit: (e) => { e.preventDefault(); go(); } },
          h('div.edu-field', h('span', t({ ko: '출발지', en: 'From' })), segmented(t({ ko: '출발지', en: 'From' }), SRCS, s.src, (v) => { s.src = v; }, t)),
          h('div.edu-field', h('span', t({ ko: '도구', en: 'Tool' })), segmented(t({ ko: '도구', en: 'Tool' }), TOOLS.map((x) => ({ id: x.id, label: x.id })), s.tool, (v) => { s.tool = v; syncFields(); }, t)),
          h('div.edu-sb-row', fTarget, fName, fPort, fHost, fUa),
          h('div.edu-field', h('span', t(UI.predictFirst)), predictSeg),
          h('div.edu-sb-actions', runBtn, h('label.edu-check', simChk, h('span', t({ ko: '시뮬레이터 예측도 보기', en: 'Also show the simulator prediction' }))), baseBtn)),
        result,
        engPanel,
        h('section.edu-sb-hist', h('h2.edu-sec-h', t({ ko: '최근 실행', en: 'Recent runs' })),
          h('table.edu-table', h('thead', h('tr', ['', t({ ko: '출발', en: 'from' }), t({ ko: '도구', en: 'tool' }), t({ ko: '목적지', en: 'target' }), t({ ko: '결과', en: 'result' }), t({ ko: '규칙', en: 'rule' })].map((x) => h('th', x)))), histBody))),
      h('aside.edu-side', h('div.edu-side-card', h('div.edu-side-head', h('strong', t(UI.topoTitle))), topo.el,
        h('p.edu-muted', t({ ko: '정책은 관리 화면에서 바꾸고 "실습 방화벽에 적용"한 뒤 여기서 바로 시험해 보세요.', en: 'Change policies in the admin UI, apply them to the Practice Lab, then test them here right away.' })),
        h('a.edu-link', { href: '#/policies' }, t({ ko: '정책 화면 열기', en: 'Open Policies' })))))
  );
  syncFields();
  checkLab();
  syncEng();
}

export { LABS, sleep, SITE_CHIPS, store, baselineOk };
