const roundName = round => ['quarterfinal', 'semifinal', 'final'][round - 1]
const roundOf = game => Number(game.round) || Number(game.week) - (Number(game.season) <= 2020 ? 13 : 14)
const keyFor = game => [game.season, game.week, ...[game.awayTeamName, game.homeTeamName].sort()].join('|')

const includesManager = (game, name) => game.awayTeamName === name || game.homeTeamName === name
const countWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const countText = value => countWords[value] ?? String(value)
const consecutiveYears = (years, end) => {
  let count = 0
  while (years.has(end - count)) count++
  return count
}

function championshipMilestones(games, season, preview) {
  const finalists = [...new Set(preview.flatMap(match => match.teams.map(team => team.canonical_name)))]
  const previousFinals = games.filter(game => roundOf(game) === 3 && Number(game.season) < season)
  const managerNames = [...new Set(games.flatMap(game => [game.awayTeamName, game.homeTeamName]))]
  const finalsYears = name => new Set(previousFinals.filter(game => includesManager(game, name)).map(game => Number(game.season)))
  const historicalMostFinals = Math.max(0, ...managerNames.map(name => finalsYears(name).size))
  const historicalRun = Math.max(0, ...managerNames.flatMap(name => {
    const years = finalsYears(name)
    return [...years].map(year => consecutiveYears(years, year))
  }))
  const priorSemis = games.filter(game => roundOf(game) === 2 && Number(game.season) < season)
  const historicalSemiWins = Math.max(0, ...managerNames.map(name => priorSemis.filter(game => game.winner === name).length))
  const facts = []

  for (const name of finalists) {
    const own = games.filter(game => includesManager(game, name))
    const years = finalsYears(name)
    const appearances = years.size + 1
    years.add(season)
    const run = consecutiveYears(years, season)
    const semiGames = own.filter(game => roundOf(game) === 2)
    const semiWins = semiGames.filter(game => game.winner === name).length
    if (run >= 2 && run > historicalRun) {
      const totalRecord = appearances > historicalMostFinals
        ? ` That makes ${countText(appearances)} career finals, also a league record.`
        : ''
      facts.push(`${name} is the first manager to reach ${countText(run)} consecutive finals (${season-run+1}–${season}).${totalRecord}`)
    } else if (appearances > historicalMostFinals && appearances > 1) {
      facts.push(`${name} has reached ${countText(appearances)} finals, a new league record.`)
    }
    if (semiWins >= 2 && semiWins > historicalSemiWins)
      facts.push(`${name} is ${semiWins}–${semiGames.length-semiWins} in semifinals and holds the Blaj record for semifinal wins.`)

    const prior = own.filter(game => Number(game.season) < season || roundOf(game) < 2)
      .sort((a,b) => Number(b.season)-Number(a.season) || Number(b.week)-Number(a.week))
    let losses = 0
    for (const game of prior) {
      if (game.loser !== name) break
      losses++
    }
    if (appearances === 1) {
      facts.push(losses >= 3
        ? `${name} snapped a ${countText(losses)}-game playoff losing streak and reached their first championship game.`
        : `${name} reached their first championship game.`)
    } else if (losses >= 3) {
      facts.push(`${name} snapped a ${countText(losses)}-game playoff losing streak.`)
    }
    const playoffYears = new Set(own.map(game => Number(game.season)))
    const playoffRun = consecutiveYears(playoffYears, season)
    if (playoffRun >= 5)
      facts.push(`${name} reached the playoffs in ${countText(playoffRun)} consecutive seasons (${season-playoffRun+1}–${season}).`)
  }
  return facts
}

