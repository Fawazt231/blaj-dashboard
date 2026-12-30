import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPlayoffHistoricalContext } from './playoffHistoricalContext.js'

const playoff = (season, away, home, round, a, b, week = 14 + round) => ({
  season, week, round, game_type: 'playoff', awayTeamName: away, homeTeamName: home,
  awayScore: a, homeScore: b, winner: a > b ? away : home, loser: a > b ? home : away,
})
const archive = [
  ...Array.from({ length: 7 }, (_, i) => playoff(2019 + i, 'A', 'C', 1, 100 + i, 90, i < 2 ? 14 : 15)),
  playoff(2024, 'A', 'B', 2, 110, 80),
  playoff(2024, 'A', 'C', 3, 120, 90),
  playoff(2026, 'A', 'B', 1, 105, 107),
  { ...playoff(2025, 'A', 'B', 1, 200, 199), game_type: 'regular' },
]
const team = canonical_name => ({ canonical_name })
const results = [{ teams: [team('B'), team('A')], winner: team('B'), scores: [107, 105] }]
const preview = [{ teams: [team('A'), team('B')] }]

test('merges finalized playoff results without double counting and excludes regular games', () => {
  const context = buildPlayoffHistoricalContext({ archive, results, season: 2026, week: 15, round: 1, preview })
  assert.equal(context.archivedGames, 10)
  const closest = context.tables.find(t => t.family === 'closest')
  assert.equal(closest.rows[0].label, 'B def. A')
  assert.equal(closest.rows[0].rank, 1)
  assert.equal(closest.rows[0].value, 2)
  assert.equal(closest.rows.filter(r => r.current).length, 1)
  assert.equal(context.resumes[0].semis, '1–0')
  assert.equal(context.resumes[0].titles, 1)
  assert.equal(context.resumes[1].record, '1–1')
})

test('opening preview has no post-round historical rankings or resumes', () => {
  const context = buildPlayoffHistoricalContext({ archive, results: [], season: 2026, week: 14, round: 0, preview })
  assert.deepEqual(context.tables, [])
  assert.deepEqual(context.resumes, [])
})

test('championship preview recognizes a record consecutive run and counts the pending final appearance', () => {
  const previous = [
    playoff(2022, 'A', 'C', 3, 120, 90),
    playoff(2024, 'A', 'C', 2, 110, 90), playoff(2024, 'A', 'C', 3, 120, 90),
    playoff(2025, 'A', 'C', 2, 110, 90),
    playoff(2025, 'B', 'A', 3, 120, 90),
  ]
  const results = [{ teams: [team('A'),team('C')], winner: team('A'), scores: [100,90] }]
  const context = buildPlayoffHistoricalContext({ archive: previous, results, season: 2026, week: 16, round: 2, preview })
  assert.match(context.milestoneFacts[0], /three consecutive finals \(2024–2026\)/)
  assert.match(context.milestoneFacts[0], /four career finals/)
  assert.equal(context.resumes.find(t=>t.name==='A').finals,4)
  assert.equal(context.resumes.find(t=>t.name==='B').finals,2)
})

test('includes elimination histories and historically notable scoring declines for losing teams', () => {
  const prior = Array.from({ length: 10 }, (_, i) => [
    playoff(2016+i,'C','D',1,115+i,90,14),
    playoff(2016+i,'C','D',2,105+i,90,15),
  ]).flat()
  const archive = [
    ...prior,
    playoff(2025,'A','B',2,90,100),
    playoff(2026,'A','D',1,140,100),
  ]
  const results = [{ teams: [team('A'),team('B')], winner: team('B'), scores: [90,100] }]
  const context = buildPlayoffHistoricalContext({ archive, results, season: 2026, week: 16, round: 2, preview: [] })
  assert.match(context.losingTeamFacts[0], /B has eliminated A in back-to-back semifinals/)
  assert.match(context.losingTeamFacts[0], /Both of A's career playoff losses/)
  assert.match(context.losingTeamFacts[1], /50.00-point decline.*largest week-to-week playoff scoring drop/)
})
