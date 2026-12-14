const FLEX_POSITIONS = {
  FLEX: ['RB', 'WR', 'TE'],
  WRRB_FLEX: ['WR', 'RB'],
  REC_FLEX: ['WR', 'TE'],
  SUPER_FLEX: ['QB', 'RB', 'WR', 'TE']
};

export const startingSlots = slots => slots.filter(slot => !['BN', 'IR', 'TAXI'].includes(slot));
export const eligible = (positions, slot) =>
  positions.some(position => position === slot || FLEX_POSITIONS[slot]?.includes(position));

export function optimizeLineup(players, slots) {
  const states = new Map([[0, { total: 0, kept: 0, lineup: [] }]]);
  for (const player of players) {
    for (const [mask, state] of [...states]) {
      slots.forEach((slot, index) => {
        const bit = 1 << index;
        if (mask & bit || !eligible(player.positions || [player.position], slot)) return;
        const next = mask | bit;
        const total = state.total + player.points;
        const kept = state.kept + Number(Boolean(player.started));
        const current = states.get(next);
        if (!current || total > current.total || (total === current.total && kept > current.kept)) {
          states.set(next, { total, kept, lineup: [...state.lineup, { ...player, slot }] });
        }
      });
    }
  }
  const full = states.get((1 << slots.length) - 1);
  if (full) return { ...full, complete: true };
  const best = [...states.values()].sort((a, b) => b.lineup.length - a.lineup.length || b.total - a.total || b.kept - a.kept)[0];
  return { ...best, complete: false };
}

const cents = value => Math.round(Number(value) * 100);

export function lineupResult(entry, slots, positions) {
  if (!entry.team || !Array.isArray(entry.players) || !entry.players.length ||
      entry.starters?.length !== slots.length || !Number.isFinite(entry.points) || !entry.playerPoints) return null;
  const actual = cents(entry.points);
  const originalIds = new Set(entry.starters);
  const startersTotal = entry.starters.reduce((total, id) => total + cents(entry.playerPoints[id] ?? 0), 0);
  const players = [...new Set(entry.players)].map(id => ({
    id, positions: positions[id], points: cents(entry.playerPoints[id] ?? 0), started: originalIds.has(id)
  }));
  if (actual !== startersTotal || players.some(player => !player.positions?.length)) return null;
  const best = optimizeLineup(players, slots);
  if (best.total < actual) return null;
  const optimalIds = new Set(best.lineup.map(player => player.id));
  const swapsIn = best.lineup
    .filter(player => !originalIds.has(player.id))
    .map(({ id, slot, points }) => ({ id, slot, points }));
  const swapsOut = entry.starters.flatMap((id, index) => (
    id && id !== '0' && !optimalIds.has(id)
      ? [{ id, slot: slots[index], points: cents(entry.playerPoints[id] ?? 0) }]
      : []
  ));
  return { name: entry.team, actual, optimal: best.total, swapsIn, swapsOut };
}

export function analyzeCurrentLineups(live, positions) {
  const season = Number(live.season);
  const throughWeek = Math.min(live.total_weeks || 14, live.lineupCompletedWeek ?? (live.current_week - 1));
  const slots = startingSlots(live.roster_positions || []);
  const games = [];
  let skipped = 0;
  for (let week = 1; week <= throughWeek; week++) {
    const pairs = live.matchups_by_week?.[week] || [];
    skipped += Math.max(0, (live.standings?.length || 0) / 2 - pairs.length);
    for (const pair of pairs) {
      const teams = slots.length ? pair.map(entry => lineupResult({
        ...entry,
        team: entry.team_info?.canonical_name,
        points: entry.custom_points ?? entry.points,
        playerPoints: entry.players_points
      }, slots, positions)) : [];
      if (teams.length !== 2 || teams.some(team => !team)) {
        skipped++;
        continue;
      }
      games.push({ season, week, teams });
    }
  }
  return { season, throughWeek, games, skipped };
}

export function summarizeLineups(games) {
  const teams = new Map();
  for (const game of games) {
    game.teams.forEach((team, index) => {
      const opponent = game.teams[1 - index];
      const row = teams.get(team.name) || {
        name: team.name, games: 0, actualWins: 0, oneWins: 0, bothWins: 0,
        missedOne: 0, missedBoth: 0, lostBoth: 0, pointsLeft: 0, matchups: []
      };
      const actual = Math.sign(team.actual - opponent.actual);
      const one = Math.sign(team.optimal - opponent.actual);
      const both = Math.sign(team.optimal - opponent.optimal);
      row.games++;
      row.actualWins += Number(actual > 0);
      row.oneWins += Number(one > 0);
      row.bothWins += Number(both > 0);
      row.missedOne += Number(actual < 0 && one > 0);
      row.missedBoth += Number(actual < 0 && both > 0);
      row.lostBoth += Number(actual > 0 && both < 0);
      row.pointsLeft += team.optimal - team.actual;
      row.matchups.push({ season: game.season, week: game.week, team, opponent, actual, one, both });
      teams.set(team.name, row);
    });
  }
  return [...teams.values()];
}
