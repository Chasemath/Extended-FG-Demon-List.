/* This file runs the website. You do NOT need to edit it. */

const $ = id => document.getElementById(id);
const demo = !SUPABASE_URL || !SUPABASE_KEY;
let db = null;
if (!demo) {
  if (window.supabase) db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
}
const state = { levels: [], records: [], players: [], playersMissing: false, challenges: [], challengeRecords: [] };
// Challenge list: always read from challenges.js (its own config). Points use their own settings.
const CH = (typeof CHALLENGE_SETTINGS !== "undefined" && CHALLENGE_SETTINGS) || { title: "Challenge List", tagline: "", listSize: 25, top1Points: 100 };
const chCfg = { extendedListSize: CH.listSize, top1Points: CH.top1Points };
function loadChallenges() {
  const lv = typeof CHALLENGE_LEVELS !== "undefined" ? CHALLENGE_LEVELS : [];
  const rc = typeof CHALLENGE_RECORDS !== "undefined" ? CHALLENGE_RECORDS : [];
  state.challenges = lv.map((l, i) => ({ id: i + 1, position: i + 1, requirement: 100, creator: "", verifier: "", video: "", gameId: "", ...l }));
  const byName = {};
  state.challenges.forEach(l => { byName[String(l.name).toLowerCase()] = l; });
  state.challengeRecords = rc
    .map((r, i) => ({ id: i + 1, levelId: (byName[String(r.level).toLowerCase()] || {}).id, player: r.player, progress: r.progress, video: r.video }))
    .filter(r => r.levelId);
}

// ---------- Points formula ----------
function baseScore(p) {
  if (p >= 56) return 1.039035131 * ((185.7 * Math.exp(-0.02715 * p)) + 14.84);
  if (p >= 36) return 1.0371139743 * ((212.61 * Math.pow(1.036, 1 - p)) + 25.071);
  if (p >= 21) return ((250 - 83.389) * Math.pow(1.0099685, 2 - p) - 31.152) * 1.0371139743;
  if (p >= 4)  return ((326.1 * Math.exp(-0.0871 * p)) + 51.09) * 1.037117142;
  if (p >= 1)  return (-18.2899079915 * p) + 368.2899079915;
  return 0;
}
function levelPoints(position, requirement, progress, cfg) {
  cfg = cfg || SITE;
  if (position > cfg.extendedListSize) return 0;
  if (progress < requirement) return 0;
  const beaten = baseScore(position) * (cfg.top1Points / baseScore(1));
  if (progress === 100) return beaten;
  return (beaten * Math.pow(5, (progress - requirement) / Math.max(1, 100 - requirement))) / 10;
}

// ---------- Helpers ----------
function esc(t) {
  return String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function safeUrl(u) { u = String(u || "").trim(); return /^https?:\/\//i.test(u) ? u : ""; }
function youtubeId(url) {
  const m = String(url || "").match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  return m ? m[1] : null;
}
function videoHtml(url) {
  const id = youtubeId(url);
  if (id) return `<div class="video"><iframe src="https://www.youtube.com/embed/${id}" allowfullscreen loading="lazy"></iframe></div>`;
  const u = safeUrl(url);
  return u ? `<p><a href="${esc(u)}" target="_blank" rel="noopener">Watch video</a></p>` : "";
}
function thumbHtml(url) {
  const id = youtubeId(url);
  return id
    ? `<img class="thumb" src="https://img.youtube.com/vi/${id}/mqdefault.jpg" alt="" loading="lazy">`
    : `<span class="thumb none">no video</span>`;
}
function linkOrDash(url) {
  const u = safeUrl(url);
  return u ? `<a href="${esc(u)}" target="_blank" rel="noopener">Watch</a>` : "-";
}
function listName(pos) {
  if (pos <= SITE.mainListSize) return "Main List";
  if (pos <= SITE.extendedListSize) return "Extended List";
  return "Legacy List";
}
let msgTimer;
function toast(text, bad) {
  const m = $("msg");
  m.textContent = text;
  m.className = "msg " + (bad ? "err" : "ok");
  m.hidden = false;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { m.hidden = true; }, 6000);
}
function levelById(id) { return state.levels.find(l => l.id === id); }

// ---------- Loading data ----------
async function loadData() {
  loadChallenges();
  if (demo) {
    state.levels = DEMO_LEVELS.map((l, i) => ({ id: i + 1, position: i + 1, ...l }));
    const byName = {};
    state.levels.forEach(l => { byName[l.name.toLowerCase()] = l; });
    state.records = DEMO_RECORDS
      .map((r, i) => ({ id: i + 1, levelId: (byName[String(r.level).toLowerCase()] || {}).id, player: r.player, progress: r.progress, video: r.video }))
      .filter(r => r.levelId);
    state.players = [];
    return;
  }
  const [lv, rc, pl] = await Promise.all([
    db.from("levels").select("*").order("position"),
    db.from("records").select("id, level_id, player, progress, video").eq("status", "approved"),
    db.from("players").select("name, bonus_points")
  ]);
  if (lv.error || rc.error) throw (lv.error || rc.error);
  state.levels = lv.data.map((r, i) => ({
    id: r.id, position: i + 1, name: r.name, creator: r.creator, verifier: r.verifier,
    video: r.video, gameId: r.game_id, requirement: r.requirement
  }));
  state.records = rc.data.map(r => ({ id: r.id, levelId: r.level_id, player: r.player, progress: r.progress, video: r.video }));
  state.playersMissing = !!pl.error;   // happens if upgrade-players.sql hasn't been run yet
  state.players = pl.error ? [] : pl.data.map(p => ({ name: p.name, bonus: Number(p.bonus_points) || 0 }));
}

// ---------- Levels tab ----------
function renderLevels() {
  if (!$("search")) {
    $("level-toolbar").innerHTML = `
      <div class="tools" style="padding-left:0;padding-right:0">
        <input type="search" id="search" placeholder="Search by level, creator or verifier...">
        <select id="lv-list">
          <option value="all">All lists</option>
          <option value="Main List">Main List</option>
          <option value="Extended List">Extended List</option>
          <option value="Legacy List">Legacy List</option>
        </select>
        <select id="lv-sort">
          <option value="rank">Rank</option>
          <option value="name">Name A-Z</option>
          <option value="beaten">Most beaten</option>
          <option value="newest">Bottom of list first</option>
        </select>
      </div>
      <p class="note" id="lv-count" style="margin:0 0 6px"></p>`;
  }
  const q = $("search").value.trim().toLowerCase(), only = $("lv-list").value, sort = $("lv-sort").value;
  let items = state.levels.map(l => ({
    l, list: listName(l.position),
    recs: state.records.filter(r => r.levelId === l.id && r.progress >= l.requirement)
  })).filter(x => (only === "all" || x.list === only) &&
    (!q || (x.l.name + " " + x.l.creator + " " + x.l.verifier).toLowerCase().includes(q)));
  if (sort === "name") items.sort((a, b) => a.l.name.localeCompare(b.l.name));
  else if (sort === "beaten") items.sort((a, b) => b.recs.length - a.recs.length || a.l.position - b.l.position);
  else if (sort === "newest") items.sort((a, b) => b.l.position - a.l.position);
  $("lv-count").textContent = `Showing ${items.length} of ${state.levels.length} levels`;

  const grouped = sort === "rank" && only === "all";
  let html = "", lastList = "";
  items.forEach(({ l, list, recs }) => {
    if (grouped && list !== lastList) {
      const n = items.filter(x => x.list === list).length;
      html += `<h2>${list} <span class="sub" style="text-transform:none;letter-spacing:0">(${n})</span></h2>`; lastList = list;
    }
    const pts = levelPoints(l.position, l.requirement, 100);
    const sorted = recs.slice().sort((a, b) => b.progress - a.progress || a.player.localeCompare(b.player));
    html += `
      <div class="row lvl">
        <div class="row-head">
          <span class="rank">#${l.position}</span>
          ${thumbHtml(l.video)}
          <span class="title">${esc(l.name)}<br><span class="sub">by ${esc(l.creator)}${l.verifier ? " &middot; verified by " + esc(l.verifier) : ""}</span></span>
          <span class="lvmeta">
            <span class="pts">${pts ? pts.toFixed(2) + " pts" : "legacy"}</span>
            <span class="chip ${list === "Main List" ? "main" : list === "Extended List" ? "ext" : "leg"}">${list.replace(" List", "")}</span>
            <span class="sub">${recs.length} record${recs.length === 1 ? "" : "s"}</span>
          </span>
        </div>
        <div class="details">
          ${videoHtml(l.video)}
          <div class="pstats">
            <div><b>${esc(l.creator) || "-"}</b><span>Creator</span></div>
            <div><b>${esc(l.verifier) || "-"}</b><span>Verifier</span></div>
            <div><b>${esc(l.requirement)}%</b><span>Needed to count</span></div>
            <div><b>${pts ? pts.toFixed(2) : "0"}</b><span>Points</span></div>
          </div>
          ${l.gameId ? `<p><b>Level ID:</b> <code>${esc(l.gameId)}</code> <button type="button" class="btn small gray" data-action="copy-gid" data-gid="${esc(l.gameId)}">Copy</button></p>` : ""}
          <b>Records (${recs.length})</b>
          ${recs.length ? `<table><tr><th>#</th><th>Player</th><th>%</th><th>Video</th></tr>${sorted.map((r, i) =>
            `<tr><td>${i + 1}</td><td>${esc(r.player)}</td><td>${esc(r.progress)}%</td><td>${linkOrDash(r.video)}</td></tr>`).join("")}</table>`
            : `<p class="sub">No records yet. Be the first!</p>`}
        </div>
      </div>`;
  });
  $("level-rows").innerHTML = html || `<p class="empty">${state.levels.length ? "No levels match that." : "No levels yet."}</p>`;
}

