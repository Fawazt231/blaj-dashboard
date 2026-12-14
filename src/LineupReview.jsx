import React, { useEffect, useMemo, useState } from 'react';
import { analyzeCurrentLineups, summarizeLineups } from './lineupResults';
import './lineupReview.css';

const score = points => (points / 100).toFixed(2);
const result = value => value > 0 ? 'W' : value < 0 ? 'L' : 'T';

function MissedWins({ count, max, tone }) {
  return <div className="lineup-bar-cell">
    <span>{count}</span>
    <span className="lineup-bar-track" aria-hidden="true">
      <span className={`lineup-bar ${tone}`} style={{ width: `${count / max * 100}%` }} />
    </span>
  </div>;
}

export default function LineupReview({ liveData }) {
  const [archive, setArchive] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [season, setSeason] = useState(String(liveData.season));
  const [manager, setManager] = useState(null);
  const [sortBy, setSortBy] = useState('missedOne');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/data/lineup_history.json', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error(`Lineup history returned HTTP ${response.status}`);
        return response.json();
      })
      .then(setArchive)
      .catch(error => { if (error.name !== 'AbortError') setLoadError(true); });
    return () => controller.abort();
  }, []);

  const seasons = useMemo(() => {
    if (!archive) return [];
    const current = analyzeCurrentLineups(liveData, archive.livePositions);
    return [...archive.seasons.filter(item => item.season !== current.season), current]
      .sort((a, b) => b.season - a.season);
  }, [liveData, archive]);

  const selected = season === 'all' ? seasons : seasons.filter(item => String(item.season) === season);
  const games = selected.flatMap(item => item.games);
  const rows = summarizeLineups(games)
    .sort((a, b) => b[sortBy] - a[sortBy] || a.name.localeCompare(b.name));
  const max = Math.max(1, ...rows.map(row => Math.max(row.missedOne, row.missedBoth)));
  const active = rows.find(row => row.name === manager);
  const skipped = selected.reduce((sum, item) => sum + item.skipped, 0);
  const totals = rows.reduce((counts, row) => [counts[0] + row.missedOne, counts[1] + row.missedBoth], [0, 0]);

  return <main className="card lineup-review">
    <div className="lineup-heading">
      <div>
        <h2>Lineup Review</h2>
        <p>Re-score each matchup using the best eligible lineup from the players on each weekly roster.</p>
      </div>
      <label><span id="lineup-season-label">Season</span>
        <select aria-labelledby="lineup-season-label" value={season} onChange={event => { setSeason(event.target.value); setManager(null); }}>
          <option value="all">All available seasons</option>
          {seasons.length
            ? seasons.map(item => <option key={item.season} value={item.season}>{item.season}</option>)
            : <option value={liveData.season}>{liveData.season}</option>}
        </select>
      </label>
    </div>
    {loadError && <p role="alert">Lineup history could not be loaded. Try reopening this tab.</p>}
    {!archive && !loadError && <p role="status">Loading lineup history…</p>}
    {archive && <>
      <div className="lineup-totals">
        <div><strong>{games.length.toLocaleString()}</strong> matchups analyzed</div>
        <div><strong>{totals[0]}</strong> losses flip with one lineup optimized</div>
        <div><strong>{totals[1]}</strong> results flip with both optimized</div>
      </div>
      <p className="lineup-note">
        {season === 'all' ? 'Regular-season coverage starts in 2019.' : `Regular season through Week ${selected[0]?.throughWeek || 0}.`}
        {skipped > 0 && ` ${skipped} matchups omitted because the lineup data could not be verified.`}
        {' '}Select a manager to see which results changed.
      </p>
      <div className="table-container" tabIndex={0} aria-label="Lineup comparison standings">
        <table className="data-table lineup-table">
          <thead><tr>
            <th scope="col">Manager</th>
            <th scope="col">Games</th>
            <th scope="col">Actual wins</th>
            <th scope="col">Wins vs. actual</th>
            <th scope="col" aria-sort={sortBy === 'missedOne' ? 'descending' : 'none'}>
              <button onClick={() => setSortBy('missedOne')}>Missed wins vs. actual</button>
            </th>
            <th scope="col">Wins vs. optimal</th>
            <th scope="col" aria-sort={sortBy === 'missedBoth' ? 'descending' : 'none'}>
              <button onClick={() => setSortBy('missedBoth')}>Missed wins vs. optimal</button>
            </th>
            <th scope="col" aria-sort={sortBy === 'pointsLeft' ? 'descending' : 'none'}>
              <button onClick={() => setSortBy('pointsLeft')}>Points left</button>
            </th>
          </tr></thead>
          <tbody>{rows.map(row => <tr key={row.name}>
            <th scope="row"><button aria-pressed={manager === row.name} onClick={() => setManager(row.name)}>{row.name}</button></th>
            <td>{row.games}</td><td>{row.actualWins}</td><td>{row.oneWins}</td>
            <td><MissedWins count={row.missedOne} max={max} tone="single" /></td>
            <td>{row.bothWins}</td>
            <td><MissedWins count={row.missedBoth} max={max} tone="double" /></td>
            <td>{score(row.pointsLeft)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {active && <section className="lineup-detail" aria-label={`${active.name} changed results`}>
        <h3>{active.name} · Changed results</h3>
        {active.changes.length === 0 ? <p>No matchup results changed.</p> : <div className="table-container" tabIndex={0} aria-label="Changed matchup scores">
          <table className="data-table lineup-table">
            <thead><tr>
              <th scope="col">Week</th><th scope="col">Opponent</th><th scope="col">Actual</th>
              <th scope="col">Optimal vs. actual</th><th scope="col">Optimal vs. optimal</th>
            </tr></thead>
            <tbody>{active.changes.map(row => <tr key={`${row.season}-${row.week}`}>
              <td>{row.season} · W{row.week}</td><td>{row.opponent.name}</td>
              <td>{result(row.actual)} {score(row.team.actual)}–{score(row.opponent.actual)}</td>
              <td>{result(row.one)} {score(row.team.optimal)}–{score(row.opponent.actual)}</td>
              <td>{result(row.both)} {score(row.team.optimal)}–{score(row.opponent.optimal)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </section>}
      <details className="lineup-method">
        <summary>How lineup optimization works</summary>
        <p>Each team gets its highest-scoring lineup from the weekly Sleeper roster, using actual player points, that season’s starting slots, and each player at most once. Missed wins count real losses that become wins. When both teams optimize, an actual win can also become a loss.</p>
        <p>Sleeper’s weekly snapshots do not show historical IR assignments or lineup-lock timestamps. These are position-legal results from the recorded roster, with exact kickoff availability unverified. Seasons before 2019 lack player-level matchup data in this archive.</p>
      </details>
    </>}
  </main>;
}
