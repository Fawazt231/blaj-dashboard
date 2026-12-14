import fs from 'node:fs/promises';
import { lineupResult, startingSlots, eligible } from '../src/lineupResults.js';

const read = async path => JSON.parse(await fs.readFile(new URL(path, import.meta.url)));
const archive = await read('../data/historical_roster_snapshots.json');
const live = await read('../public/data/live_sleeper_data.json');
const playersResponse = await fetch('https://api.sleeper.app/v1/players/nfl', { signal: AbortSignal.timeout(30000) });
if (!playersResponse.ok) throw new Error(`Sleeper player catalog returned HTTP ${playersResponse.status}`);
const players = await playersResponse.json();

const positions = Object.fromEntries(Object.entries(players).flatMap(([id, player]) => {
  const positions = player.fantasy_positions?.length ? player.fantasy_positions : [player.position].filter(Boolean);
  return positions.length ? [[id, positions]] : [];
}));

const seasons = archive.seasons.map(season => {
  const slots = startingSlots(season.rosterPositions);
  const seasonPositions = { ...positions };
  // A dedicated slot in the recorded starting lineup provides season-specific
  // evidence for an old player whose catalog entry is missing or has changed.
  for (const week of season.weeks) {
    for (const team of week.teams) {
      team.starters.forEach((id, index) => {
        const slot = slots[index];
        if (id && id !== '0' && slot && !slot.includes('FLEX') && !eligible(seasonPositions[id] || [], slot)) {
          seasonPositions[id] = [...(seasonPositions[id] || []), slot];
        }
      });
    }
  }
  const games = [];
  let skipped = 0;
  for (const week of season.weeks) {
    const pairs = new Map();
    for (const team of week.teams) {
      const pair = pairs.get(team.matchupId) || [];
      pair.push(team);
      pairs.set(team.matchupId, pair);
    }
    for (const pair of pairs.values()) {
      const teams = pair.map(team => lineupResult({ ...team, playerPoints: team.playersPoints }, slots, seasonPositions));
      if (teams.length !== 2 || teams.some(team => !team)) {
        skipped++;
        continue;
      }
      games.push({ season: season.season, week: week.week, teams });
    }
  }
  console.log(season.season, `${games.length} games calculated, ${skipped} skipped`);
  return { season: season.season, throughWeek: season.weeks.at(-1).week, games, skipped };
});

const liveIds = new Set(Object.values(live.matchups_by_week).flat(2).flatMap(team => team.players || []));
const livePositions = Object.fromEntries(Object.entries(positions).filter(([id]) => players[id].active || liveIds.has(id)));
const namedIds = new Set(Object.keys(livePositions));
for (const { games } of seasons) {
  for (const { teams } of games) {
    for (const team of teams) {
      for (const { id } of [...team.swapsIn, ...team.swapsOut]) namedIds.add(id);
    }
  }
}
const playerNames = Object.fromEntries([...namedIds].sort().map(id => {
  const player = players[id];
  const name = player?.full_name || [player?.first_name, player?.last_name].filter(Boolean).join(' ');
  return [id, name || (/^[A-Z]{2,3}$/.test(id) ? `${id} D/ST` : id)];
}));
await fs.writeFile(new URL('../public/data/lineup_history.json', import.meta.url), JSON.stringify({ seasons, livePositions, playerNames }) + '\n');