// ---------- Grinds tab ----------
// Read straight from grinds.js (no database, no admin). Edit that file, save, refresh.
function renderGrinds() {
  const box = $("grinds");
  if (typeof GRINDS === "undefined") {
    box.innerHTML = `<p class="empty">Couldn't find <code>grinds.js</code>. Make sure it is next to index.html.</p>`;
    return;
  }
  if (!$("grind-rows")) {
    const page = (typeof GRINDS_PAGE !== "undefined" && GRINDS_PAGE) || {};
    box.innerHTML = `
      <h2>${esc(page.title || "Grinds")}</h2>
      ${page.tagline ? `<p class="sub">${esc(page.tagline)}</p>` : ""}
      <div class="tools" style="padding-left:0;padding-right:0">
        <input type="search" id="grind-search" placeholder="Search grinds...">
        <select id="grind-sort">
          <option value="file">Order in grinds.js</option>
          <option value="best-high">Best run: high to low</option>
          <option value="best-low">Best run: low to high</option>
          <option value="name">Name A-Z</option>
        </select>
      </div>
      <div id="grind-rows"></div>`;
  }
  const q = $("grind-search").value.trim().toLowerCase();
  const sort = $("grind-sort").value;
  let list = GRINDS.map((g, i) => ({ ...g, _i: i }))
    .filter(g => !q || (String(g.name) + " " + String(g.creator)).toLowerCase().includes(q));
  const best = g => Math.max(0, Math.min(100, Number(g.best) || 0));
  if (sort === "best-high") list.sort((a, b) => best(b) - best(a) || a._i - b._i);
  else if (sort === "best-low") list.sort((a, b) => best(a) - best(b) || a._i - b._i);
  else if (sort === "name") list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  $("grind-rows").innerHTML = list.map(g => `
    <div class="row">
      <div class="row-head">
        ${thumbHtml(g.video)}
        <span class="title">${esc(g.name)}<br><span class="sub">by ${esc(g.creator)}</span></span>
        <span class="pts">${best(g)}%</span>
      </div>
      <div class="details">
        <div class="bar"><span style="width:${best(g)}%"></span></div>
        ${videoHtml(g.video)}
        <p><b>Best run:</b> ${best(g)}%</p>
        ${g.gameId ? `<p><b>Level ID:</b> ${esc(g.gameId)}</p>` : ""}
        ${g.notes ? `<p>${esc(g.notes)}</p>` : ""}
      </div>
    </div>`).join("") || `<p class="empty">No grinds yet. Add one in <code>grinds.js</code>.</p>`;
}

