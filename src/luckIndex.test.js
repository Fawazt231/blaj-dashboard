import test from 'node:test';
import assert from 'node:assert/strict';

import { buildLuckHistory, calculateLuckRows, rankLuckRows } from './luckIndex.js';

const standings = [
  { canonical_name: 'Alpha', wins: 2, losses: 0 },
  { canonical_name: 'Bravo', wins: 1, losses: 1 },
  { canonical_name: 'Charlie', wins: 0, losses: 2 }
];

const matchupsByWeek = {
  1: [[
    { team_info: { canonical_name: 'Alpha' }, points: 120 },
    { team_info: { canonical_name: 'Bravo' }, points: 100 }
  ], [
    { team_info: { canonical_name: 'Charlie' }, points: 80 }
  ]],
  2: [[
    { team_info: { canonical_name: 'Alpha' }, points: 90 },
    { team_info: { canonical_name: 'Charlie' }, points: 110 }
  ], [
    { team_info: { canonical_name: 'Bravo' }, points: 100 }
  ]]
};

test('accumulates all-play expected record one week at a time', () => {
  const rows = calculateLuckRows(standings, { matchupsByWeek, throughWeek: 2 });
  const byName = Object.fromEntries(rows.map(row => [row.canonical_name, row]));

  assert.equal(byName.Alpha.expectedWins, 1);
  assert.equal(byName.Alpha.expectedLosses, 1);
  assert.equal(byName.Bravo.expectedWins, 1);
  assert.equal(byName.Bravo.expectedLosses, 1);
  assert.equal(byName.Charlie.expectedWins, 1);
  assert.equal(byName.Charlie.expectedLosses, 1);
});

test('one additional week changes expected wins by no more than one', () => {
  const afterOne = calculateLuckRows(standings, { matchupsByWeek, throughWeek: 1 });
  const afterTwo = calculateLuckRows(standings, { matchupsByWeek, throughWeek: 2 });

  afterTwo.forEach((row, index) => {
    const expectedWinChange = row.expectedWins - afterOne[index].expectedWins;
    assert.ok(expectedWinChange >= 0 && expectedWinChange <= 1);
    assert.equal(row.expectedWins + row.expectedLosses, 2);
  });
});

test('awards half an all-play result for equal weekly scores', () => {
  const tied = calculateLuckRows(standings.slice(0, 2), {
    throughWeek: 1,
    matchupsByWeek: {
      1: [[
        { team_info: { canonical_name: 'Alpha' }, points: 100 },
        { team_info: { canonical_name: 'Bravo' }, points: 100 }
      ]]
    }
  });

  tied.forEach(row => {
    assert.equal(row.expectedWins, 0.5);
    assert.equal(row.expectedLosses, 0.5);
  });
});

test('historical luck follows weekly head-to-head records and skips playoffs', () => {
  const matchup = (season, week, homeScore, game_type = 'regular') => ({
    season, week, game_type, awayTeamName: 'Alpha', homeTeamName: 'Bravo',
    awayScore: 100, homeScore, winner: homeScore > 100 ? 'Bravo' : homeScore < 100 ? 'Alpha' : null
  });
  const rows = buildLuckHistory([
    matchup(2024, 2, 100),
    matchup(2024, 1, 90),
    { ...matchup(2024, 1, 110), awayTeamName: 'Charlie', homeTeamName: 'Delta', awayScore: 105 },
    matchup(2024, 3, 110, 'playoff'),
    matchup(2025, 1, 110)
  ]);
  const alpha = rows.filter(row => row.canonical_name === 'Alpha');
  assert.deepEqual(alpha.map(row => [row.season, row.throughWeek, row.wins]), [
    [2024, 1, 1], [2024, 2, 1], [2025, 1, 0]
  ]);
  assert.ok(Math.abs(alpha[1].expectedWins - (1 / 3 + 0.5)) < 1e-12);
  assert.equal(alpha[2].luck, 0);
});

test('historical ranks give mathematically equal luck scores the same rank', () => {
  const ranked = rankLuckRows([{ luck: 0.1 + 0.2 }, { luck: 0.3 }, { luck: -0.6 }]);
  assert.deepEqual(ranked.map(row => row.luckiestRank), [1, 1, 3]);
  assert.deepEqual(ranked.map(row => row.unluckiestRank), [2, 2, 1]);
});
