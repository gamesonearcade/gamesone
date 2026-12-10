/* ===================================================================== GAMESONE ADD-ON FOR DEEPWARDEN
   This file belongs to GamesOne, not to Deepwarden. embed7.py adds it to the copy of Deepwarden that GamesOne embeds,
   so the GamesOne version gets the online leaderboards and PostHog events. The Deepwarden game itself (and the
   CrazyGames upload) has none of this code. */
/* analytics: forward Deepwarden's events to GamesOne's PostHog */
Events.on('*', (ev, props) => { if (ev.startsWith('state:') || ev.startsWith('fx:')) return;
  try{ const ph = window.parent !== window && window.parent.posthog; if (ph && ph.capture) ph.capture('deepwarden_' + ev, Object.assign({t:Math.round(Game.time), quest:S && S.quest, depth:S && S.deepest}, props)); }catch(err){} });

/* =========================================================== LEADERBOARDS: Most money and Best trophy
   Two online boards on the shared score server. Your best is sent when it beats what the board already has.
   Names: on CrazyGames your CrazyGames username is used (guests can look, and log in to join); everywhere else you
   pick a name. The trophy board stores the find's odds as log10(odds) * 1e12, which keeps even 1-in-a-septillion
   finds under the server's score limit and still sorts the same way. */