// ---------- Roulette tab ----------
// Spins through the levels on the list and lands on a random one.
const roulette = { spinning: false, last: null };
function renderRoulette() {
  const box = $("roulette");
  if (!$("rl-from")) {
    box.innerHTML = `
      <h2>Level Roulette</h2>
      <p class="sub">Can't decide what to play? Spin and get a random level from the list.</p>
      <form class="card" id="roulette-form" onsubmit="return false">
        <label for="rl-from">From rank</label><input type="number" id="rl-from" min="1" value="1">
        <label for="rl-to">To rank</label><input type="number" id="rl-to" min="1" value="1">
        <p class="note">Pick the part of the list you want. It starts as the whole list.</p>
        <button class="btn" type="button" data-action="rl-spin" id="rl-spin">Spin!</button>
      </form>
      <div id="rl-out"></div>`;
  }
  const n = state.levels.length;
  $("rl-to").max = $("rl-from").max = n || 1;
  if (!roulette.touched) $("rl-to").value = n || 1;
}
function rlCard(l, final) {
  return `<div class="row open" style="${final ? "border-color:var(--accent)" : ""}">
    <div class="row-head" style="cursor:default">
      <span class="rank">#${l.position}</span>${thumbHtml(l.video)}
      <span class="title">${esc(l.name)}<br><span class="sub">by ${esc(l.creator)}</span></span>
    </div>
    ${final ? `<div class="details">${videoHtml(l.video)}${l.gameId ? `<p><b>Level ID:</b> ${esc(l.gameId)}</p>` : ""}<p><b>Verifier:</b> ${esc(l.verifier)}</p></div>` : ""}
  </div>`;
}
function spinRoulette() {
  if (roulette.spinning) return;
  roulette.touched = true;
  const n = state.levels.length;
  let from = parseInt($("rl-from").value, 10) || 1, to = parseInt($("rl-to").value, 10) || n;
  from = Math.max(1, Math.min(from, n)); to = Math.max(1, Math.min(to, n));
  if (from > to) [from, to] = [to, from];
  const pool = state.levels.filter(l => l.position >= from && l.position <= to);
  if (!pool.length) return toast("There are no levels to spin yet.", true);
  let pick = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1) while (pick === roulette.last) pick = pool[Math.floor(Math.random() * pool.length)];
  roulette.last = pick;
  roulette.spinning = true; $("rl-spin").disabled = true;
  const out = $("rl-out");
  const still = window.siteSettings && window.siteSettings.animations === false;
  let step = 0, total = still ? 1 : 22, delay = 50;
  (function tick() {
    if (step < total) {
      out.innerHTML = rlCard(pool[Math.floor(Math.random() * pool.length)], false);
      step++; delay += 9;
      setTimeout(tick, delay);
    } else {
      out.innerHTML = `<h2>You got...</h2>` + rlCard(pick, true);
      roulette.spinning = false; $("rl-spin").disabled = false;
    }
  })();
}

// ---------- Chess mini game ----------
let chessGame = null;
let chessSelected = null;
let chessThinking = false;
const chessGlyphs = { wk:"♔", wq:"♕", wr:"♖", wb:"♗", wn:"♘", wp:"♙",
  bk:"♚", bq:"♛", br:"♜", bb:"♝", bn:"♞", bp:"♟" };
