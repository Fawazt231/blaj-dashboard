const normalizeName = value => String(value || '').trim().toLowerCase();

function allPlayWinShare(name, scores) {
  const teamScore = scores.get(name);
  let wins = 0;
  for (const [opponent, score] of scores) {
    if (opponent === name) continue;
    if (teamScore > score) wins += 1;
    else if (teamScore === score) wins += 0.5;
  }
  return wins / (scores.size - 1);
}

export function buildLuckHistory(matchLog) {
  const seasons = new Map();
  for (const game of matchLog || []) {
    const season = Number(game.season);
    const week = Number(game.week);
    if (!Number.isInteger(season) || !Number.isInteger(week) || week < 1) continue;
    if (String(game.game_type || 'regular').toLowerCase() !== 'regular') continue;
    const weeks = seasons.get(season) || new Map();
    const games = weeks.get(week) || [];
    games.push(game);
    weeks.set(week, games);
    seasons.set(season, weeks);
  }

  const history = [];
  for (const [season, weeks] of seasons) {
    const records = new Map();
    for (const [week, games] of [...weeks].sort(([a], [b]) => a - b)) {
      const scores = new Map();
      const results = new Map();
      for (const game of games) {
        const winner = normalizeName(game.winner);
        for (const side of ['away', 'home']) {
          const team = game[`${side}TeamName`];
          const name = normalizeName(team);
          const score = Number(game[`${side}Score`]);
          if (!name || game[`${side}Score`] == null || !Number.isFinite(score)) continue;
          scores.set(name, score);
          results.set(name, { team, won: winner === name });
        }
      }
      if (scores.size < 2) continue;

      for (const [name, { team, won }] of results) {
        const record = records.get(name) || {
          season, canonical_name: team, wins: 0, expectedGames: 0, expectedWins: 0
        };
        record.wins += Number(won);
        record.expectedWins += allPlayWinShare(name, scores);
        record.expectedGames += 1;
        records.set(name, record);
        history.push({
          ...record,
          throughWeek: week,
          expectedLosses: record.expectedGames - record.expectedWins,
          luck: record.wins - record.expectedWins
        });
      }
    }
  }
  return history;
}

export function rankLuckRows(rows) {
  // Equal all-play fractions can differ slightly due to accumulation order.
  const rankValue = row => Math.round(row.luck * 1e10);
  return rows.map(row => ({
    ...row,
    luckiestRank: 1 + rows.filter(other => rankValue(other) > rankValue(row)).length,
    unluckiestRank: 1 + rows.filter(other => rankValue(other) < rankValue(row)).length,
    cohortSize: rows.length
  }));
}

function scoresFromLiveMatchups(matchupsByWeek, throughWeek) {
  const weeklyScores = new Map();

  Object.entries(matchupsByWeek || {}).forEach(([weekValue, pairs]) => {
    const week = Number(weekValue);
    if (!Number.isFinite(week) || week < 1 || week > throughWeek || !Array.isArray(pairs)) return;

    const scores = new Map();
    pairs.forEach(pair => {
      if (!Array.isArray(pair)) return;
      pair.forEach(entry => {
        const team = entry?.team_info || entry;
        const name = normalizeName(team?.canonical_name || team?.display_name);
        const points = Number(entry?.points);
        if (name && Number.isFinite(points)) scores.set(name, points);
      });
    });
    if (scores.size > 1) weeklyScores.set(week, scores);
  });

  return weeklyScores;
}

function scoresFromMatchLog(matchLog, season, throughWeek) {
  const weeklyScores = new Map();

  (matchLog || []).forEach(game => {
    const week = Number(game?.week);
    if (Number(game?.season) !== Number(season) || week < 1 || week > throughWeek) return;
    if (String(game?.game_type || 'regular').toLowerCase() !== 'regular') return;

    if (!weeklyScores.has(week)) weeklyScores.set(week, new Map());
    const scores = weeklyScores.get(week);
    scores.set(normalizeName(game.awayTeamName), Number(game.awayScore || 0));
    scores.set(normalizeName(game.homeTeamName), Number(game.homeScore || 0));
  });

  return weeklyScores;
}

export function calculateLuckRows(standings, {
  matchupsByWeek = {},
  matchLog = [],
  season,
  throughWeek = 0
} = {}) {
  const liveScores = scoresFromLiveMatchups(matchupsByWeek, throughWeek);
  const weeklyScores = liveScores.size > 0
    ? liveScores
    : scoresFromMatchLog(matchLog, season, throughWeek);

  return (standings || []).map(team => {
    const name = normalizeName(team.canonical_name || team.display_name);
    let expectedWins = 0;
    let expectedGames = 0;

    weeklyScores.forEach(scores => {
      if (!scores.has(name) || scores.size < 2) return;
      expectedWins += allPlayWinShare(name, scores);
      expectedGames += 1;
    });

    return {
      ...team,
      expectedWins,
      expectedLosses: expectedGames - expectedWins,
      expectedGames,
      luck: Number(team.wins || 0) - expectedWins
    };
  });
}
