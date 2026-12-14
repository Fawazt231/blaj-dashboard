import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { buildAllTimeStandingsMovements, buildHistoricalContext, buildPointsAllowedExtremes, buildSeasonWinStreaks, buildStretchExtremes, getHeadToHeadWinStreak, mergeCurrentSeasonRegularGames, shouldShowCohortTable } from './historicalContext.js';

const history = JSON.parse(fs.readFileSync(new URL('../public/data/excel_history.json', import.meta.url)));
const weekFourGames = history.MatchLog_PlayoffIncluded.filter(game => (
  Number(game.season) === 2026 && Number(game.week) === 4
));

test('the historical archive attributes the roster to Nihal before 2025 and Aryan from 2025', () => {
  const namesBySeason = new Map();
  for (const game of history.MatchLog_PlayoffIncluded) {
    const names = namesBySeason.get(game.season) || new Set();
    names.add(game.awayTeamName);
    names.add(game.homeTeamName);
    namesBySeason.set(game.season, names);
  }
  for (const [season, names] of namesBySeason) {
    assert.equal(names.has('Nihal'), season < 2025, String(season));
    assert.equal(names.has('Aryan'), season >= 2025, String(season));
  }
});

test('Week 4 deterministically selects the relevant tables and annotations', () => {
  const input = {
    log: history.MatchLog_PlayoffIncluded,
    recapGames: weekFourGames,
    throughWeek: 4,
    currentSeason: 2026
  };
  const first = buildHistoricalContext(input);
  const second = buildHistoricalContext(input);

  assert.deepEqual(first, second);
  assert.deepEqual(first.tables.map(table => table.label), ['Top five starts']);
  assert.equal(first.tables[0].rows[1].team, 'Nabbo');
  assert.equal(first.tables[0].rows[1].pf, 515.38);
  assert.deepEqual(first.annotations.map(item => item.team), ['Aryan']);
  assert.equal(first.annotations[0].displayRank, 10);
  assert.equal(first.cohorts.length, 5);
  assert.deepEqual(first.cohorts[0].championTeams, ["Jaguo '25"]);
});

test('Week 4 identifies GeneralSod manager-specific low', () => {
  const context = buildHistoricalContext({
    log: history.MatchLog_PlayoffIncluded,
    recapGames: weekFourGames,
    throughWeek: 4,
    currentSeason: 2026
  });
  const generalSod = context.weeklyExtremes.find(item => item.team === 'GeneralSod');

  assert.ok(generalSod);
  assert.equal(generalSod.score, 60.68);
  assert.equal(generalSod.direction, 'lowest');
  assert.equal(generalSod.rank, 3);
  assert.equal(generalSod.total, 126);
});

test('live completed games replace stale current-season history', () => {
  const stale = [
    { season: 2025, week: 1, game_type: 'regular', awayTeamName: 'Old A', homeTeamName: 'Old B' },
    { season: 2026, week: 1, game_type: 'regular', awayTeamName: 'Stale A', homeTeamName: 'Stale B' }
  ];
  const live = [
    { season: 2026, week: 1, game_type: 'regular', awayTeamName: 'Live A', homeTeamName: 'Live B' }
  ];
  const merged = mergeCurrentSeasonRegularGames(stale, live, 2026);

  assert.deepEqual(merged.map(game => game.awayTeamName), ['Old A', 'Live A']);
});

test('Week 4 recognizes Nfi421 reaching an exact 50-50 regular-season record', () => {
  const context = buildHistoricalContext({
    log: history.MatchLog_PlayoffIncluded,
    recapGames: weekFourGames,
    throughWeek: 4,
    currentSeason: 2026
  });

  assert.deepEqual(context.milestones.map(item => item.text), [
    'Nfi421 is exactly 50-50 through 100 regular-season games.'
  ]);
});

test('detects an active manager moving up the all-time standings after the recap week', () => {
  const games = [];
  const addResult = (season, week, winner, loser) => games.push({
    season,
    week,
    game_type: 'regular',
    awayTeamName: winner,
    homeTeamName: loser,
    awayScore: 110,
    homeScore: 90,
    winner,
    loser
  });
  for (let index = 0; index < 3; index += 1) addResult(2025, index + 1, 'Alpha', `Alpha Opponent ${index}`);
  for (let index = 0; index < 2; index += 1) addResult(2025, index + 4, `Alpha Victor ${index}`, 'Alpha');
  for (let index = 0; index < 5; index += 1) addResult(2025, index + 1, 'Bravo', `Bravo Opponent ${index}`);
  for (let index = 0; index < 3; index += 1) addResult(2025, index + 6, `Bravo Victor ${index}`, 'Bravo');
  addResult(2026, 1, 'Alpha', 'Current Opponent');

  const movements = buildAllTimeStandingsMovements(games, 2026, 1);
  const alpha = movements.find(item => item.team === 'Alpha');

  assert.ok(alpha);
  assert.equal(alpha.positions, 1);
  assert.equal(alpha.to, alpha.from - 1);
  assert.deepEqual(alpha.passed, ['Bravo']);
  assert.equal(alpha.wins, 4);
  assert.equal(alpha.losses, 2);
});