function renderChess() {
  const box = $("chess");
  if (!box.dataset.ready) {
    box.dataset.ready = "1";
    box.innerHTML = `<h2>Chess</h2>
      <p class="sub">Play White against a computer opponent tuned for roughly 1000 Elo. Click a piece, then its destination.</p>
      <div class="chess-layout">
        <div id="chess-board" class="chess-board" role="group" aria-label="Chess board"></div>
        <div class="chess-side">
          <div id="chess-status" class="chess-status">Your move — White.</div>
          <p class="note">You play White. The bot plays Black. Promotions default to a queen.</p>
          <button class="btn" type="button" data-action="chess-new">New game</button>
          <div id="chess-moves" class="chess-moves">Moves will appear here.</div>
        </div>
      </div>`;
    startChess();
  }
  drawChess();
}
let chessEngineLoadPromise = null;
function startChess() {
  if (typeof Chess !== "function") {
    const status = $("chess-status");
    if (status) status.textContent = "Loading the local chess engine…";
    if (!chessEngineLoadPromise) {
      chessEngineLoadPromise = new Promise((resolve, reject) => {
        const existing = document.querySelector('script[data-local-chess-engine]');
        if (existing) {
          existing.addEventListener("load", () => typeof Chess === "function" ? resolve() : reject(new Error("chess.js loaded but did not define Chess")), { once: true });
          existing.addEventListener("error", () => reject(new Error("Could not load ./chess.js")), { once: true });
          return;
        }
        const script = document.createElement("script");
        script.src = new URL("./chess.js?v=3", document.baseURI).href;
        script.dataset.localChessEngine = "1";
        script.onload = () => typeof Chess === "function" ? resolve() : reject(new Error("chess.js loaded but did not define Chess"));
        script.onerror = () => reject(new Error("Could not find ./chess.js. Put it in the same folder as index.html."));
        document.head.appendChild(script);
      });
    }
    chessEngineLoadPromise.then(() => startChess()).catch(err => {
      if (status) status.textContent = "Chess engine file missing or blocked: " + err.message;
      chessEngineLoadPromise = null;
    });
    return;
  }
  chessGame = new Chess();
  chessSelected = null;
  chessThinking = false;
  drawChess();
}
function chessSquareName(file, rank) { return "abcdefgh"[file] + (8-rank); }
function drawChess() {
  if (!chessGame || !$("chess-board")) return;
  const board = chessGame.board(), legal = chessSelected ? chessGame.moves({square:chessSelected, verbose:true}) : [];
  const targets = new Set(legal.map(m=>m.to));
  let html = "";
  for (let r=0;r<8;r++) for(let f=0;f<8;f++) {
    const name=chessSquareName(f,r), piece=board[r][f], light=(r+f)%2===0;
    const selected=chessSelected===name, target=targets.has(name);
    const glyph=piece?chessGlyphs[piece.color+piece.type]:"";
    html += `<button type="button" class="chess-square ${light?"light":"dark"} ${selected?"selected":""} ${target?"target":""}" data-square="${name}" aria-label="${name}${piece?" "+piece.color+" "+piece.type:""}">
      <span>${glyph}</span>${target&&!piece?'<i></i>':""}</button>`;
  }
  $("chess-board").innerHTML=html;
  const over=chessGame.game_over();
  let status=chessGame.in_checkmate() ? (chessGame.turn()==="w"?"Checkmate — the bot wins.":"Congrats, now dm StartingXY for list points!") :
    chessGame.in_draw() ? "Draw — game over." :
    chessThinking ? "Bot is thinking…" : chessGame.turn()==="w" ? "Your move — White." : "Bot to move — Black.";
  $("chess-status").textContent=status;
  $("chess-moves").textContent=chessGame.history().length ? chessGame.history().join("  ") : "Moves will appear here.";
  $("chess-board").querySelectorAll("button").forEach(b=>b.disabled=over||chessThinking||chessGame.turn()!=="w");
}
function chessClick(square) {
  if(!chessGame || chessThinking || chessGame.game_over() || chessGame.turn()!=="w") return;
  const piece=chessGame.get(square);
  if(chessSelected) {
    const moves=chessGame.moves({square:chessSelected,verbose:true});
    const candidate=moves.find(m=>m.to===square);
    if(candidate) {
      // Only send a promotion choice when the destination is a promotion square.
      // Passing promotion:"q" for every move makes engines reject ordinary moves.
      const movingPiece = chessGame.get(chessSelected);
      const promotion = movingPiece && movingPiece.type === "p" && (square[1] === "8" || square[1] === "1");
      const played = chessGame.move(promotion
        ? {from:chessSelected,to:square,promotion:"q"}
        : {from:chessSelected,to:square});
      if (!played) {
        chessSelected = null;
        drawChess();
        return;
      }
      chessSelected=null; drawChess();
      if(!chessGame.game_over()) { chessThinking=true; drawChess(); setTimeout(chessBotMove,180); }
      return;
    }
  }
  chessSelected=piece&&piece.color==="w"?square:null;
  drawChess();
}
function chessEval() {
  const values={p:100,n:320,b:335,r:500,q:900,k:0};
  let score=0, board=chessGame.board();
  for(let r=0;r<8;r++) for(let f=0;f<8;f++) {
    const p=board[r][f]; if(!p) continue;
    const sign=p.color==="w"?1:-1;
    let positional=0;
    if(p.type==="p") positional=(p.color==="w"?6-r:r-1)*5;
    if(p.type==="n"||p.type==="b") positional=(3.5-Math.abs(3.5-f)+3.5-Math.abs(3.5-r))*3;
    score+=sign*(values[p.type]+positional);
  }
  return score;
}
function chessBotMove() {
  if(!chessGame || chessGame.game_over()) {chessThinking=false;drawChess();return;}
  const candidates=chessGame.moves({verbose:true}), scored=[];
  for(const m of candidates) {
    chessGame.move(m);
    let score;
    if(chessGame.game_over()) score=chessGame.in_checkmate()?-100000:0;
    else {
      const replies=chessGame.moves({verbose:true});
      let best=-Infinity;
      for(const reply of replies) {
        chessGame.move(reply);
        const value=chessGame.game_over()?(chessGame.in_checkmate()?100000:0):chessEval();
        best=Math.max(best,value);
        chessGame.undo();
      }
      score=best;
    }
    chessGame.undo();
    // Small evaluation noise and occasional weaker candidate keep play approachable.
    score += (Math.random()-.5)*95;
    scored.push({move:m,score});
  }
  scored.sort((a,b)=>a.score-b.score);
  const pool=scored.slice(0,Math.min(4,scored.length));
  const chosen=pool[Math.random()<.16?Math.floor(Math.random()*pool.length):Math.floor(Math.random()*Math.min(2,pool.length))];
  if(chosen) {
    const botMove = {from:chosen.move.from,to:chosen.move.to};
    if(chosen.move.promotion) botMove.promotion = chosen.move.promotion;
    chessGame.move(botMove);
  }
  chessThinking=false; drawChess();
}

// ---------- Challenge list (from the menu) ----------
function renderChallenges() {
  const box = $("challenges");
  if (!$("ch-rows")) {
    box.innerHTML = `<h2>${esc(CH.title)}</h2>${CH.tagline ? `<p class="sub">${esc(CH.tagline)}</p>` : ""}
      <input type="search" id="ch-search" placeholder="Search challenges..."><div id="ch-rows"></div>`;
  }
  const q = $("ch-search").value.trim().toLowerCase();
  $("ch-rows").innerHTML = state.challenges.map(l => {
    if (q && !(l.name + " " + l.creator + " " + l.verifier).toLowerCase().includes(q)) return "";
    const recs = state.challengeRecords.filter(r => r.levelId === l.id && r.progress >= l.requirement);
    const pts = levelPoints(l.position, l.requirement, 100, chCfg);
    return `
      <div class="row">
        <div class="row-head">
          <span class="rank">#${l.position}</span>
          ${thumbHtml(l.video)}
          <span class="title">${esc(l.name)}<br><span class="sub">by ${esc(l.creator)}</span></span>
          <span class="pts">${pts ? pts.toFixed(2) + " pts" : "legacy"}</span>
        </div>
        <div class="details">
          ${videoHtml(l.video)}
          <p><b>Creator:</b> ${esc(l.creator)} &nbsp; <b>Verifier:</b> ${esc(l.verifier)}</p>
          ${l.gameId ? `<p><b>Level ID:</b> ${esc(l.gameId)}</p>` : ""}
          <p><b>Needed to count:</b> ${esc(l.requirement)}%</p>
          <b>Records (${recs.length})</b>
          ${recs.length ? `<table><tr><th>Player</th><th>%</th><th>Video</th></tr>${recs.map(r =>
            `<tr><td>${esc(r.player)}</td><td>${esc(r.progress)}%</td><td>${linkOrDash(r.video)}</td></tr>`).join("")}</table>`
            : `<p class="sub">No records yet.</p>`}
        </div>
      </div>`;
  }).join("") || `<p class="empty">No challenges yet. Add one in <code>challenges.js</code>.</p>`;
}

// ---------- Guidelines page (content is editable in guidelines.js) ----------
function renderGuidelines() {
  const box = $("guidelines");
  const data = (typeof GUIDELINES !== "undefined" && GUIDELINES) ? GUIDELINES : { title: "Site Guidelines", tagline: "", items: [] };
  box.innerHTML = `<h2>${esc(data.title || "Site Guidelines")}</h2>${data.tagline ? `<p class="sub">${esc(data.tagline)}</p>` : ""}` +
    ((data.items || []).map(item => `<article class="guideline-item"><h3>${esc(item.title || "Guideline")}</h3><p>${esc(item.text || "")}</p></article>`).join("") || `<p class="empty">No guidelines have been added yet. Edit <code>guidelines.js</code> to add them.</p>`);
}

