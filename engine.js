// Sternstich – Spiellogik (läuft beim Host, ohne DOM)
(function (root) {
  'use strict';

  const SUITS = ['rot', 'blau', 'gruen', 'gelb'];
  const STAR = 'S'; // Magier: sticht alles (erster gespielter Magier gewinnt)
  const FOG = 'N';  // Clown: verliert immer (nur wenn alles Clowns sind, gewinnt der erste)

  function makeDeck() {
    const d = [];
    for (const s of SUITS) for (let v = 1; v <= 13; v++) d.push({ id: s + v, s, v });
    for (let i = 0; i < 4; i++) {
      d.push({ id: 'S' + i, s: STAR, v: 14 });
      d.push({ id: 'N' + i, s: FOG, v: 0 });
    }
    return d;
  }

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function createGame(names, options) {
    const n = names.length;
    return {
      phase: 'init',
      names: names.slice(),
      options: Object.assign({ noEvenBids: false, blindFirst: true }, options || {}),
      n,
      round: 0,
      totalRounds: Math.floor(60 / n),
      dealer: Math.floor(Math.random() * n) - 1,
      scores: Array(n).fill(0),
      history: [],
      hands: [], bids: [], tricks: [], trick: [],
      trumpCard: null, trumpSuit: null,
      turn: null, leader: null, lastTrick: null, trickWinner: null,
    };
  }

  function startRound(g) {
    g.round++;
    g.dealer = (g.dealer + 1 + g.n) % g.n;
    const deck = shuffle(makeDeck());
    g.hands = [];
    for (let p = 0; p < g.n; p++) g.hands.push(deck.splice(0, g.round));
    g.trumpCard = deck.length ? deck.shift() : null;
    g.bids = Array(g.n).fill(null);
    g.tricks = Array(g.n).fill(0);
    g.trick = [];
    g.lastTrick = null;
    g.trickWinner = null;
    g.turn = (g.dealer + 1) % g.n;
    if (!g.trumpCard || g.trumpCard.s === FOG) {
      g.trumpSuit = null; g.phase = 'bidding';
    } else if (g.trumpCard.s === STAR) {
      g.trumpSuit = null; g.phase = 'trump'; g.turn = g.dealer; // Geber wählt Trumpf
    } else {
      g.trumpSuit = g.trumpCard.s; g.phase = 'bidding';
    }
  }

  // Farbe, die bedient werden muss (null = frei)
  function leadSuit(trick) {
    for (const t of trick) {
      if (t.card.s === FOG) continue;
      if (t.card.s === STAR) return null;
      return t.card.s;
    }
    return null;
  }

  function legalCards(hand, trick) {
    const ls = leadSuit(trick);
    if (!ls || !hand.some(c => c.s === ls)) return hand.slice();
    return hand.filter(c => c.s === ls || c.s === STAR || c.s === FOG);
  }

  // Index im Stich, der gewinnt
  function trickWinnerIndex(trick, trumpSuit) {
    const star = trick.findIndex(t => t.card.s === STAR);
    if (star >= 0) return star;
    if (trick.every(t => t.card.s === FOG)) return 0;
    const ls = leadSuit(trick);
    let best = -1, bestScore = -1;
    trick.forEach((t, i) => {
      const c = t.card;
      let sc = -1;
      if (trumpSuit && c.s === trumpSuit) sc = 100 + c.v;
      else if (c.s === ls) sc = c.v;
      if (sc > bestScore) { bestScore = sc; best = i; }
    });
    return best;
  }

  function forbiddenBid(g, seat) {
    if (!g.options.noEvenBids || g.phase !== 'bidding') return -1;
    let sum = 0, count = 0;
    g.bids.forEach((b, i) => { if (i !== seat && b !== null) { sum += b; count++; } });
    if (count !== g.n - 1) return -1;
    const f = g.round - sum;
    return f >= 0 ? f : -1;
  }

  function act(g, seat, a) {
    if (!a || typeof a !== 'object') return 'Ungültige Aktion';
    if (a.type === 'trump') {
      if (g.phase !== 'trump' || seat !== g.dealer) return 'Du darfst gerade keinen Trumpf wählen';
      if (!SUITS.includes(a.suit)) return 'Ungültige Farbe';
      g.trumpSuit = a.suit;
      g.phase = 'bidding';
      g.turn = (g.dealer + 1) % g.n;
      return null;
    }
    if (a.type === 'bid') {
      if (g.phase !== 'bidding' || seat !== g.turn) return 'Du bist nicht dran';
      const b = Number(a.value);
      if (!Number.isInteger(b) || b < 0 || b > g.round) return 'Ungültige Ansage';
      if (forbiddenBid(g, seat) === b) return 'Diese Ansage ist nicht erlaubt (Summe darf nicht aufgehen)';
      g.bids[seat] = b;
      if (g.bids.every(x => x !== null)) {
        g.phase = 'play';
        g.leader = (g.dealer + 1) % g.n;
        g.turn = g.leader;
      } else {
        g.turn = (g.turn + 1) % g.n;
      }
      return null;
    }
    if (a.type === 'play') {
      if (g.phase !== 'play' || seat !== g.turn) return 'Du bist nicht dran';
      const hand = g.hands[seat];
      const card = hand.find(c => c.id === a.card);
      if (!card) return 'Karte nicht auf der Hand';
      if (!legalCards(hand, g.trick).some(c => c.id === card.id)) return 'Du musst die Farbe bedienen';
      hand.splice(hand.indexOf(card), 1);
      g.trick.push({ p: seat, card });
      if (g.trick.length === g.n) {
        const w = g.trick[trickWinnerIndex(g.trick, g.trumpSuit)].p;
        g.tricks[w]++;
        g.trickWinner = w;
        g.phase = 'trickdone';
        g.turn = null;
      } else {
        g.turn = (g.turn + 1) % g.n;
      }
      return null;
    }
    return 'Unbekannte Aktion';
  }

  // Nach kurzer Anzeige des vollen Stichs aufrufen
  function advance(g) {
    if (g.phase !== 'trickdone') return;
    const w = g.trickWinner;
    g.lastTrick = { cards: g.trick, winner: w };
    g.trick = [];
    g.trickWinner = null;
    if (g.hands.every(h => h.length === 0)) {
      // Treffer: 20 + 10 pro Stich; Null-Ansage getroffen: 10 × Rundennummer; daneben: −10 pro Stich Abweichung
      const delta = g.bids.map((b, i) => b === g.tricks[i] ? (b === 0 ? 10 * g.round : 20 + 10 * b) : -10 * Math.abs(b - g.tricks[i]));
      delta.forEach((d, i) => { g.scores[i] += d; });
      g.history.push({ round: g.round, bids: g.bids.slice(), tricks: g.tricks.slice(), delta, totals: g.scores.slice() });
      g.phase = g.round >= g.totalRounds ? 'gameover' : 'roundend';
      g.turn = null;
    } else {
      g.leader = w;
      g.turn = w;
      g.phase = 'play';
    }
  }

  // ---------- Computergegner ----------
  function strength(c, trump) {
    if (c.s === STAR) return 100;
    if (c.s === FOG) return 0;
    return (c.s === trump ? 30 : 0) + c.v;
  }

  function isBlind(g) { return g.round === 1 && g.options.blindFirst; }

  function botAction(g, seat) {
    const hand = g.hands[seat];
    if (isBlind(g)) {
      // Blindrunde: eigene Karte unbekannt, nur die der anderen sind sichtbar
      if (g.phase === 'trump') return { type: 'trump', suit: SUITS[Math.floor(Math.random() * 4)] };
      if (g.phase === 'bidding') {
        const others = [];
        g.hands.forEach((h, i) => { if (i !== seat) others.push(...h); });
        const anyWizard = others.some(c => c.s === STAR);
        const best = Math.max(0, ...others.map(c => strength(c, g.trumpSuit)));
        let b = !anyWizard && best <= 9 ? 1 : 0;
        if (forbiddenBid(g, seat) === b) b = 1 - b;
        return { type: 'bid', value: b };
      }
      if (g.phase === 'play') return { type: 'play', card: hand[0].id };
    }
    if (g.phase === 'trump') {
      const cnt = {};
      SUITS.forEach(s => { cnt[s] = 0; });
      hand.forEach(c => { if (cnt[c.s] !== undefined) cnt[c.s] += 1 + c.v / 20; });
      return { type: 'trump', suit: SUITS.slice().sort((a, b) => cnt[b] - cnt[a])[0] };
    }
    if (g.phase === 'bidding') {
      const t = g.trumpSuit;
      const factor = 3 / g.n + 0.3;
      let est = 0;
      for (const c of hand) {
        if (c.s === STAR) est += 0.95;
        else if (c.s === FOG) est += 0;
        else if (c.s === t) est += c.v >= 10 ? 0.85 : c.v >= 6 ? 0.45 * factor : 0.15 * factor;
        else est += c.v === 13 ? 0.65 * factor : c.v === 12 ? 0.4 * factor : c.v === 11 ? 0.2 * factor : 0;
      }
      let b = Math.max(0, Math.min(g.round, Math.round(est)));
      if (forbiddenBid(g, seat) === b) b = b > 0 ? b - 1 : b + 1;
      return { type: 'bid', value: b };
    }
    if (g.phase === 'play') {
      const L = legalCards(hand, g.trick);
      const t = g.trumpSuit;
      const byStr = L.slice().sort((a, b) => strength(a, t) - strength(b, t));
      const need = g.bids[seat] - g.tricks[seat] > 0;
      if (g.trick.length === 0) {
        return { type: 'play', card: (need ? byStr[byStr.length - 1] : byStr[0]).id };
      }
      const wins = c => trickWinnerIndex(g.trick.concat([{ p: seat, card: c }]), t) === g.trick.length;
      const winners = byStr.filter(wins);
      const losers = byStr.filter(c => !wins(c));
      const last = g.trick.length === g.n - 1;
      let pick;
      if (need) {
        if (winners.length) pick = last ? winners[0] : winners[winners.length - 1];
        else pick = byStr[0];
      } else {
        if (losers.length) pick = losers[losers.length - 1];
        else pick = byStr[0];
      }
      return { type: 'play', card: pick.id };
    }
    return null;
  }

  const api = { isBlind, SUITS, STAR, FOG, makeDeck, createGame, startRound, leadSuit, legalCards, trickWinnerIndex, forbiddenBid, act, advance, botAction };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(this);