test('shows record cohorts only when the table has no more than five rows', () => {
  assert.equal(shouldShowCohortTable([]), false);
  assert.equal(shouldShowCohortTable(Array.from({ length: 5 }, () => ({}))), true);
  assert.equal(shouldShowCohortTable(Array.from({ length: 6 }, () => ({}))), false);
});

test('keeps record cohorts with fewer than five historical comparisons', () => {
  const games = [
    { season: 2025, week: 1, game_type: 'regular', awayTeamName: 'Alpha', homeTeamName: 'Beta', awayScore: 120, homeScore: 90, winner: 'Alpha', loser: 'Beta' },
    { season: 2026, week: 1, game_type: 'regular', awayTeamName: 'Gamma', homeTeamName: 'Delta', awayScore: 110, homeScore: 100, winner: 'Gamma', loser: 'Delta' }
  ];
  const context = buildHistoricalContext({
    log: games,
    recapGames: games.filter(game => game.season === 2026),
    throughWeek: 1,
    currentSeason: 2026
  });

  assert.deepEqual(context.cohorts.map(item => [item.record, item.sampleSize]), [
    ['1-0', 1],
    ['0-1', 1]
  ]);
});

test('finds current 2-4 week extremes without crossing season boundaries', () => {
  const log = [];
  const addGame = (season, week, alphaScore, betaScore) => log.push({
    season,
    week,
    game_type: week > 14 ? 'playoff' : 'regular',
    awayTeamName: 'Alpha',
    homeTeamName: 'Beta',
    awayScore: alphaScore,
    homeScore: betaScore,
    winner: alphaScore >= betaScore ? 'Alpha' : 'Beta',
    loser: alphaScore >= betaScore ? 'Beta' : 'Alpha'
  });

  for (let week = 1; week <= 4; week += 1) addGame(2025, week, 100, 110);
  for (let week = 1; week <= 4; week += 1) addGame(2026, week, 160, 90);

  const extremes = buildStretchExtremes(log, 2026, 4);
  const alpha = extremes.find(item => item.team === 'Alpha');

  assert.ok(alpha);
  assert.equal(alpha.length, 4);
  assert.equal(alpha.startWeek, 1);
  assert.equal(alpha.endWeek, 4);
  assert.equal(alpha.points, 640);
  assert.equal(alpha.direction, 'highest');
  assert.equal(alpha.rank, 1);
  assert.equal(alpha.total, 4);
});

test('ranks current points allowed through the report week', () => {
  const log = [];
  const addGame = (season, week, alphaScore, betaScore) => log.push({
    season,
    week,
    game_type: 'regular',
    awayTeamName: 'Alpha',
    homeTeamName: 'Beta',
    awayScore: alphaScore,
    homeScore: betaScore
  });
  for (let week = 1; week <= 2; week += 1) addGame(2025, week, 100, 90);
  for (let week = 1; week <= 2; week += 1) addGame(2026, week, 80, 130);

  const extremes = buildPointsAllowedExtremes(log, 2, 2026);
  const alpha = extremes.find(item => item.team === 'Alpha');

  assert.ok(alpha);
  assert.equal(alpha.pointsAllowed, 260);
  assert.equal(alpha.average, 130);
  assert.equal(alpha.direction, 'highest');
  assert.equal(alpha.rank, 1);
  assert.equal(alpha.total, 4);
});

test('contextualizes active single-season win streaks of six or more', () => {
  const log = [];
  const addWin = (season, week, winner = 'Alpha', championship = false) => log.push({
    season,
    week,
    game_type: championship ? 'playoff' : 'regular',
    awayTeamName: winner,
    homeTeamName: 'Beta',
    awayScore: 120,
    homeScore: 90,
    winner,
    loser: 'Beta',
    is_championship: championship
  });
  for (let week = 1; week <= 6; week += 1) addWin(2025, week);
  addWin(2025, 15, 'Alpha', true);
  for (let week = 1; week <= 6; week += 1) addWin(2026, week);

  const streaks = buildSeasonWinStreaks(log, 2026, 6);

  assert.equal(streaks.length, 1);
  assert.equal(streaks[0].team, 'Alpha');
  assert.equal(streaks[0].streak, 6);
  assert.equal(streaks[0].sampleSize, 1);
  assert.equal(streaks[0].madePlayoffs, 1);
  assert.equal(streaks[0].finalists, 1);
  assert.equal(streaks[0].champions, 1);
});

test('finds head-to-head winning streaks of five or more meetings', () => {
  const log = Array.from({ length: 5 }, (_, index) => ({
    season: 2020 + index,
    week: 1,
    awayTeamName: 'Alpha',
    homeTeamName: 'Beta',
    winner: 'Alpha',
    loser: 'Beta'
  }));

  assert.deepEqual(getHeadToHeadWinStreak(log, 'Alpha', 'Beta'), { team: 'Alpha', wins: 5 });
  assert.equal(getHeadToHeadWinStreak(log.slice(0, 4), 'Alpha', 'Beta'), null);
});