// ---------- Menu (three lines, top left) ----------
function showTab(id) {
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("active", b.dataset.tab === id));
  ["levels", "grinds", "challenges", "players", "roulette", "chess", "guidelines", "submit", "admin"].forEach(t => { $(t).hidden = t !== id; });
  if (id === "admin") renderAdmin();
  if (id === "chess") renderChess();
  if (id === "guidelines") renderGuidelines();
}
function setupMenu() {
  const btn = document.createElement("button");
  btn.id = "menu-btn"; btn.type = "button"; btn.setAttribute("aria-label", "Menu");
  btn.innerHTML = "<span></span><span></span><span></span>";
  const veil = document.createElement("div"); veil.id = "menu-veil"; veil.hidden = true;
  const drawer = document.createElement("aside"); drawer.id = "menu-drawer"; drawer.hidden = true;
  drawer.innerHTML = `<h3>Menu</h3>
    <button type="button" data-menu="settings">Site settings</button>
    <button type="button" data-menu="challenges">Challenge list</button>
    <button type="button" data-menu="guidelines">Guidelines</button>`;
  document.body.append(btn, veil, drawer);
  const close = () => { drawer.hidden = true; veil.hidden = true; };
  btn.addEventListener("click", () => { drawer.hidden = !drawer.hidden; veil.hidden = drawer.hidden; });
  veil.addEventListener("click", close);
  drawer.addEventListener("click", e => {
    const m = e.target.closest("[data-menu]"); if (!m) return;
    close();
    if (m.dataset.menu === "challenges") showTab("challenges");
    else if (m.dataset.menu === "guidelines") showTab("guidelines");
    else if (window.openSiteSettings) window.openSiteSettings();
  });
}

// ---------- Players tab ----------
// Combines points from approved records with any bonus points an admin gave.
function buildPlayers() {
  const map = {};
  const get = name => {
    const k = String(name).trim().toLowerCase();
    return map[k] = map[k] || { name: String(name).trim(), points: 0, bonus: 0, records: [] };
  };
  state.records.forEach(r => {
    const lvl = levelById(r.levelId);
    if (!lvl) return;
    const pts = levelPoints(lvl.position, lvl.requirement, r.progress);
    const p = get(r.player);
    p.points += pts;
    p.records.push({ ...r, level: lvl, pts });
  });
  state.challengeRecords.forEach(r => {
    const lvl = state.challenges.find(c => c.id === r.levelId);
    if (!lvl) return;
    const pts = levelPoints(lvl.position, lvl.requirement, r.progress, chCfg);
    const p = get(r.player);
    p.points += pts;
    p.records.push({ ...r, level: { ...lvl, name: "Challenge: " + lvl.name }, pts, challenge: true });
  });
  state.players.forEach(pl => { const p = get(pl.name); p.name = pl.name; p.bonus = pl.bonus; });
  const arr = Object.values(map);
  arr.forEach(p => { p.total = p.points + p.bonus; });
  return arr.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}
function signed(n) { return (n >= 0 ? "+" : "-") + Math.abs(n).toFixed(2); }

function playerStats(p) {
  const lv = p.records.filter(r => !r.challenge), ch = p.records.filter(r => r.challenge);
  const beaten = r => r.progress >= 100;
  const done = lv.filter(beaten).sort((a, b) => a.level.position - b.level.position);
  return {
    levels: done.length, challenges: ch.filter(beaten).length,
    hardest: done.length ? done[0].level : null,
    chPoints: ch.reduce((n, r) => n + r.pts, 0), lvPoints: lv.reduce((n, r) => n + r.pts, 0)
  };
}
function playerCard(p, rank, st) {
  return `<div class="row">
    <div class="row-head">
      <span class="rank">#${rank}</span>
      <span class="title">${esc(p.name)}<br><span class="sub">${st.levels} level${st.levels === 1 ? "" : "s"} &middot; ${st.challenges} challenge${st.challenges === 1 ? "" : "s"}${st.hardest ? " &middot; hardest: " + esc(st.hardest.name) : ""}</span></span>
      <span class="pts">${p.total.toFixed(2)} pts</span>
    </div>
    <div class="details">
      <div class="pstats">
        <div><b>${st.lvPoints.toFixed(2)}</b><span>From levels</span></div>
        <div><b>${st.chPoints.toFixed(2)}</b><span>From challenges</span></div>
        ${p.bonus ? `<div><b>${signed(p.bonus)}</b><span>Bonus</span></div>` : ""}
        <div><b>${p.total.toFixed(2)}</b><span>Total</span></div>
      </div>
      <table><tr><th>Level</th><th>%</th><th>Points</th><th>Video</th></tr>
      ${p.records.slice().sort((a, b) => (a.challenge ? 1 : 0) - (b.challenge ? 1 : 0) || a.level.position - b.level.position).map(r =>
        `<tr><td>${r.challenge ? "" : "#" + r.level.position + " "}${esc(r.level.name)}${r.challenge ? " (#" + r.level.position + ")" : ""}</td><td>${esc(r.progress)}%</td><td>${r.pts > 0 ? r.pts.toFixed(2) : "-"}</td><td>${linkOrDash(r.video)}</td></tr>`).join("")}
      ${p.bonus ? `<tr><td>Bonus points</td><td></td><td>${signed(p.bonus)}</td><td></td></tr>` : ""}
      </table>
    </div>
  </div>`;
}
function renderPlayers() {
  const box = $("players");
  if (!$("pl-rows")) {
    box.innerHTML = `<h2>Leaderboard</h2>
      <div class="tools" style="padding-left:0;padding-right:0">
        <input type="search" id="pl-search" placeholder="Search players...">
        <select id="pl-sort">
          <option value="points">Most points</option>
          <option value="levels">Most levels beaten</option>
          <option value="challenges">Most challenges beaten</option>
          <option value="name">Name A-Z</option>
        </select>
      </div>
      <div id="pl-podium"></div><div id="pl-rows"></div>`;
  }
  const q = $("pl-search").value.trim().toLowerCase(), sort = $("pl-sort").value;
  const ranked = buildPlayers().map((p, i) => ({ p, rank: i + 1, st: playerStats(p) }));   // rank always = points rank
  let list = ranked.filter(x => !q || x.p.name.toLowerCase().includes(q));
  if (sort === "levels") list.sort((a, b) => b.st.levels - a.st.levels || a.rank - b.rank);
  else if (sort === "challenges") list.sort((a, b) => b.st.challenges - a.st.challenges || a.rank - b.rank);
  else if (sort === "name") list.sort((a, b) => a.p.name.localeCompare(b.p.name));
  const showPodium = !q && sort === "points" && ranked.length >= 3;
  $("pl-podium").innerHTML = showPodium ? `<div class="podium">${[1, 0, 2].map(i => {
    const x = ranked[i];
    return `<div class="pod pod${i + 1}"><span class="medal">${["🥇", "🥈", "🥉"][i]}</span><b>${esc(x.p.name)}</b>
      <span class="pp">${x.p.total.toFixed(2)} pts</span><span class="sub">${x.st.levels} levels &middot; ${x.st.challenges} challenges</span></div>`;
  }).join("")}</div>` : "";
  $("pl-rows").innerHTML = list.map(x => playerCard(x.p, x.rank, x.st)).join("") || `<p class="empty">${ranked.length ? "No players match that." : "No players yet."}</p>`;
}

