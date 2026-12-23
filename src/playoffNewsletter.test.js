import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPlayoffNewsletter, playoffHeadToHead } from './playoffNewsletter.js'

const teams = ['Loomnoo', 'Rohit', 'Nabbo', 'Jaguo', 'hoo2champ', 'Nfi421'].map((canonical_name, index) =>
  ({ canonical_name, roster_id: index + 1 }))
const liveData = { season: '2026', total_weeks: 14, standings: teams }
const bracket = [
  { r: 1, t1: 3, t2: 4, t2_original: 2 },
  { r: 1, t1: 2, t2: 1 },
  { r: 2, t1: 6, t2: null, t2_from: { w: 1 } },
  { r: 2, t1: 5, t2: null, t2_from: { w: 2 } },
  { r: 2, p: 5, t1: 1, t2: 4 },
]
const game = (game_type, winner = 'Jaguo') => ({
  game_type, season: 2024, week: 16, awayTeamName: 'Jaguo', homeTeamName: 'Nabbo',
  winner, awayScore: 107.04, homeScore: 104.66,
})
const log = [game('playoff'), game('regular', 'Nabbo')]

test('uses the revised Sleeper bracket, excludes consolation and uses playoff-only history', () => {
  const edition = buildPlayoffNewsletter({ liveData, bracket, log, completedWeek: 14, matchupScores: [] })
  assert.deepEqual(edition.preview.map(row => row.teams.map(team => team.canonical_name)),
    [['Nabbo', 'Jaguo'], ['Rohit', 'Loomnoo']])
  assert.deepEqual(edition.byes.map(team => team.canonical_name), ['Nfi421', 'hoo2champ'])
  assert.deepEqual(new Set(edition.openingTeamFacts.map(row => row.name)), new Set(teams.map(team => team.canonical_name)))
  assert.equal(edition.facts[0], 'Jaguo beat upcoming opponent Nabbo by 2.38 points in their last playoff meeting, the 2024 semifinals.')
  assert.match(edition.facts[1], /first playoff meeting/)
  assert.deepEqual([playoffHeadToHead(log, 'Nabbo', 'Jaguo').leftWins, edition.preview[0].history.rightWins], [0, 1])
})

test('recaps official winners and previews the next round once opponents are set', () => {
  const updated = bracket.map((game, i) => i === 0 ? { ...game, w: 3 } : i === 2 ? { ...game, t2: 3 } : game)
  const edition = buildPlayoffNewsletter({
    liveData, bracket: updated, log, completedWeek: 15,
    matchupScores: [{ roster_id: 3, points: 101, custom_points: 102 }, { roster_id: 4, points: 100 }],
  })
  assert.equal(edition.recapLabel, 'Quarterfinals')
  assert.equal(edition.previewLabel, 'Semifinals')
  assert.deepEqual(edition.results[0].scores, [102, 100])
  assert.equal(edition.results[0].winner.canonical_name, 'Nabbo')
  assert.equal(edition.preview.length, 1)
  assert.equal(edition.byes.length, 0)
  assert.deepEqual(edition.openingTeamFacts, [])
})

test('uses finalized unequal scores to resolve pending bracket winners and next-round opponents', () => {
  const pending = bracket.map((game, index) => ({ ...game, m: index + 1 }))
  const matchupScores = [
    { roster_id: 3, matchup_id: 1, points: 105.34 },
    { roster_id: 4, matchup_id: 1, points: 107.50 },
    { roster_id: 2, matchup_id: 2, points: 134.90 },
    { roster_id: 1, matchup_id: 2, points: 97.24 },
  ]
  const args = { liveData, bracket: pending, log, matchupScores }
  assert.equal(buildPlayoffNewsletter({ ...args, completedWeek: 14 }).results.length, 0)
  const edition = buildPlayoffNewsletter({ ...args, completedWeek: 15 })
  assert.deepEqual(edition.results.map(result => result.winner.canonical_name), ['Jaguo', 'Rohit'])
  assert.deepEqual(edition.preview.map(row => row.teams.map(team => team.canonical_name)),
    [['Nfi421', 'Jaguo'], ['hoo2champ', 'Rohit']])
  assert.equal(edition.pendingBracket, true)
  const tied = matchupScores.map(row => row.roster_id === 3 ? { ...row, points: 107.50 } : row)
  const tiedEdition = buildPlayoffNewsletter({ ...args, matchupScores: tied, completedWeek: 15 })
  assert.equal(tiedEdition.results.length, 1)
  assert.equal(tiedEdition.preview.length, 1)
})