function eliminationFacts(games, season, week, round, results) {
  const namedScores = new Map()
  for (const game of games) {
    for (const side of ['away', 'home']) {
      const name = game[side + 'TeamName']
      const key = `${game.season}|${name}`
      if (!namedScores.has(key)) namedScores.set(key, [])
      namedScores.get(key).push({ week: Number(game.week), score: Number(game[side + 'Score']), name, season: Number(game.season) })
    }
  }
  const declines = [...namedScores.values()].flatMap(scores => {
    scores.sort((a, b) => a.week - b.week)
    return scores.slice(1).flatMap((score, index) => {
      const prior = scores[index]
      return score.week === prior.week + 1
        ? [{ ...score, prior: prior.score, delta: Math.round((prior.score-score.score)*100)/100 }]
        : []
    })
  })
  const facts = []
  for (const result of results) {
    const name = result.teams.find(team => team.canonical_name !== result.winner.canonical_name)?.canonical_name
    if (!name) continue
    const winner = result.winner.canonical_name
    const losses = games.filter(game => game.loser === name)
    const consecutiveElimination = losses.some(game => Number(game.season) === season-1 &&
      roundOf(game) === round && game.winner === winner)
    if (consecutiveElimination) {
      const onlyOpponent = losses.length >= 2 && losses.every(game => game.winner === winner)
      facts.push(onlyOpponent
        ? `${winner} has eliminated ${name} in back-to-back ${roundName(round)}s. ${losses.length === 2 ? 'Both' : 'All ' + countText(losses.length)} of ${name}'s career playoff losses came against ${winner}.`
        : `${winner} has eliminated ${name} in back-to-back ${roundName(round)}s (${season-1}–${season}).`)
    }
    const decline = declines.find(score => score.name === name && score.season === season && score.week === week)
    if (decline?.delta > 0) {
      const rank = 1 + declines.filter(score => score.delta > decline.delta).length
      if (rank <= 3 && declines.length >= 10) {
        facts.push(`${name}'s ${decline.delta.toFixed(2)}-point decline (${decline.prior.toFixed(2)} to ${decline.score.toFixed(2)}) was the ${['','largest','second-largest','third-largest'][rank]} week-to-week playoff scoring drop in Blaj history.`)
      }
    }
  }
  return facts
}

function roundAverageFact(games, season, round) {
  const bySeason = new Map()
  for (const game of games.filter(game => roundOf(game) === round)) {
    const year = Number(game.season)
    if (!bySeason.has(year)) bySeason.set(year, [])
    bySeason.get(year).push(game)
  }
  const expectedGames = round === 3 ? 1 : 2
  const entries = [...bySeason].filter(([,group]) => group.length === expectedGames)
    .map(([year,group]) => ({
      year, average: Math.round(group.reduce((total,g) => total+g.awayScore+g.homeScore,0) / (group.length*2) * 100)/100,
    }))
  const current = entries.find(entry => entry.year === season)
  if (!current || entries.length < 5) return ''
  const low = 1 + entries.filter(entry => entry.average < current.average).length
  const high = 1 + entries.filter(entry => entry.average > current.average).length
  if (Math.min(low, high) > 3) return ''
  const rank = Math.min(low, high)
  const adjective = ['','highest','second-highest','third-highest'][rank]
  const direction = low < high ? adjective.replace('highest','lowest') : adjective
  return `This season's ${roundName(round)}${round===3 ? '' : 's'} averaged ${current.average.toFixed(2)} points per team, the ${direction} in Blaj history.`
}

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
      finals: new Set([...finals.map(game => Number(game.season)), ...(round === 2 && preview.length && names.includes(name) ? [season] : [])]).size,
      titles: finals.filter(game => game.winner === name).length,
    }
  }) : []
  const milestoneFacts = round === 2 && preview.length ? championshipMilestones(games, season, preview) : []
  const averageFact = round > 0 && results.length ? roundAverageFact(games, season, round) : ''
  const losingTeamFacts = eliminationFacts(games, season, week, round, results)
  return { tables, resumes, archivedGames: games.length, additionalFacts, milestoneFacts, averageFact, losingTeamFacts }
}