// ---------- Submit tab ----------
function renderSubmit() {
  if (demo) {
    $("submit").innerHTML = `<p class="empty">Record submission turns on once you connect your database in <code>config.js</code>.</p>`;
    return;
  }
  const keep = $("sub-level") ? $("sub-level").value : "";
  $("submit").innerHTML = `
    <form class="card" id="submit-form">
      <p class="note">Beat a level? Send your record! An admin will check it before it shows up.</p>
      <label for="sub-level">Level</label>
      <select id="sub-level" required>
        <option value="">Choose a level...</option>
        ${state.levels.map(l => `<option value="${l.id}">#${l.position} ${esc(l.name)} (needs ${l.requirement}%)</option>`).join("")}
      </select>
      <label for="sub-player">Your player name</label>
      <input type="text" id="sub-player" maxlength="60" required>
      <label for="sub-progress">Your percent (1 to 100)</label>
      <input type="number" id="sub-progress" min="1" max="100" value="100" required>
      <label for="sub-video">Proof video link (YouTube, etc.)</label>
      <input type="url" id="sub-video" maxlength="255" placeholder="https://..." required>
      <label for="sub-note">Notes for the admins (optional)</label>
      <textarea id="sub-note" maxlength="500" rows="3"></textarea>
      <input type="text" id="sub-website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
      <button class="btn" type="submit">Send record</button>
    </form>`;
  if (keep) $("sub-level").value = keep;
}

async function submitRecord(form) {
  if ($("sub-website").value) return;                       // a bot filled the hidden box
  const levelId = Number($("sub-level").value);
  const lvl = levelById(levelId);
  const progress = parseInt($("sub-progress").value, 10);
  const video = safeUrl($("sub-video").value);
  const player = $("sub-player").value.trim();
  if (!lvl) return toast("Please choose a level.", true);
  if (!player) return toast("Please type your player name.", true);
  if (!(progress >= 1 && progress <= 100)) return toast("Percent must be between 1 and 100.", true);
  if (progress < lvl.requirement) return toast(`This level needs at least ${lvl.requirement}% to count.`, true);
  if (!video) return toast("Please paste a video link that starts with https://", true);
  const btn = form.querySelector("button");
  btn.disabled = true;
  const { error } = await db.from("records").insert({
    level_id: levelId, player, progress, video, note: $("sub-note").value.trim()
  });
  btn.disabled = false;
  if (error) return toast("Could not send: " + error.message, true);
  toast("Thanks! Your record was sent and is waiting for an admin to check it.");
  form.reset();
}

// ---------- Admin tab ----------
async function renderAdmin() {
  const box = $("admin");
  if (demo) {
    box.innerHTML = `<p class="empty">Admin turns on once you connect your database in <code>config.js</code>.</p>`;
    return;
  }
  if (!db) { box.innerHTML = `<p class="empty">The database tool didn't load. Check your internet and refresh.</p>`; return; }
  const { data: sess } = await db.auth.getSession();
  if (!sess.session) {
    box.innerHTML = `
      <form class="card" id="login-form">
        <p class="note">Admins only. Accounts are made in your Supabase dashboard.</p>
        <label for="login-email">Email</label>
        <input type="email" id="login-email" required autocomplete="username">
        <label for="login-pass">Password</label>
        <input type="password" id="login-pass" required autocomplete="current-password">
        <button class="btn" type="submit">Log in</button>
      </form>`;
    return;
  }
  const { data: ok } = await db.rpc("is_admin");
  if (!ok) {
    box.innerHTML = `<p class="empty">You're logged in, but this account isn't an admin yet.</p>
      <p style="text-align:center"><button class="btn gray" data-action="logout">Log out</button></p>`;
    return;
  }
  const { data: pending, error } = await db.from("records").select("*").eq("status", "pending").order("created_at");
  if (error) { box.innerHTML = `<p class="empty">Error: ${esc(error.message)}</p>`; return; }

  box.innerHTML = `
    <p style="text-align:right"><button class="btn small gray" data-action="logout">Log out</button></p>

    <h2>Waiting for review (${pending.length})</h2>
    ${pending.length ? pending.map(r => {
      const l = levelById(r.level_id);
      return `<div class="admin-line">
        <div class="grow"><b>${esc(r.player)}</b> got ${esc(r.progress)}% on <b>${l ? "#" + l.position + " " + esc(l.name) : "(deleted level)"}</b>
          ${linkOrDash(r.video)}${r.note ? `<br><span class="note">Note: ${esc(r.note)}</span>` : ""}</div>
        <button class="btn small" data-action="approve" data-id="${r.id}">Approve</button>
        <button class="btn small red" data-action="reject" data-id="${r.id}">Reject</button>
      </div>`; }).join("") : `<p class="note">Nothing waiting. 🎉</p>`}

    <h2>Levels (top = #1)</h2>
    ${state.levels.map((l, i) => `<div class="admin-line">
        <span class="rank">#${l.position}</span>
        <span class="grow">${esc(l.name)}</span>
        <button class="btn small gray" data-action="lvl-up" data-id="${l.id}" ${i === 0 ? "disabled" : ""}>↑</button>
        <button class="btn small gray" data-action="lvl-down" data-id="${l.id}" ${i === state.levels.length - 1 ? "disabled" : ""}>↓</button>
        <button class="btn small" data-action="lvl-edit" data-id="${l.id}">Edit</button>
        <button class="btn small red" data-action="lvl-del" data-id="${l.id}">Delete</button>
      </div>`).join("") || `<p class="note">No levels yet. Add your first one below.</p>`}

    <form class="card" id="level-form">
      <h2 id="lvl-form-title" style="margin-top:0">Add a level</h2>
      <input type="hidden" id="lvl-id">
      <label for="lvl-name">Level name</label><input type="text" id="lvl-name" maxlength="120" required>
      <label for="lvl-creator">Creator(s)</label><input type="text" id="lvl-creator" maxlength="160">
      <label for="lvl-verifier">Verifier</label><input type="text" id="lvl-verifier" maxlength="120">
      <label for="lvl-video">Verification video link</label><input type="url" id="lvl-video" maxlength="255" placeholder="https://...">
      <label for="lvl-game">In-game level ID</label><input type="text" id="lvl-game" maxlength="32">
      <label for="lvl-req">Percent needed to count (usually 100)</label><input type="number" id="lvl-req" min="1" max="100" value="100" required>
      <label for="lvl-pos">Rank (leave empty to put it at the bottom)</label><input type="number" id="lvl-pos" min="1">
      <button class="btn" type="submit">Save level</button>
      <button class="btn gray" type="button" data-action="lvl-clear">Clear form</button>
    </form>

    <h2>Players (${buildPlayers().length})</h2>
    ${state.playersMissing ? `<p class="note">To add players and bonus points, run <b>upgrade-players.sql</b> in Supabase once, then refresh.</p>` : ""}
    ${buildPlayers().map(p => `<div class="admin-line">
        <span class="grow"><b>${esc(p.name)}</b><br><span class="note">${p.points.toFixed(2)} from records ${signed(p.bonus)} bonus = <b>${p.total.toFixed(2)} total</b></span></span>
        <button class="btn small" data-action="ply-edit" data-name="${esc(p.name)}" data-total="${p.total.toFixed(2)}" data-records="${p.points.toFixed(2)}">Edit</button>
        <button class="btn small red" data-action="ply-del" data-name="${esc(p.name)}">Delete</button>
      </div>`).join("") || `<p class="note">No players yet. Add one below.</p>`}

    <form class="card" id="player-form">
      <h2 id="ply-form-title" style="margin-top:0">Add a player</h2>
      <input type="hidden" id="ply-old">
      <label for="ply-name">Player name</label><input type="text" id="ply-name" maxlength="60" required>
      <label for="ply-total">Total points</label><input type="number" id="ply-total" step="any" value="0">
      <p class="note" id="ply-hint">Type the total you want this player to have. The site works out the difference from their records for you.</p>
      <button class="btn" type="submit">Save player</button>
      <button class="btn gray" type="button" data-action="ply-clear">Clear form</button>
    </form>

    <h2>Approved records (${state.records.length})</h2>
    ${state.records.map(r => {
      const l = levelById(r.levelId);
      return `<div class="admin-line">
        <div class="grow">${esc(r.player)} — ${esc(r.progress)}% on ${l ? esc(l.name) : "?"} ${linkOrDash(r.video)}</div>
        <button class="btn small red" data-action="del-record" data-id="${r.id}">Delete</button>
      </div>`; }).join("") || `<p class="note">None yet.</p>`}`;
}

