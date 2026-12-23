const roundName = round => ['quarterfinal', 'semifinal', 'final'][round - 1]
const roundOf = game => Number(game.round) || Number(game.week) - (Number(game.season) <= 2020 ? 13 : 14)
const keyFor = game => [game.season, game.week, ...[game.awayTeamName, game.homeTeamName].sort()].join('|')

export function buildPlayoffHistoricalContext({ archive, results, season, week, round, preview }) {
  const gamesByKey = new Map(archive.filter(game => game.game_type === 'playoff')
    .map(game => [keyFor(game), game]))
  // Completed scores from Sleeper may arrive before the weekly archive refresh.
  for (const result of results) {
    if (!result.scores.every(Number.isFinite)) continue
    const [away, home] = result.teams.map(team => team.canonical_name)
    const [awayScore, homeScore] = result.scores
    const winner = result.winner.canonical_name
    const game = {
      season, week, round, game_type: 'playoff', awayTeamName: away, homeTeamName: home,
      awayScore, homeScore, winner, loser: winner === away ? home : away,
      is_championship: round === 3,
    }
    gamesByKey.set(keyFor(game), game)
  }
  const games = [...gamesByKey.values()].filter(game =>
    Number.isFinite(game.awayScore) && Number.isFinite(game.homeScore))
  const current = game => Number(game.season) === season && Number(game.week) === week
  const roundTag = game => ['QF', 'SF', 'Final'][roundOf(game) - 1] || 'PO'

  const categories = [
    { family: 'closest', title: 'Closest', order: 1, source: 'margin', suffix: 'games' },
    { family: 'blowout', title: 'Biggest', order: -1, source: 'margin', suffix: 'games' },
    { family: 'high', title: 'Highest', order: -1, source: 'score', suffix: 'scores' },
    { family: 'low', title: 'Lowest', order: 1, source: 'score', suffix: 'scores' },
    { family: 'loss', title: 'Highest losing', order: -1, source: 'score', outcome: 'L', suffix: 'scores' },
    { family: 'win', title: 'Lowest winning', order: 1, source: 'score', outcome: 'W', suffix: 'scores' },
  ]

  const candidates = []
  if (round > 0 && results.length) {
    for (const category of categories) {
      for (const scope of ['all', 'round']) {
        const source = scope === 'all' ? games : games.filter(game => roundOf(game) === round)
        const rows = category.source === 'margin'
          ? source.filter(game => game.winner && game.loser).map(game => ({
            current: current(game), year: game.season, stage: roundTag(game),
            label: `${game.winner} def. ${game.loser}`,
            value: Math.round(Math.abs(game.awayScore - game.homeScore) * 100) / 100,
          }))
          : source.flatMap(game => ['away', 'home'].map(side => {
            const name = game[side + 'TeamName']
            return {
              current: current(game), year: game.season, stage: roundTag(game), label: name,
              outcome: game.winner === name ? 'W' : game.loser === name ? 'L' : '',
              value: Math.round(game[side + 'Score'] * 100) / 100,
            }
          })).filter(row => !category.outcome || row.outcome === category.outcome)
        rows.sort((a, b) => category.order * (a.value - b.value) ||
          Number(b.current) - Number(a.current) || Number(b.year) - Number(a.year) || a.label.localeCompare(b.label))
        const topCurrent = rows.find(row => row.current)
        if (!topCurrent) continue
        const ranked = rows.map(row => ({
          ...row, rank: 1 + rows.filter(other => category.order * (other.value - row.value) < 0).length,
        }))
        const currentRank = ranked.find(row => row.current).rank
        if (currentRank > Math.min(5, Math.ceil(rows.length / 5))) continue
        const scopeLabel = scope === 'all' ? 'playoff' : roundName(round)
        const title = category.family === 'blowout'
          ? `Biggest ${scopeLabel} blowouts`
          : `${category.title} ${scopeLabel} ${category.suffix}`
        candidates.push({
          family: category.family, title, size: rows.length, rank: currentRank, scope,
          measure: category.source === 'margin' ? 'Margin' : 'Points',
          rows: ranked.slice(0, 5),
          topCurrent,
        })
        // Prefer the all-playoff comparison when it is historically notable.
        break
      }
    }
  }
  const rankedCandidates = candidates.sort((a, b) => a.rank - b.rank ||
    Number(a.scope === 'round') - Number(b.scope === 'round') || b.size - a.size || a.title.localeCompare(b.title))
  const tables = rankedCandidates.slice(0, 1)
  if (tables.length) {
    // Show both scoring and margin records if each has a meaningful current-season entry.
    const second = rankedCandidates.find(candidate => candidate.measure !== tables[0].measure) ?? rankedCandidates[1]
    if (second) tables.push(second)
  }
  const additionalFacts = rankedCandidates.filter(candidate => candidate.rank <= 3 && !tables.includes(candidate) &&
    ['blowout', 'loss', 'win'].includes(candidate.family)).slice(0, 2).map(candidate => {
    const row = candidate.topCurrent
    const scope = candidate.scope === 'all' ? 'playoff' : roundName(round)
    return candidate.family === 'blowout'
      ? `${row.label} by ${row.value.toFixed(2)} points, ranking #${candidate.rank} among ${scope} blowouts.`
      : `${row.label}'s ${row.value.toFixed(2)} points rank #${candidate.rank} among ${candidate.family === 'loss' ? 'losing' : 'winning'} ${scope} scores (${candidate.family === 'loss' ? 'highest' : 'lowest'} first).`
  })

  const names = [...new Set((preview.length ? preview : results)
    .flatMap(matchup => matchup.teams.map(team => team.canonical_name)))]
  const record = (rows, name) => {
    if (!rows.length) return '—'
    const wins = rows.filter(game => game.winner === name).length
    const losses = rows.filter(game => game.loser === name ||
      (game.winner && game.winner !== name)).length
    const ties = rows.length - wins - losses
    return `${wins}–${losses}${ties ? `–${ties}` : ''}`
  }
  const resumes = round > 0 ? names.map(name => {
    const own = games.filter(game => game.awayTeamName === name || game.homeTeamName === name)
    const finals = own.filter(game => roundOf(game) === 3)
    return {
      name, record: record(own, name),
      semis: record(own.filter(game => roundOf(game) === 2), name),
      finals: finals.length,
      titles: finals.filter(game => game.winner === name).length,
    }
  }) : []
  return { tables, resumes, archivedGames: games.length, additionalFacts }
}