const LBX = {
  url: 'https://zvyuemntwieyshjoxleq.supabase.co', key: 'sb_publishable_wkmw2Aysf9BN9ky80sQ2ew_cqmsbty3',
  boards: [ {id:'deep_money', name:'Most money', fmt:v => fmt(v) + ' coins'}, {id:'deep_trophy', name:'Best trophy', fmt:v => '1 in ' + fmtOdds(Math.pow(10, v/1e12))} ],
  pid: null, name: LS.get('dw.lbname') || '', cg: false, cgGuest: false, tab: 0, rows: {}, err: '', busy: false, sentAt: 0,
  sent(){ try{ return JSON.parse(LS.get('dw.lbsent') || '{}'); }catch(e){ return {}; } }
};
LBX.pid = LS.get('dw.pid') || (() => { const b = new Uint8Array(8); try{ crypto.getRandomValues(b); }catch(e){} const id = 'dw_' + [...b].map(x => (x % 36).toString(36)).join('') + Date.now().toString(36).slice(-6);   /* not Math.random: that would shift the seeded world the tests check */ LS.set('dw.pid', id); return id; })();
function lbBoards(){ return LBX.cg ? [LBX.boards[1]] : LBX.boards; }
async function lbFetch(path, body){
  const r = await fetch(LBX.url + path, { method: body ? 'POST' : 'GET', headers: { apikey: LBX.key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok){ let m = ''; try{ m = (await r.json()).message || ''; }catch(e){} throw new Error(m || ('HTTP ' + r.status)); }
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
/* on CrazyGames, the account decides the name (no typed names there) */
Platform.ready.then(() => {
  if (!Platform.on) return; LBX.cg = true;
  const use = u => { if (u && u.username){ LBX.cgGuest = false; LBX.name = String(u.username).slice(0, 16); LBX.pid = ('cg_' + String(u.username).toLowerCase().replace(/[^a-z0-9]/g, '')).padEnd(8, '0').slice(0, 40); lbSubmit(true); } else LBX.cgGuest = true; };
  try{ Platform.sdk.user.getUser().then(use).catch(() => { LBX.cgGuest = true; }); Platform.sdk.user.addAuthListener(use); }catch(e){ LBX.cgGuest = true; }
});
/* your bests: the most coins you have held, and the rarest find you have dug */
function lbMine(){
  const peak = Math.max(+(LS.get('dw.lbpeak') || 0), Math.floor(S.coins || 0)); if (peak > +(LS.get('dw.lbpeak') || 0)) LS.set('dw.lbpeak', String(peak));
  const best = (S.finds || []).reduce((m, f) => Math.max(m, f.odds || 0), 0);
  return { deep_money: peak, deep_trophy: best > 1 ? Math.round(Math.log10(best) * 1e12) : 0 };
}
function lbSubmit(force){
  if (!LBX.name || (LBX.cg && LBX.cgGuest)) return; const now = Date.now(); if (!force && now - LBX.sentAt < 20000) return; LBX.sentAt = now;
  const mine = lbMine(), sent = LBX.sent();
  for (const b of lbBoards()){ const v = mine[b.id]; if (!(v > 0) || (sent[b.id + ':' + LBX.name] || 0) >= v) continue;
    lbFetch('/rest/v1/rpc/arcade_submit', { p_player: LBX.pid, p_name: LBX.name, p_game: b.id, p_score: v })
      .then(() => { const s = LBX.sent(); s[b.id + ':' + LBX.name] = v; LS.set('dw.lbsent', JSON.stringify(s)); })
      .catch(e => { if (/name taken/.test(e.message)){ LBX.err = 'That name isn\'t allowed. Pick another one.'; LBX.name = ''; LS.del('dw.lbname'); } }); }
}
Events.on('state:coins', () => lbSubmit(false));
Events.on('state:finds', () => lbSubmit(true));
Events.on('start', () => lbSubmit(true));
MENU_EXT.push({ item: () => '<div class="item"><div><b>Leaderboards</b><div class="d">Most money and best trophy, against everyone</div></div><button class="buy alt" data-act="lb">Open</button></div>', act: a => { if (a === 'lb'){ openLeaderboard(); return true; } if (a.startsWith('lb:')){ lbAct(a); return true; } return false; } });
function openLeaderboard(tab){
  /* on CrazyGames there is one board: Best trophy (the rarest find) */
  const boards = lbBoards(); if (tab !== undefined) LBX.tab = tab; if (LBX.tab >= boards.length) LBX.tab = 0; const b = boards[LBX.tab], mine = lbMine();
  const rows = LBX.rows[b.id];
  const list = !rows ? '<div class="sub">Loading…</div>' : rows === 'err' ? '<div class="sub">Couldn\'t reach the leaderboard. Check your internet and try again.</div>' : !rows.length ? '<div class="sub">No scores yet. Be the first!</div>'
    : rows.map((r, i) => `<div class="item" style="padding:7px 12px;margin-top:5px${r.player_id === LBX.pid ? ';border-color:var(--lamp)' : ''}"><div><b>${i < 3 ? ['🥇','🥈','🥉'][i] : (i + 1) + '.'} ${esc(r.name)}</b></div><div style="font-weight:700">${b.fmt(r.score)}</div></div>`).join('');
  const you = LBX.cg ? (LBX.cgGuest ? `<div class="item"><div><b>Playing as a guest</b><div class="d">Log in to CrazyGames to put your name on the boards.</div></div><button class="buy alt" data-act="lb:login">Log in</button></div>`
      : `<div class="sub">You're on the boards as <b>${esc(LBX.name)}</b> (your CrazyGames name).</div>`)
    : `<div class="item"><div style="flex:1"><b>Your name</b><div class="d">${LBX.err ? `<span style="color:var(--bad)">${LBX.err}</span>` : 'Shown on the boards. Don\'t use your real full name.'}</div>
       <input id="lbName" maxlength="16" value="${esc(LBX.name)}" placeholder="e.g. RockBiter" style="margin-top:6px;width:100%;box-sizing:border-box;padding:8px 10px;border-radius:9px;border:2px solid var(--line);background:#1d130b;color:var(--text);font:600 15px var(--ui)"></div><button class="buy" data-act="lb:name">Save</button></div>`;
  openPanel(`<h2>Leaderboards</h2><div class="sub">Your best: ${LBX.cg ? '' : fmt(mine.deep_money) + ' coins · '}${mine.deep_trophy ? 'rarest find ' + LBX.boards[1].fmt(mine.deep_trophy) : 'no finds yet'}</div>
    <div class="tabs">${boards.length < 2 ? '' : boards.map((x, k) => `<button class="tab ${k === LBX.tab ? 'on' : ''}" data-act="lb:tab${k}">${x.name}</button>`).join('')}</div>${you}${list}
    <div style="margin-top:10px;display:flex"><button class="buy" data-act="pause" style="flex:1;justify-content:center">Back</button></div>`, 'pause');
  const inp = $('lbName'); if (inp){ ['keydown','keyup','keypress'].forEach(t => inp.addEventListener(t, e => { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') lbAct('lb:name'); })); }
  if (!rows){ lbFetch(`/rest/v1/arcade_scores?game=eq.${b.id}&select=player_id,name,score&order=score.desc&limit=50`)
    .then(r => { LBX.rows[b.id] = r || []; }).catch(() => { LBX.rows[b.id] = 'err'; }).then(() => { if (!$('panel').hidden && $('panel').innerHTML.includes('Leaderboards')) openLeaderboard(); }); }
}
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function lbAct(a){
  if (a.startsWith('lb:tab')){ openLeaderboard(+a.slice(6)); return; }
  if (a === 'lb:login'){ try{ Platform.sdk.user.showAuthPrompt().then(u => { if (u) openLeaderboard(); }).catch(() => {}); }catch(e){} return; }
  if (a === 'lb:name'){ const n = (($('lbName') || {}).value || '').trim();
    if (n.length < 3){ LBX.err = 'Use at least 3 letters.'; openLeaderboard(); return; }
    let ok = true; try{ ok = await lbFetch('/rest/v1/rpc/arcade_name_allowed', { p_player: LBX.pid, p_name: n }); }catch(e){}
    if (ok === false){ LBX.err = 'That name isn\'t allowed. Pick another one.'; openLeaderboard(); return; }
    LBX.err = ''; LBX.name = n.slice(0, 16); LS.set('dw.lbname', LBX.name); LBX.rows = {}; lbSubmit(true); setTimeout(() => { LBX.rows = {}; openLeaderboard(); }, 900); openLeaderboard(); }
}