// Write the whole level order (and any edits) to the database in one go.
async function writeOrder(list) {
  const rows = list.map((l, i) => ({
    id: l.id, position: i + 1, name: l.name, creator: l.creator, verifier: l.verifier,
    video: l.video, game_id: l.gameId, requirement: l.requirement
  }));
  const { error } = await db.from("levels").upsert(rows);
  if (error) throw error;
}

async function refreshAll() {
  await loadData();
  renderLevels(); renderGrinds(); renderChallenges(); renderRoulette(); renderPlayers(); renderSubmit();
  if (!$("admin").hidden) await renderAdmin();
}

async function run(fn, okText) {
  try { await fn(); await refreshAll(); if (okText) toast(okText); }
  catch (e) { toast("Something went wrong: " + (e.message || e), true); }
}

async function saveLevel() {
  const f = {
    name: $("lvl-name").value.trim(), creator: $("lvl-creator").value.trim(),
    verifier: $("lvl-verifier").value.trim(), video: safeUrl($("lvl-video").value),
    gameId: $("lvl-game").value.trim(), requirement: parseInt($("lvl-req").value, 10) || 100
  };
  if ($("lvl-video").value.trim() && !f.video) return toast("The video link must start with https://", true);
  const id = $("lvl-id").value ? Number($("lvl-id").value) : null;
  const wanted = parseInt($("lvl-pos").value, 10);
  await run(async () => {
    let list = state.levels.map(l => ({ ...l }));
    if (id) {
      const mine = list.find(l => l.id === id);
      Object.assign(mine, f);
      list = list.filter(l => l.id !== id);
      list.splice(Math.min(Math.max((wanted || mine.position) - 1, 0), list.length), 0, mine);
    } else {
      const { data, error } = await db.from("levels").insert({
        position: list.length + 1, name: f.name, creator: f.creator, verifier: f.verifier,
        video: f.video, game_id: f.gameId, requirement: f.requirement
      }).select().single();
      if (error) throw error;
      const mine = { ...f, id: data.id };
      list.splice(Math.min(Math.max((wanted || list.length + 1) - 1, 0), list.length), 0, mine);
    }
    await writeOrder(list);
  }, "Level saved.");
}

async function savePlayer() {
  const name = $("ply-name").value.trim();
  const total = Number($("ply-total").value);
  if (!name) return toast("Please type a player name.", true);
  if (!Number.isFinite(total)) return toast("Please type the total points as a number.", true);
  // Their record points are automatic; whatever is missing (or extra) is saved as bonus.
  const key = ($("ply-old").value || name).trim().toLowerCase();
  const mine = buildPlayers().find(p => p.name.trim().toLowerCase() === key);
  const bonus = Math.round((total - (mine ? mine.points : 0)) * 10000) / 10000;
  await run(async () => {
    const { error } = await db.rpc("save_player", { p_old: $("ply-old").value || null, p_new: name, p_bonus: bonus });
    if (error) throw error;
  }, "Player saved.");
}

