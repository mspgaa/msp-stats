// "One board" match screen (2026-12-27): no tabs, every logging button always in
// the same place. HTML only: the buttons carry the same data- names as the tabs,
// so app.js logs them the same way.

import { EVENT_TYPES } from '../events.js';

const chip = (team) => `<i class="tdot ${team}" aria-hidden="true"></i>`;
const row = (cells) => `<div class="b-row n${cells.length}">${cells.join('')}</div>`;

// A group of rows for one team. n: how many rows of buttons, so each block gets
// its fair share of the height and every button ends up the same size.
const block = (cls, n, html) => `<section class="b-block ${cls}" style="--n:${n}">${html}</section>`;

function shotRows(team, name, attr, extra = []) {
  const o = EVENT_TYPES[team === 'us' ? 'attack' : 'opp_shot'].outcomes;
  const btn = (k, cls) => `<button class="out ${cls}" ${attr}="${k}">${k === 'short' ? 'Short' : o[k].label}</button>`;
  return `<h4>${chip(team)}${name} shot<span class="b-isfree"> from a free</span></h4>
    ${row(['point', 'two_point', 'goal'].map((k) => btn(k, 'score')))}
    ${row([...['wide', 'short', 'blocked'].map((k) => btn(k, 'miss')), ...extra.map((k) => btn(k, 'neutral'))])}`;
}

// Same five, same order, for both teams' kickouts: MSP first, then them.
function kickoutRow(team, name, us, opp) {
  // The team chip sits beside the name, or beside "clean" when a long name fills the line.
  const long = opp.length > 6;
  const btn = (k, side, label) => `<button class="out neutral b-ko" data-ko="${k}" data-ko-team="${team}">${side ? `<b class="${side[1].length > 8 ? 'long' : ''}">${long ? '' : chip(side[0])}${side[1]}</b><span>${long ? chip(side[0]) : ''}${label}</span>` : label}</button>`;
  return `<h4>${chip(team === 'ours' ? 'us' : 'them')}${name} kickout</h4>
    ${row([btn('1-clean', ['us', us], 'clean'), btn('1-break', ['us', us], 'break'), btn('0-clean', ['them', opp], 'clean'), btn('0-break', ['them', opp], 'break'), btn('0-out', null, 'Out')])}`;
}

// us, opp: team names, ready for HTML. hint: the line saying what to do next.
export function boardHtml({ us, opp, tracked, fromFree, hint }) {
  const mine = tracked.kickouts_ours;
  const theirs = [tracked.opp_shots && shotRows('them', opp, 'data-oppshot'), tracked.kickouts_theirs && kickoutRow('theirs', opp, us, opp)].filter(Boolean);
  return `<div class="b-top">${hint}
      <label class="b-free"><input type="checkbox" id="fromFree" ${fromFree ? 'checked' : ''}><span>From a free<small>next shot, either team</small></span></label></div>
    ${block('us', mine ? 3 : 2, shotRows('us', us, 'data-attack', ['turnover']) + (mine ? kickoutRow('ours', us, us, opp) : ''))}
    ${theirs.length ? block('them', (tracked.opp_shots ? 2 : 0) + (tracked.kickouts_theirs ? 1 : 0), theirs.join('')) : ''}
    ${tracked.turnovers ? block('to', 1, `<h4>${chip('us')}${us} turnover, not at the end of an attack</h4>
      ${row([`<button class="out neutral" data-to="won">T/O won</button>`, `<button class="out neutral" data-to="lost">T/O lost</button>`])}`) : ''}`;
}

// Sub and card, beside "Flip ends" over the pitch. bench: null = no team list.
export const boardTools = (bench) => `${bench == null ? '' : `<button data-sub-start>Make a sub (${bench})</button>`}<button data-card-start>Card</button>`;

// The player question, in place of the board. rows: player buttons in formation;
// bench: buttons for everyone else (Subs swaps the two, so none gets smaller).
export function boardAsk({ title, note, rows, bench, benchLabel, showBench, none, noun }) {
  return `<div class="b-ask"><h3>${title}</h3><p>${note}</p>
    <div class="b-players${showBench ? ' bench' : ''}">${showBench ? bench.join('') : rows}</div>
    <div class="b-row n${none ? 3 : 2}">${bench.length ? `<button data-subs>${showBench ? 'On the pitch' : benchLabel}</button>` : ''}${none}<button data-scorer-skip>Unsure</button></div>
    <div class="b-row n1"><button class="danger" data-scorer-cancel>Cancel ${noun}</button></div></div>`;
}

// Make a sub, one step at a time: the bench, then the field. on: who is coming on.
export function boardSub({ on, rows, bench, blood }) {
  return `<div class="b-ask"><h3>${on ? `${on} on. Who is going off?` : 'Who is coming on?'}</h3><p>${on ? 'Tap the player coming off. That logs the sub.' : 'Tap a player on the bench.'}</p>
    <div class="b-players${on ? '' : ' bench'}">${on ? rows : bench.join('') || '<p class="muted">No one on the bench.</p>'}</div>
    ${on ? `<div class="b-row n2"><label class="b-free"><input type="checkbox" id="bloodSub" ${blood ? 'checked' : ''}><span>Blood sub</span></label><button data-sub-start>Back to the bench</button></div>` : ''}
    <div class="b-row n1"><button data-sub-cancel>Cancel</button></div></div>`;
}
