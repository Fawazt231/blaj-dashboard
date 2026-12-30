import { buildPlayoffHistoricalContext } from './playoffHistoricalContext.js'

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
  const matchupByRoster = new Map(matchupScores.map(row => [Number(row.roster_id), row]))
  const results = recapRound < 1 ? [] : officialGames.filter(game => game.r === recapRound)
    .flatMap(game => {
      const teams = pair(game)
      if (teams.some(team => !team)) return []
      const archived = playoffHeadToHead(previousPlayoffs, ...teams.map(manager)).games.find(entry =>
        Number(entry.season) === season && Number(entry.week) === lastRegularWeek + recapRound)
      const matchupRows = teams.map(team => matchupByRoster.get(Number(team.roster_id)))
      const scores = teams.map((team, index) => {
        const row = matchupRows[index]
        return row?.custom_points ?? row?.points ??
          (archived && (normalized(archived.awayTeamName) === normalized(manager(team)) ? archived.awayScore : archived.homeScore))
      })
      const officialWinner = byId.get(Number(game.w))
      const verifiedPair = matchupRows.every(row => row?.matchup_id != null) &&
        matchupRows[0].matchup_id === matchupRows[1].matchup_id
      const scoreWinner = scores.every(Number.isFinite) && scores[0] !== scores[1] && (verifiedPair || archived)
        ? teams[scores[0] > scores[1] ? 0 : 1] : undefined
      const winner = officialWinner || scoreWinner
      if (!winner) return []
      return [{ matchId: game.m, teams, winner, scores, official: Boolean(officialWinner) }]
    })
  const winnersByMatch = new Map(results.filter(result => result.matchId != null)
    .map(result => [Number(result.matchId), result.winner]))
  const preview = officialGames.filter(game => game.r === previewRound).flatMap(game => {
    const teams = ['t1', 't2'].map(slot => byId.get(Number(game[slot])) ??
      winnersByMatch.get(Number(game[`${slot}_from`]?.w)))
    if (teams.some(team => !team)) return []
    return [{ teams, history: playoffHeadToHead(previousPlayoffs, ...teams.map(manager)),
      pendingBracket: pair(game).some(team => !team) }]
  })

  const byes = recapRound === 0 ? officialGames.filter(game => game.r === 2).flatMap(game =>
    ['t1', 't2'].filter(slot => !game[`${slot}_from`]).map(slot => byId.get(Number(game[slot]))).filter(Boolean)) : []
  const facts = preview.flatMap(({ teams, history }) => {
    const latest = history.games[0]
    if (latest) {
      const winner = teams.find(team => normalized(manager(team)) === normalized(latest.winner))
      if (winner) {
        const margin = Math.abs(Number(latest.awayScore) - Number(latest.homeScore))
        const opponent = teams.find(team => team !== winner)
        return [`${manager(winner)} beat upcoming opponent ${manager(opponent)} by ${points(margin)} points in their last playoff meeting, the ${latest.season} ${archivedRound(latest).toLowerCase()}.`]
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

  const historic = buildPlayoffHistoricalContext({ archive: previousPlayoffs, results, season,
    week: lastRegularWeek + recapRound, round: recapRound, preview })

  return {
    editionWeek: recapRound ? lastRegularWeek + recapRound : firstPlayoffWeek,
    recapLabel: rounds[recapRound - 1],
    previewLabel: rounds[previewRound - 1],
    results, preview, byes, facts: [...historic.milestoneFacts, ...historic.losingTeamFacts, ...facts.slice(0, 2), ...historic.additionalFacts].filter(Boolean), openingTeamFacts, historic,
    pendingBracket: results.some(result => !result.official) || preview.some(matchup => matchup.pendingBracket),
  }
}