// ---------- Clicks and forms ----------
document.addEventListener("click", e => {
  // Chess squares are created dynamically, so handle them through delegation.
  const chessSquare = e.target.closest(".chess-square");
  if (chessSquare) {
    chessClick(chessSquare.dataset.square);
    return;
  }
  const head = e.target.closest(".row-head");
  if (head) { head.parentElement.classList.toggle("open"); return; }
  const b = e.target.closest("[data-action]");
  if (!b) return;
  const action = b.dataset.action, id = Number(b.dataset.id);
  if (action === "chess-new") { startChess(); return; }
  if (action === "rl-spin") { spinRoulette(); return; }
  if (action === "copy-gid") {
    try { navigator.clipboard.writeText(b.dataset.gid).catch(() => {}); } catch (er) {}
    b.textContent = "Copied!"; setTimeout(() => { b.textContent = "Copy"; }, 1500); return;
  }
  const idx = state.levels.findIndex(l => l.id === id);

  if (action === "logout") run(async () => { await db.auth.signOut(); }, "Logged out.");
  else if (action === "approve" || action === "reject")
    run(async () => {
      const { error } = await db.from("records").update({ status: action === "approve" ? "approved" : "rejected" }).eq("id", id);
      if (error) throw error;
    }, action === "approve" ? "Record approved." : "Record rejected.");
  else if (action === "del-record") {
    if (confirm("Delete this record for good?")) run(async () => {
      const { error } = await db.from("records").delete().eq("id", id);
      if (error) throw error;
    }, "Record deleted.");
  }
  else if (action === "lvl-up" || action === "lvl-down") {
    const j = action === "lvl-up" ? idx - 1 : idx + 1;
    if (idx < 0 || j < 0 || j >= state.levels.length) return;
    const list = state.levels.map(l => ({ ...l }));
    [list[idx], list[j]] = [list[j], list[idx]];
    run(() => writeOrder(list));
  }
  else if (action === "lvl-edit") {
    const l = state.levels[idx]; if (!l) return;
    $("lvl-form-title").textContent = "Edit level";
    $("lvl-id").value = l.id; $("lvl-name").value = l.name; $("lvl-creator").value = l.creator;
    $("lvl-verifier").value = l.verifier; $("lvl-video").value = l.video; $("lvl-game").value = l.gameId;
    $("lvl-req").value = l.requirement; $("lvl-pos").value = l.position;
    $("level-form").scrollIntoView({ behavior: "smooth" });
  }
  else if (action === "ply-edit") {
    $("ply-form-title").textContent = "Edit player";
    $("ply-old").value = b.dataset.name; $("ply-name").value = b.dataset.name; $("ply-total").value = b.dataset.total;
    $("ply-hint").textContent = "Right now " + b.dataset.records + " of their points come from records. Change the total and save.";
    $("player-form").scrollIntoView({ behavior: "smooth" });
  }
  else if (action === "ply-clear") { $("player-form").reset(); $("ply-old").value = ""; $("ply-form-title").textContent = "Add a player"; $("ply-hint").textContent = ""; }
  else if (action === "ply-del") {
    if (confirm("Delete " + b.dataset.name + " AND all of their records for good?")) run(async () => {
      const { error } = await db.rpc("delete_player", { p_name: b.dataset.name });
      if (error) throw error;
    }, "Player deleted.");
  }
  else if (action === "lvl-clear") { $("level-form").reset(); $("lvl-id").value = ""; $("lvl-form-title").textContent = "Add a level"; }
  else if (action === "lvl-del") {
    if (confirm("Delete this level AND all its records for good?")) run(async () => {
      const { error } = await db.from("levels").delete().eq("id", id);
      if (error) throw error;
      await writeOrder(state.levels.filter(l => l.id !== id).map(l => ({ ...l })));
    }, "Level deleted.");
  }
});

document.addEventListener("submit", async e => {
  e.preventDefault();
  if (e.target.id === "submit-form") submitRecord(e.target);
  else if (e.target.id === "level-form") saveLevel();
  else if (e.target.id === "player-form") savePlayer();
  else if (e.target.id === "login-form") {
    const { error } = await db.auth.signInWithPassword({ email: $("login-email").value.trim(), password: $("login-pass").value });
    if (error) toast("Login failed: " + error.message, true); else renderAdmin();
  }
});

document.addEventListener("change", e => {
  if (e.target.id === "pl-sort") renderPlayers();
  else if (e.target.id === "lv-list" || e.target.id === "lv-sort") renderLevels();
});
document.addEventListener("input", e => {
  if (e.target.id === "rl-from" || e.target.id === "rl-to") roulette.touched = true;
  if (e.target.id === "search") renderLevels();
  else if (e.target.id === "ch-search") renderChallenges();
  else if (e.target.id === "pl-search" || e.target.id === "pl-sort") renderPlayers();
  else if (e.target.id === "grind-search" || e.target.id === "grind-sort") renderGrinds();
});

document.querySelectorAll("nav button[data-tab]").forEach(btn => btn.addEventListener("click", () => showTab(btn.dataset.tab)));
setupMenu();
const miniToggle = $("mini-games-toggle"), miniMenu = $("mini-games-menu");
miniToggle.addEventListener("click", () => {
  miniMenu.hidden = !miniMenu.hidden;
  miniToggle.setAttribute("aria-expanded", String(!miniMenu.hidden));
});
miniMenu.addEventListener("click", e => {
  const choice=e.target.closest("[data-tab]");
  if(!choice)return;
  showTab(choice.dataset.tab);
  miniMenu.hidden=true;
  miniToggle.setAttribute("aria-expanded","false");
});

// ---------- Start ----------
document.title = SITE.name;
$("site-name").textContent = SITE.name;
$("site-tagline").textContent = SITE.tagline + (demo ? "  (demo mode)" : "");
$("levels").innerHTML = `<div id="level-toolbar"></div><div id="level-rows"><p class="empty">Loading...</p></div>`;
refreshAll().catch(err => {
  $("level-rows").innerHTML = `<p class="empty">Couldn't load data: ${esc(err.message || err)}</p>`;
});
