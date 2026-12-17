const rounds = ['Quarterfinals', 'Semifinals', 'Final']
const normalized = name => String(name || '').trim().toLowerCase()
const points = value => Number(value).toFixed(2)

// One-off notes for the opening 2026 playoff edition, checked against the league archive.
const opening2026TeamFacts = {
  Nfi421: 'Scored 432.48 points across three playoff wins in 2024 and took the title by 64.40 points.',
  hoo2champ: 'The bye sends hoo2champ to the semifinals for the first time since 2020, when a quarterfinal win over Jaguo got them there.',
  Nabbo: 'Went 6–0 across the 2022 and 2023 playoffs to win back-to-back titles.',
  Jaguo: 'Reached the final in each of the last two seasons and won the 2025 title.',
  Rohit: 'Reached the final in one of two previous trips to the playoffs. The 2023 run ended against Nabbo in the title game.',
  Loomnoo: 'Won the 2021 semifinal by 80.32 points, then scored 133.08 in the championship win.',
}

export function playoffHeadToHead(log, left, right) {
  const a = normalized(left)
  const b = normalized(right)
  const games = log.filter(game => {
    const away = normalized(game.awayTeamName)
    const home = normalized(game.homeTeamName)
    return game.game_type === 'playoff' && ((away === a && home === b) || (away === b && home === a))
  }).sort((x, y) => Number(y.season) - Number(x.season) || Number(y.week) - Number(x.week))
  const wins = name => games.filter(game => normalized(game.winner) === name).length
  return { games, leftWins: wins(a), rightWins: wins(b) }
}

const archivedRound = game => rounds[(Number(game.round) ||
  Number(game.week) - (Number(game.season) <= 2020 ? 13 : 14)) - 1] || 'playoffs'

export function buildPlayoffNewsletter({ liveData, log, bracket, matchupScores, completedWeek }) {
  const lastRegularWeek = Number(liveData.total_weeks || 14)
  const firstPlayoffWeek = lastRegularWeek + 1
  const recapRound = Math.min(rounds.length, completedWeek - lastRegularWeek)
  const previewRound = recapRound + 1
  const season = Number(liveData.season)
  const byId = new Map(liveData.standings.map(team => [Number(team.roster_id), team]))
  const manager = team => team.canonical_name
  const display = team => team.team_name || manager(team)
  const officialGames = bracket.filter(game => game.p == null || game.p === 1)
  const pair = game => [byId.get(Number(game.t1)), byId.get(Number(game.t2))]
  const previousPlayoffs = log.filter(game => game.game_type === 'playoff' && (Number(game.season) < season ||
    (Number(game.season) === season && Number(game.week) <= completedWeek)))
  const pastScores = new Map(matchupScores.map(row => [Number(row.roster_id), row.custom_points ?? row.points]))
  const results = recapRound < 1 ? [] : officialGames.filter(game => game.r === recapRound && game.w != null)
    .flatMap(game => {
      const teams = pair(game)
      const winner = byId.get(Number(game.w))
      if (teams.some(team => !team) || !winner) return []
      const archived = playoffHeadToHead(previousPlayoffs, ...teams.map(manager)).games.find(entry =>
        Number(entry.season) === season && Number(entry.week) === lastRegularWeek + recapRound)
      const scores = teams.map(team => pastScores.get(Number(team.roster_id)) ??
        (archived && (normalized(archived.awayTeamName) === normalized(manager(team)) ? archived.awayScore : archived.homeScore)))
      return [{ teams, winner, scores }]
    })
  const preview = officialGames.filter(game => game.r === previewRound).flatMap(game => {
    const teams = pair(game)
    if (teams.some(team => !team)) return []
    return [{ teams, history: playoffHeadToHead(previousPlayoffs, ...teams.map(manager)) }]
  })

  const byes = recapRound === 0 ? officialGames.filter(game => game.r === 2).flatMap(game =>
    ['t1', 't2'].filter(slot => !game[`${slot}_from`]).map(slot => byId.get(Number(game[slot]))).filter(Boolean)) : []
  const facts = preview.flatMap(({ teams, history }) => {
    const latest = history.games[0]
    if (latest) {
      const winner = teams.find(team => normalized(manager(team)) === normalized(latest.winner))
      if (winner) {
        const margin = Math.abs(Number(latest.awayScore) - Number(latest.homeScore))
        return [`In their last playoff meeting, ${display(winner)} won the ${latest.season} ${archivedRound(latest).toLowerCase()} by ${points(margin)} points.`]
      }
    }
    if (!history.games.length) return [`${display(teams[0])} and ${display(teams[1])} have their first playoff meeting in the league archive.`]
    return []
  })
  if (results.length) {
    const strongest = results.filter(result => result.scores.every(Number.isFinite))
      .sort((a, b) => Math.max(...b.scores) - Math.max(...a.scores))[0]
    if (strongest) {
      const team = strongest.teams[strongest.scores.indexOf(Math.max(...strongest.scores))]
      const earlier = previousPlayoffs.filter(g => Number(g.season) < season || Number(g.week) < completedWeek)
        .flatMap(g => normalized(g.awayTeamName) === normalized(manager(team)) ? [Number(g.awayScore)] :
          normalized(g.homeTeamName) === normalized(manager(team)) ? [Number(g.homeScore)] : [])
      const rank = 1 + earlier.filter(value => value > Math.max(...strongest.scores)).length
      if (earlier.length) facts.unshift(`${display(team)} scored ${points(Math.max(...strongest.scores))}, ranking #${rank} among its ${earlier.length + 1} archived playoff scores.`)
    }
  }

  const openingTeamFacts = season === 2026 && recapRound === 0
    ? [...new Set([...byes, ...preview.flatMap(matchup => matchup.teams)].map(manager))]
        .filter(name => Object.hasOwn(opening2026TeamFacts, name))
        .map(name => ({ name, fact: opening2026TeamFacts[name] }))
    : []

  return {
    editionWeek: recapRound ? lastRegularWeek + recapRound : firstPlayoffWeek,
    recapLabel: rounds[recapRound - 1],
    previewLabel: rounds[previewRound - 1],
    results, preview, byes, facts: facts.slice(0, 2), openingTeamFacts,
  }
}
