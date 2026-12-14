import test from 'node:test';
import assert from 'node:assert/strict';
import { optimizeLineup, summarizeLineups, analyzeCurrentLineups, lineupResult } from './lineupResults.js';

test('lineup optimization assigns players once and obeys historical flex eligibility', () => {
  const players = [
    { id: 'wide', positions: ['WR'], points: 100 },
    { id: 'back', positions: ['RB'], points: 90 },
    { id: 'end', positions: ['TE'], points: 150 }
  ];
  const older = optimizeLineup(players, ['WR', 'WRRB_FLEX']);
  const current = optimizeLineup(players, ['WR', 'FLEX']);
  assert.equal(older.total, 190);
  assert.equal(current.total, 250);
  assert.equal(new Set(current.lineup.map(item => item.id)).size, 2);
});

test('matches use finalized weeks, and opposed optimization can reverse an actual win', () => {
  const entry = (name, points, bench) => ({
    team_info: { canonical_name: name }, points,
    players: [name, name + 'bench'], starters: [name],
    players_points: { [name]: points, [name + 'bench']: bench }
  });
  const match = [entry('Alpha', 10, 11), entry('Beta', 9, 12)];
  const live = {
    season: '2026', current_week: 3, lineupCompletedWeek: 1, roster_positions: ['QB', 'BN'],
    matchups_by_week: { 1: [match], 2: [match] }, standings: match
  };
  const positions = { Alpha: ['QB'], Alphabench: ['QB'], Beta: ['QB'], Betabench: ['QB'] };
  const { games, skipped } = analyzeCurrentLineups(live, positions);
  assert.equal(games.length, 1);
  assert.equal(skipped, 0);
  const [alpha, beta] = summarizeLineups(games);
  assert.deepEqual([alpha.actualWins, alpha.oneWins, alpha.bothWins, alpha.lostBoth], [1, 1, 0, 1]);
  assert.deepEqual([beta.actualWins, beta.oneWins, beta.bothWins, beta.missedOne, beta.missedBoth], [0, 1, 1, 1, 1]);
  assert.deepEqual(alpha.matchups[0].team.swapsIn, [{ id: 'Alphabench', slot: 'QB', points: 1100 }]);
  assert.deepEqual(alpha.matchups[0].opponent.swapsOut, [{ id: 'Beta', slot: 'QB', points: 900 }]);
});

test('equal-scoring optimal lineups keep starters when possible', () => {
  const slots = ['RB', 'FLEX'];
  const positions = { bench: ['RB'], starter: ['RB'], receiver: ['WR'] };
  const team = {
    team: 'Example', points: 20,
    players: ['bench', 'starter', 'receiver'], starters: ['starter', 'receiver'],
    playerPoints: { bench: 10, starter: 10, receiver: 10 }
  };
  const tied = lineupResult(team, slots, positions);
  assert.deepEqual(tied.swapsIn, []);
  assert.deepEqual(tied.swapsOut, []);
  const improved = lineupResult({ ...team, points: 17, playerPoints: { bench: 13, starter: 10, receiver: 7 } }, slots, positions);
  assert.equal(improved.optimal, 2300);
  assert.equal(improved.swapsIn[0].id, 'bench');
  assert.equal(improved.swapsOut[0].id, 'receiver');
});
