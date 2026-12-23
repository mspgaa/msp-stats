// Match export: one CSV row per event, plus a small header file.
// Column order is part of the data format: if it changes, bump
// CONFIG.DATA_FORMAT_VERSION.

import { CONFIG } from './config.js';
import { attackNumbers, sortEvents } from './log.js';
import { kickoutZone } from './pitch.js';
import { matchMinute } from './clock.js';
import { menAt } from './stats/cards.js';
import { eventUnreliable } from './flags.js';

export const CSV_COLUMNS = [
  'data_format_version', 'app_version', 'match_id', 'event_id', 'logger_id', 'seq', 'half', 'match_time_s', 'match_minute',
  'event_type', 'outcome', 'team', 'player', 'player_id', 'player_name', 'player_off', 'player_off_id', 'x', 'y', 'attack_no', 'from_free',
  'ko_zone_depth', 'ko_zone_width', 'delta', 'deleted', 'edited', 'men_us', 'men_them', 'unreliable',
  'turnover_how', 'no_player',
];

function cell(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const round1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

// Deleted events are kept in the file (deleted=1) so nothing is lost;
// the laptop script should filter them out.
// lineup (optional) gives player names: [{ playerId, name, number }]
// played (optional) = clock.played, the real length of each half, for sin-bin timing.
// unreliable (optional) = the match's "not confident" flags; flagged rows get unreliable=1.
export function eventsToCsv(log, cfg = CONFIG, lineup = [], played = {}, unreliable = {}) {
  const nums = attackNumbers(log);
  const names = new Map(lineup.map((p) => [p.playerId, p.name]));
  const rows = sortEvents(log).map((ev) => {
    const zone = ev.type === 'kickout' ? kickoutZone(ev.x, ev.y, ev.team, cfg) : null;
    const men = menAt(log, ev, played, cfg);
    return [
      cfg.DATA_FORMAT_VERSION, cfg.APP_VERSION, ev.matchId, ev.id, ev.loggerId, ev.seq, ev.half,
      Math.round(ev.timeMs / 1000), matchMinute(ev.timeMs),
      ev.type, ev.outcome, ev.team, ev.player, ev.playerId, names.get(ev.playerId) ?? null, ev.offPlayer, ev.offPlayerId, round1(ev.x), round1(ev.y),
      nums.get(ev.id) ?? null, ev.type === 'attack' || ev.type === 'opp_shot' ? (ev.fromFree ? 1 : 0) : null,
      zone?.depth, zone?.width, ev.delta, ev.deleted ? 1 : 0, ev.editedAt ? 1 : 0, men.us, men.them, eventUnreliable(ev, unreliable) ? 1 : 0,
      ev.how ?? null, ev.noPlayer ? 1 : null,
    ].map(cell).join(',');
  });
  return [CSV_COLUMNS.join(','), ...rows].join('\n') + '\n';
}

// Header file: who, where, when, which stats were tracked, and the
// config values used (so zones can be re-worked later if lines change).
export function matchHeader(meta, cfg = CONFIG) {
  return {
    data_format_version: cfg.DATA_FORMAT_VERSION,
    app_version: cfg.APP_VERSION,
    match_id: meta.id,
    opposition: meta.opposition,
    date: meta.date,
    venue: meta.venue,
    competition: meta.competition,
    camera_position: meta.camera || null, // VEO: stand_side | far_side | behind_goal | other
    notes: meta.notes || '', // free text from the logger (setup / export sheet)
    tracked: meta.tracked,
    unreliable: meta.unreliable ?? {}, // "not confident": { stat: [halves] }
    lineup: meta.lineup ?? [],
    colours: meta.colours ?? null,
    created_at: meta.createdAt ? new Date(meta.createdAt).toISOString() : null,
    pitch_m: cfg.PITCH,
    attack_start_line_m: cfg.ATTACK_START_LINE_M,
    kickout_zones_m: cfg.KICKOUT,
    half_lengths_played_ms: meta.clock?.played ?? {},
    sin_bin_min: cfg.SIN_BIN_MIN,
    two_point_arc_m: cfg.TWO_POINT_ARC_M,
    half_length_min: Number(meta.halfMin) || cfg.HALF_LENGTH_MIN,
    exported_at: new Date().toISOString(),
  };
}
