// Sternstich – Netzwerk (PeerJS, Host ist maßgeblich) + Oberfläche
(function () {
  'use strict';
  const E = window.Engine;
  const PREFIX = 'sternstich-v1-';
  const MAX_PLAYERS = 6;
  const SUIT = {
    rot:   { name: 'Rot',  sym: '♥' },
    blau:  { name: 'Blau', sym: '♠' },
    gruen: { name: 'Grün', sym: '♣' },
    gelb:  { name: 'Gelb', sym: '♦' },
  };
  const BOT_NAMES = ['Robo Rita', 'Bot Bernd', 'Kalkulator Karl', 'Chip Charlotte', 'Byte Bruno'];

  const S = {
    mode: null,           // 'host' | 'client'
    peer: null,
    conn: null,           // Client: Verbindung zum Host
    code: null,
    name: localStorage.getItem('ss-name') || '',
    token: localStorage.getItem('ss-token') || Math.random().toString(36).slice(2) + Date.now().toString(36),
    // nur Host:
    seats: [],            // {name, token, bot, connected, conn}
    options: { noEvenBids: false, blindFirst: true },
    game: null,
    timers: { bot: null, advance: null },
    // alle:
    view: null,
    showScores: false,
    status: '',
    error: '',
    reconnectTries: 0,
  };
  localStorage.setItem('ss-token', S.token);

  const $app = document.getElementById('app');
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // ================= HOST =================
  function randomCode() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 5; i++) s += abc[Math.floor(Math.random() * abc.length)];
    return s;
  }

  function hostCreate() {
    S.mode = 'host';
    S.code = randomCode();
    S.status = 'Raum wird erstellt…';
    render();
    const peer = new Peer(PREFIX + S.code);
    S.peer = peer;
    peer.on('open', () => {
      S.seats = [{ name: S.name, token: S.token, bot: false, connected: true, conn: null }];
      S.status = '';
      location.hash = S.code;
      hostBroadcast();
    });
    peer.on('connection', conn => {
      conn.on('data', m => hostOnMessage(conn, m));
      conn.on('close', () => hostOnClose(conn));
      conn.on('error', () => hostOnClose(conn));
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
    peer.on('error', err => {
      if (err.type === 'unavailable-id') { peer.destroy(); hostCreate(); return; }
      if (err.type === 'peer-unavailable') return;
      showError('Netzwerkfehler: ' + err.type);
    });
  }

  function seatOf(conn) { return S.seats.findIndex(s => s.conn === conn); }

  function hostOnClose(conn) {
    const i = seatOf(conn);
    if (i < 0) return;
    S.seats[i].connected = false;
    S.seats[i].conn = null;
    if (!S.game) S.seats.splice(i, 1); // in der Lobby einfach entfernen
    hostBroadcast();
  }

  function hostOnMessage(conn, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') {
      const name = String(m.name || '').trim().slice(0, 16) || 'Spieler';
      let i = S.seats.findIndex(s => !s.bot && s.token === m.token && s !== S.seats[0]);
      if (i < 0 && S.game) i = S.seats.findIndex((s, k) => k > 0 && !s.bot && !s.connected && s.name.toLowerCase() === name.toLowerCase());
      if (i >= 0) {
        const seat = S.seats[i];
        if (seat.conn && seat.conn !== conn) { try { seat.conn.close(); } catch (e) { /* ignore */ } }
        seat.conn = conn; seat.connected = true; seat.token = m.token;
        if (!S.game) seat.name = name;
      } else if (S.game) {
        conn.send({ t: 'error', msg: 'Das Spiel läuft bereits.' });
        setTimeout(() => conn.close(), 500);
        return;
      } else if (S.seats.length >= MAX_PLAYERS) {
        conn.send({ t: 'error', msg: 'Der Raum ist voll (max. 6 Spieler).' });
        setTimeout(() => conn.close(), 500);
        return;
      } else {
        S.seats.push({ name: uniqueName(name), token: m.token, bot: false, connected: true, conn });
      }
      hostBroadcast();
      return;
    }
    if (m.t === 'act') {
      const i = seatOf(conn);
      if (i < 0) return;
      hostAct(i, m.a, conn);
    }
  }

  function uniqueName(name) {
    let n = name, k = 2;
    while (S.seats.some(s => s.name.toLowerCase() === n.toLowerCase())) n = name + ' ' + k++;
    return n;
  }

  function hostAct(seat, a, conn) {
    if (!S.game) return;
    if (a && a.type === 'play' && a.card === '__blind' && E.isBlind(S.game) && S.game.hands[seat]) {
      a = { type: 'play', card: (S.game.hands[seat][0] || {}).id };
    }
    const err = E.act(S.game, seat, a);
    if (err) {
      if (conn) conn.send({ t: 'toast', msg: err }); else toast(err);
      return;
    }
    afterChange();
  }

  function afterChange() {
    hostBroadcast();
    const g = S.game;
    if (!g) return;
    if (g.phase === 'trickdone' && !S.timers.advance) {
      S.timers.advance = setTimeout(() => {
        S.timers.advance = null;
        E.advance(S.game);
        afterChange();
      }, 1800);
    }
    if (['trump', 'bidding', 'play'].includes(g.phase) && S.seats[g.turn] && S.seats[g.turn].bot && !S.timers.bot) {
      S.timers.bot = setTimeout(() => {
        S.timers.bot = null;
        const gg = S.game;
        if (!gg || !S.seats[gg.turn] || !S.seats[gg.turn].bot) return;
        const a = E.botAction(gg, gg.turn);
        if (a && !E.act(gg, gg.turn, a)) afterChange();
      }, 700 + Math.random() * 500);
    }
  }

  function buildView(seat) {
    const g = S.game;
    const v = {
      code: S.code,
      mySeat: seat,
      isHost: seat === 0,
      seats: S.seats.map(s => ({ name: s.name, bot: s.bot, connected: s.connected })),
      options: S.options,
      game: null,
    };
    if (g) {
      v.game = {
        phase: g.phase, round: g.round, totalRounds: g.totalRounds, dealer: g.dealer,
        trumpCard: g.trumpCard, trumpSuit: g.trumpSuit, bids: g.bids, tricks: g.tricks,
        scores: g.scores, history: g.history, trick: g.trick, lastTrick: g.lastTrick,
        trickWinner: g.trickWinner, turn: g.turn, leader: g.leader, names: g.names,
        handCounts: g.hands.map(h => h.length),
        blind: E.isBlind(g),
        // Blindrunde: eigene Karte verdeckt (nicht übertragen!), die der anderen offen
        hand: E.isBlind(g) ? (g.hands[seat] || []).map(() => ({ id: '__blind', hidden: true })) : (g.hands[seat] || []),
        visibleHands: E.isBlind(g) ? g.hands.map((h, i) => i === seat ? null : h) : null,
        legal: g.phase === 'play' && g.turn === seat ? (E.isBlind(g) ? ['__blind'] : E.legalCards(g.hands[seat], g.trick).map(c => c.id)) : [],
        forbidden: g.turn === seat ? E.forbiddenBid(g, seat) : -1,
        options: g.options,
      };
    }
    return v;
  }

  function hostBroadcast() {
    S.seats.forEach((s, i) => {
      if (i > 0 && s.conn && s.connected) {
        try { s.conn.send({ t: 'view', v: buildView(i) }); } catch (e) { /* ignore */ }
      }
    });
    S.view = buildView(0);
    render();
  }

  function hostStart() {
    if (S.seats.length < 3) { toast('Mindestens 3 Spieler nötig – füge Computergegner hinzu.'); return; }
    S.game = E.createGame(S.seats.map(s => s.name), S.options);
    E.startRound(S.game);
    afterChange();
  }

  function hostLocalAction(a) {
    switch (a.type) {
      case 'addBot': {
        if (S.seats.length >= MAX_PLAYERS || S.game) return;
        const name = uniqueName(BOT_NAMES.find(n => !S.seats.some(s => s.name === n)) || 'Bot');
        S.seats.push({ name, token: null, bot: true, connected: true, conn: null });
        break;
      }
      case 'kick': {
        if (S.game || a.i <= 0) return;
        const s = S.seats[a.i];
        if (!s) return;
        if (s.conn) { try { s.conn.send({ t: 'error', msg: 'Du wurdest vom Host entfernt.' }); } catch (e) { /* ignore */ } setTimeout(() => s.conn.close(), 300); }
        S.seats.splice(a.i, 1);
        break;
      }
      case 'option':
        if (!S.game) S.options[a.key] = !S.options[a.key];
        break;
      case 'start':
        hostStart(); return;
      case 'nextRound':
        if (S.game && S.game.phase === 'roundend') { E.startRound(S.game); afterChange(); }
        return;
      case 'toLobby':
        if (S.game && S.game.phase === 'gameover') {
          S.game = null;
          S.seats = S.seats.filter(s => s.bot || s.connected);
        }
        break;
      default:
        hostAct(0, a, null);
        return;
    }
    hostBroadcast();
  }

  // ================= CLIENT =================
  function clientJoin(code) {
    S.mode = 'client';
    S.code = code;
    S.status = 'Verbinde mit Raum ' + code + '…';
    render();
    if (!S.peer || S.peer.destroyed) {
      S.peer = new Peer();
      S.peer.on('open', () => clientConnect());
      S.peer.on('error', err => {
        if (err.type === 'peer-unavailable') {
          if (S.view) scheduleReconnect();
          else showError('Raum „' + S.code + '“ nicht gefunden. Code prüfen – und der Host muss die Seite offen haben.');
        } else if (!S.view) showError('Netzwerkfehler: ' + err.type);
      });
      S.peer.on('disconnected', () => { try { S.peer.reconnect(); } catch (e) { /* ignore */ } });
    } else clientConnect();
  }

  function clientConnect() {
    const conn = S.peer.connect(PREFIX + S.code, { reliable: true });
    S.conn = conn;
    conn.on('open', () => {
      S.reconnectTries = 0;
      conn.send({ t: 'join', name: S.name, token: S.token });
      location.hash = S.code;
      sessionStorage.setItem('ss-room', S.code);
    });
    conn.on('data', m => {
      if (!m) return;
      if (m.t === 'view') { S.view = m.v; S.status = ''; render(); }
      else if (m.t === 'toast') toast(m.msg);
      else if (m.t === 'error') { S.view = null; sessionStorage.removeItem('ss-room'); showError(m.msg); S.mode = null; try { S.peer.destroy(); } catch (e) { /* ignore */ } }
    });
    conn.on('close', () => { if (S.mode === 'client' && S.conn === conn) scheduleReconnect(); });
  }

  function scheduleReconnect() {
    if (S.mode !== 'client') return;
    if (S.reconnectTries++ > 20) { showError('Verbindung zum Host verloren.'); S.mode = null; S.view = null; return; }
    S.status = 'Verbindung unterbrochen – verbinde neu…';
    render();
    setTimeout(() => { if (S.mode === 'client') clientConnect(); }, 2500);
  }

  // ================= gemeinsame Aktionen =================
  function send(a) {
    if (S.mode === 'host') hostLocalAction(a);
    else if (S.conn && S.conn.open) S.conn.send({ t: 'act', a });
    else toast('Keine Verbindung');
  }

  function showError(msg) {
    S.error = msg;
    S.status = '';
    render();
  }

  let toastTimer = null;
  function toast(msg) {
    let el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // ================= RENDER =================
  // ---------- Kartengrafiken (eigene SVGs) ----------
  const SVG_WIZARD = `<svg class="art" viewBox="0 0 64 72" aria-hidden="true">
    <circle cx="32" cy="38" r="26" fill="rgba(140,110,255,.25)"/>
    <path d="M29 4 C33 12 38 24 46 50 L18 50 C24 30 26 16 22 10 C25 9 27 7 29 4 Z" fill="#5a33c9" stroke="#f6d36b" stroke-width="2" stroke-linejoin="round"/>
    <path d="M21 42 L43 42 L45 49 L19 49 Z" fill="#f6d36b"/>
    <ellipse cx="32" cy="51" rx="26" ry="6" fill="#3d1f99" stroke="#f6d36b" stroke-width="2"/>
    <path d="M32 22 l1.8 3.8 4.2.5-3.1 2.9.8 4.1-3.7-2-3.7 2 .8-4.1-3.1-2.9 4.2-.5z" fill="#ffe58a"/>
    <circle cx="27" cy="35" r="1.6" fill="#ffe58a"/><circle cx="38" cy="33" r="1.2" fill="#ffe58a"/>
    <path d="M50 58 L60 66" stroke="#c48a3a" stroke-width="3" stroke-linecap="round"/>
    <path d="M48 56 l1.2-3 1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2z" fill="#fff7c2"/>
    <circle cx="10" cy="14" r="1.3" fill="#fff"/><circle cx="54" cy="10" r="1.6" fill="#fff"/><circle cx="8" cy="62" r="1.1" fill="#fff"/>
  </svg>`;
  const SVG_CLOWN = `<svg class="art" viewBox="0 0 64 72" aria-hidden="true">
    <circle cx="13" cy="36" r="8" fill="#ff7a1a"/><circle cx="51" cy="36" r="8" fill="#ff7a1a"/>
    <circle cx="10" cy="44" r="6" fill="#ff9a3c"/><circle cx="54" cy="44" r="6" fill="#ff9a3c"/>
    <circle cx="32" cy="40" r="19" fill="#fff5e6" stroke="#222" stroke-width="1.5"/>
    <path d="M20 22 L32 2 L44 22 Z" fill="#1fb5a8" stroke="#222" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="26" cy="14" r="2" fill="#ffd23f"/><circle cx="36" cy="16" r="2" fill="#e8384f"/>
    <circle cx="32" cy="3" r="4" fill="#e8384f" stroke="#222" stroke-width="1.2"/>
    <path d="M22 32 l3 3 M25 32 l-3 3" stroke="#222" stroke-width="2" stroke-linecap="round"/>
    <path d="M39 32 l3 3 M42 32 l-3 3" stroke="#222" stroke-width="2" stroke-linecap="round"/>
    <path d="M20 45 Q32 60 44 45 Q32 52 20 45 Z" fill="#e8384f" stroke="#222" stroke-width="1.2"/>
    <circle cx="32" cy="41" r="5" fill="#ff2d44" stroke="#222" stroke-width="1.2"/>
    <circle cx="30.5" cy="39.5" r="1.4" fill="#fff" opacity=".8"/>
    <path d="M26 58 L32 64 L38 58 L32 61 Z" fill="#1fb5a8" stroke="#222" stroke-width="1"/>
  </svg>`;

  function cardHTML(c, opts) {
    opts = opts || {};
    const cls = ['card'];
    let corner, center;
    if (c.s === 'S') {
      cls.push('s-wizard'); corner = '<b>M</b>';
      center = SVG_WIZARD + '<span class="lbl">Magier</span>';
    } else if (c.s === 'N') {
      cls.push('s-clown'); corner = '<b>C</b>';
      center = SVG_CLOWN + '<span class="lbl">Clown</span>';
    } else {
      const sym = SUIT[c.s].sym;
      cls.push('s-' + c.s);
      corner = `<b>${c.v}</b><i>${sym}</i>`;
      center = `<span class="watermark">${sym}</span><span class="medal"><span class="num">${c.v}</span><span class="sym">${sym}</span></span>`;
    }
    if (opts.cls) cls.push(opts.cls);
    if (opts.trump) cls.push('is-trump');
    const attrs = opts.action ? ` data-act="play" data-id="${c.id}"` : '';
    return `<div class="${cls.join(' ')}"${attrs}><span class="shine"></span><span class="corner tl">${corner}</span><div class="face">${center}</div><span class="corner br">${corner}</span></div>`;
  }

  function cardBackHTML(opts) {
    opts = opts || {};
    const attrs = opts.action ? ' data-act="play" data-id="__blind"' : '';
    return `<div class="card back ${opts.cls || ''}"${attrs}><span class="shine"></span><span class="emblem">?</span></div>`;
  }

  function sortHand(hand, trump) {
    const order = c => c.s === 'S' ? 0 : c.s === 'N' ? 9 : c.s === trump ? 1 : 2 + E.SUITS.indexOf(c.s);
    return hand.slice().sort((a, b) => order(a) - order(b) || b.v - a.v);
  }

  function render() {
    const scroll = window.scrollY;
    if (S.error) { $app.innerHTML = startScreen(); }
    else if (!S.view) $app.innerHTML = S.mode ? `<div class="center-box"><div class="spinner"></div><p>${esc(S.status)}</p><button class="btn ghost" data-act="cancel">Abbrechen</button></div>` : startScreen();
    else if (!S.view.game) $app.innerHTML = lobbyScreen(S.view);
    else $app.innerHTML = gameScreen(S.view);
    window.scrollTo(0, scroll);
  }

  function startScreen() {
    const hashCode = (location.hash || '').replace('#', '').toUpperCase().slice(0, 5);
    return `
    <div class="center-box start">
      <h1 class="logo">★ Sternstich</h1>
      <p class="tagline">Sag voraus, wie viele Stiche du holst – online mit bis zu 6 Spielern.</p>
      ${S.error ? `<div class="error">${esc(S.error)}</div>` : ''}
      <label>Dein Name<input id="name" maxlength="16" value="${esc(S.name)}" placeholder="z. B. Julia" autocomplete="off"></label>
      <div class="split">
        <div class="panel">
          <h3>Neues Spiel</h3>
          <p class="muted">Du bist Host. Lass diesen Tab während des Spiels offen.</p>
          <button class="btn primary" data-act="create">Raum erstellen</button>
        </div>
        <div class="panel">
          <h3>Beitreten</h3>
          <input id="code" maxlength="5" placeholder="CODE" value="${esc(hashCode)}" autocomplete="off" class="code-input">
          <button class="btn" data-act="join">Beitreten</button>
        </div>
      </div>
      <details class="rules"><summary>Spielregeln</summary>${rulesHTML()}</details>
    </div>`;
  }

  function rulesHTML() {
    return `
      <p><b>Karten:</b> 4 Farben (♥ ♠ ♣ ♦) mit Werten 1–13, dazu 4 <b>Magier 🧙</b> und 4 <b>Clowns 🤡</b> – zusammen 60 Karten.</p>
      <p><b>Runden:</b> In Runde 1 bekommt jeder 1 Karte, in Runde 2 zwei Karten usw. Gespielt werden 60 ÷ Spielerzahl Runden.</p>
      <p><b>Blindrunde:</b> In Runde 1 siehst du nur die Karten der anderen – deine eigene bleibt verdeckt, bis du sie spielst.</p>
      <p><b>Trumpf:</b> Die nächste Karte vom Stapel bestimmt Trumpf. Magier → der Geber wählt Trumpf. Clown oder kein Stapel mehr → kein Trumpf.</p>
      <p><b>Ansage:</b> Jeder sagt reihum an, wie viele Stiche er machen wird.</p>
      <p><b>Stechen:</b> Die erste ausgespielte Farbe muss bedient werden. Magier und Clown dürfen immer gespielt werden. Wird ein Magier ausgespielt, ist die Farbe frei. Der <b>erste Magier</b> gewinnt den Stich, sonst der höchste Trumpf, sonst die höchste Karte der ausgespielten Farbe. Der Clown verliert immer (außer es liegen nur Clowns – dann gewinnt der erste).</p>
      <p><b>Punkte:</b> Ansage genau getroffen: 20 + 10 pro Stich. <b>Null-Ansage</b> getroffen: 10 × Rundennummer (Runde 1: 10, Runde 2: 20, …). Daneben: −10 pro Stich Abweichung.</p>`;
  }

  function lobbyScreen(v) {
    const players = v.seats.map((s, i) => `
      <li>
        <span class="avatar">${s.bot ? '🤖' : esc(s.name[0] || '?').toUpperCase()}</span>
        <span class="pname">${esc(s.name)}${i === v.mySeat ? ' <em>(du)</em>' : ''}${i === 0 ? ' <span class="tag">Host</span>' : ''}</span>
        ${v.isHost && i > 0 ? `<button class="icon-btn" data-act="kick" data-i="${i}" title="Entfernen">✕</button>` : ''}
      </li>`).join('');
    const link = location.origin + location.pathname + '#' + v.code;
    return `
    <div class="center-box lobby">
      <h1 class="logo small">★ Sternstich</h1>
      <div class="room-code">Raumcode <b>${esc(v.code)}</b></div>
      <div class="share">
        <input readonly value="${esc(link)}" id="share-link">
        <button class="btn small" data-act="copy">Link kopieren</button>
      </div>
      <h3>Spieler (${v.seats.length}/${MAX_PLAYERS})</h3>
      <ul class="player-list">${players}</ul>
      ${v.isHost ? `
        <div class="row">
          <button class="btn ghost" data-act="addBot" ${v.seats.length >= MAX_PLAYERS ? 'disabled' : ''}>+ Computergegner</button>
        </div>
        <label class="check"><input type="checkbox" data-act="option" data-key="blindFirst" ${v.options.blindFirst ? 'checked' : ''}> Runde 1 blind (eigene Karte verdeckt, die der anderen sichtbar)</label>
        <label class="check"><input type="checkbox" data-act="option" data-key="noEvenBids" ${v.options.noEvenBids ? 'checked' : ''}> Ansagen dürfen in Summe nicht aufgehen</label>
        <button class="btn primary big" data-act="start" ${v.seats.length < 3 ? 'disabled' : ''}>Spiel starten</button>
        ${v.seats.length < 3 ? '<p class="muted">Mindestens 3 Spieler (Computergegner zählen mit).</p>' : ''}
      ` : `<p class="muted">Warte, bis der Host das Spiel startet…</p>`}
      ${S.status ? `<p class="muted">${esc(S.status)}</p>` : ''}
    </div>`;
  }

  function trumpLabel(g) {
    if (g.phase === 'trump') return '<span class="trump-info">Trumpf wird gewählt…</span>';
    if (!g.trumpSuit) return `<span class="trump-info">Kein Trumpf${g.trumpCard ? '' : ' (letzte Runde)'}</span>`;
    return `<span class="trump-info">Trumpf <span class="suit-pill s-${g.trumpSuit}">${SUIT[g.trumpSuit].sym} ${SUIT[g.trumpSuit].name}</span></span>`;
  }

  function gameScreen(v) {
    const g = v.game;
    const me = v.mySeat;
    const n = v.seats.length;
    const name = i => esc(v.seats[i].name);

    // Gegner (ab Spieler links von mir)
    const others = [];
    for (let k = 1; k < n; k++) others.push((me + k) % n);
    const seatBox = i => {
      const s = v.seats[i];
      const bid = g.bids[i];
      return `<div class="seat ${g.turn === i ? 'active' : ''} ${!s.connected ? 'offline' : ''} ${g.trickWinner === i ? 'winner' : ''}">
        <div class="seat-top"><span class="pname">${s.bot ? '🤖 ' : ''}${name(i)}</span>${g.dealer === i ? '<span class="tag">Geber</span>' : ''}${!s.connected ? '<span class="tag warn">offline</span>' : ''}</div>
        <div class="seat-stats">
          <span title="Ansage / Stiche">🎯 ${bid === null ? '–' : bid} · ✋ ${g.tricks[i]}</span>
          <span class="pts">${g.scores[i]} P</span>
        </div>
        ${g.visibleHands && g.visibleHands[i] && g.visibleHands[i].length
          ? `<div class="seat-visible">${g.visibleHands[i].map(c => cardHTML(c, { cls: 'small', trump: c.s === g.trumpSuit })).join('')}</div>`
          : `<div class="mini-cards">${'<i></i>'.repeat(Math.min(g.handCounts[i], 20))}</div>`}
      </div>`;
    };

    // Stich in der Mitte
    let trickCards = g.trick;
    let trickWinner = g.trickWinner;
    let trickFaded = false;
    if (!trickCards.length && g.lastTrick && g.phase === 'play') { trickCards = g.lastTrick.cards; trickWinner = g.lastTrick.winner; trickFaded = true; }
    const winIdx = trickWinner;
    const trickHTML = trickCards.map(t => `
      <div class="played ${t.p === winIdx && (g.phase === 'trickdone') ? 'win' : ''}">
        ${cardHTML(t.card, { trump: t.card.s === g.trumpSuit })}
        <span class="who">${t.p === me ? 'Du' : name(t.p)}</span>
      </div>`).join('');

    // Status / Aktionen
    let action = '';
    const myTurn = g.turn === me;
    if (g.phase === 'trump') {
      action = myTurn
        ? `<p class="prompt">Ein Magier wurde aufgedeckt – du wählst die Trumpffarbe:</p><div class="btn-row">${E.SUITS.map(s => `<button class="btn suit-btn s-${s}" data-act="trump" data-suit="${s}">${SUIT[s].sym} ${SUIT[s].name}</button>`).join('')}</div>`
        : `<p class="prompt">${name(g.dealer)} wählt die Trumpffarbe…</p>`;
    } else if (g.phase === 'bidding') {
      if (myTurn) {
        let btns = '';
        for (let b = 0; b <= g.round; b++) btns += `<button class="btn bid-btn" data-act="bid" data-v="${b}" ${g.forbidden === b ? 'disabled title="nicht erlaubt"' : ''}>${b}</button>`;
        const sum = g.bids.reduce((a, b) => a + (b || 0), 0);
        action = `<p class="prompt">Wie viele Stiche machst du? <span class="muted">(bisher angesagt: ${sum} von ${g.round})</span></p><div class="btn-row">${btns}</div>`;
      } else action = `<p class="prompt">${name(g.turn)} sagt an…</p>`;
    } else if (g.phase === 'play') {
      action = myTurn ? `<p class="prompt hl">Du bist dran – spiel eine Karte!</p>` : `<p class="prompt">${name(g.turn)} ist am Zug…</p>`;
    } else if (g.phase === 'trickdone') {
      action = `<p class="prompt hl">${g.trickWinner === me ? 'Du gewinnst' : name(g.trickWinner) + ' gewinnt'} den Stich!</p>`;
    } else if (g.phase === 'roundend' || g.phase === 'gameover') {
      const h = g.history[g.history.length - 1];
      const rows = v.seats.map((s, i) => `<tr><td>${name(i)}</td><td>${h.bids[i]}</td><td>${h.tricks[i]}</td><td class="${h.delta[i] >= 0 ? 'pos' : 'neg'}">${h.delta[i] > 0 ? '+' : ''}${h.delta[i]}</td><td><b>${h.totals[i]}</b></td></tr>`).join('');
      if (g.phase === 'roundend') {
        action = `<div class="round-summary"><h3>Runde ${h.round} vorbei</h3>
          <table><tr><th></th><th>Ansage</th><th>Stiche</th><th>Runde</th><th>Gesamt</th></tr>${rows}</table>
          ${v.isHost ? '<button class="btn primary" data-act="nextRound">Nächste Runde</button>' : '<p class="muted">Warte auf den Host…</p>'}</div>`;
      } else {
        const ranking = v.seats.map((s, i) => ({ i, p: g.scores[i] })).sort((a, b) => b.p - a.p);
        const medals = ['🥇', '🥈', '🥉'];
        action = `<div class="round-summary"><h2>Spielende!</h2>
          <ol class="ranking">${ranking.map((r, k) => `<li>${medals[k] || (k + 1) + '.'} ${name(r.i)} <b>${r.p} P</b></li>`).join('')}</ol>
          ${v.isHost ? '<button class="btn primary" data-act="toLobby">Neue Partie</button>' : '<p class="muted">Der Host kann eine neue Partie starten.</p>'}</div>`;
      }
    }

    // Hand
    const hand = g.blind ? g.hand : sortHand(g.hand, g.trumpSuit);
    const legal = new Set(g.legal);
    const handHTML = hand.map(c => {
      if (c.hidden) return cardBackHTML({ action: legal.has(c.id), cls: g.phase === 'play' && myTurn ? 'legal' : '' });
      const playable = legal.has(c.id);
      return cardHTML(c, { action: playable, cls: g.phase === 'play' && myTurn ? (playable ? 'legal' : 'dim') : '', trump: c.s === g.trumpSuit });
    }).join('');

    return `
    <div class="game">
      <header class="topbar">
        <span class="round">Runde <b>${g.round}</b>/${g.totalRounds}</span>
        ${trumpLabel(g)}
        <span class="spacer"></span>
        <button class="btn small ghost" data-act="scores">Punkte</button>
        <span class="muted code">${esc(v.code)}</span>
      </header>
      ${S.status ? `<div class="banner">${esc(S.status)}</div>` : ''}
      <section class="opponents">${others.map(seatBox).join('')}</section>
      <section class="table">
        <div class="trump-card">${g.trumpCard ? cardHTML(g.trumpCard, { cls: 'small' }) : ''}<span class="muted">Trumpfkarte</span></div>
        <div class="trick ${trickFaded ? 'faded' : ''}">${trickHTML || '<span class="muted">Noch keine Karte gespielt</span>'}</div>
      </section>
      ${g.blind && g.hand.length ? '<div class="blind-hint">🙈 Blindrunde: Du siehst nur die Karten der anderen – deine eigene bleibt verdeckt!</div>' : ''}
      <section class="actions">${action}</section>
      <section class="me ${myTurn ? 'active' : ''}">
        <div class="me-stats">
          <b>${esc(v.seats[me].name)}</b>${g.dealer === me ? ' <span class="tag">Geber</span>' : ''}
          <span>🎯 Ansage: <b>${g.bids[me] === null ? '–' : g.bids[me]}</b></span>
          <span>✋ Stiche: <b>${g.tricks[me]}</b></span>
          <span>Punkte: <b>${g.scores[me]}</b></span>
        </div>
        <div class="hand">${handHTML || '<span class="muted">Keine Karten</span>'}</div>
      </section>
      ${S.showScores ? scoreModal(v) : ''}
    </div>`;
  }

  function scoreModal(v) {
    const g = v.game;
    const head = v.seats.map(s => `<th>${esc(s.name)}</th>`).join('');
    const rows = g.history.map(h => `<tr><td>${h.round}</td>${h.totals.map((t, i) =>
      `<td><b>${t}</b> <small class="${h.delta[i] >= 0 ? 'pos' : 'neg'}">${h.bids[i]}/${h.tricks[i]}</small></td>`).join('')}</tr>`).join('');
    return `<div class="modal" data-act="scores"><div class="modal-box" data-stop="1">
      <h3>Punktetabelle</h3>
      <div class="table-wrap"><table class="scores"><tr><th>R.</th>${head}</tr>${rows || `<tr><td colspan="${v.seats.length + 1}" class="muted">Noch keine Runde beendet</td></tr>`}</table></div>
      <p class="muted">Klein: Ansage/Stiche</p>
      <button class="btn" data-act="scores">Schließen</button>
    </div></div>`;
  }

  // ================= EVENTS =================
  function readName() {
    const el = document.getElementById('name');
    const n = el ? el.value.trim().slice(0, 16) : S.name;
    if (!n) { toast('Bitte gib einen Namen ein'); el && el.focus(); return null; }
    S.name = n;
    localStorage.setItem('ss-name', n);
    return n;
  }

  document.addEventListener('click', e => {
    const stop = e.target.closest('[data-stop]');
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (stop && el.classList.contains('modal')) return;
    const act = el.dataset.act;
    switch (act) {
      case 'create':
        if (!readName()) return;
        S.error = '';
        hostCreate();
        break;
      case 'join': {
        if (!readName()) return;
        const code = (document.getElementById('code').value || '').trim().toUpperCase();
        if (code.length !== 5) { toast('Der Code hat 5 Zeichen'); return; }
        S.error = '';
        clientJoin(code);
        break;
      }
      case 'cancel':
        try { S.peer && S.peer.destroy(); } catch (err) { /* ignore */ }
        sessionStorage.removeItem('ss-room');
        S.mode = null; S.peer = null; S.view = null; render();
        break;
      case 'copy': {
        const inp = document.getElementById('share-link');
        (navigator.clipboard ? navigator.clipboard.writeText(inp.value) : Promise.reject())
          .then(() => toast('Link kopiert!'))
          .catch(() => { inp.select(); document.execCommand('copy'); toast('Link kopiert!'); });
        break;
      }
      case 'scores':
        S.showScores = !S.showScores; render();
        break;
      case 'addBot': case 'start': case 'nextRound': case 'toLobby':
        send({ type: act });
        break;
      case 'kick':
        send({ type: 'kick', i: Number(el.dataset.i) });
        break;
      case 'option':
        send({ type: 'option', key: el.dataset.key });
        break;
      case 'trump':
        send({ type: 'trump', suit: el.dataset.suit });
        break;
      case 'bid':
        send({ type: 'bid', value: Number(el.dataset.v) });
        break;
      case 'play':
        el.classList.add('playing');
        send({ type: 'play', card: el.dataset.id });
        break;
    }
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.id === 'code') document.querySelector('[data-act="join"]').click();
    if (e.key === 'Escape' && S.showScores) { S.showScores = false; render(); }
  });

  window.addEventListener('beforeunload', e => {
    if (S.mode === 'host' && S.game && S.game.phase !== 'gameover') { e.preventDefault(); e.returnValue = ''; }
  });

  // Nach Neuladen automatisch wieder in denselben Raum (gleicher Tab, gleicher Code)
  const lastRoom = sessionStorage.getItem('ss-room');
  const hashRoom = (location.hash || '').replace('#', '').toUpperCase();
  if (lastRoom && lastRoom === hashRoom && S.name) clientJoin(lastRoom);
  else render();
})();
