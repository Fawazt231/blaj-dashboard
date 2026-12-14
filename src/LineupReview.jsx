import React, { useEffect, useMemo, useRef, useState } from 'react';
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

function SwapList({ heading, players, names }) {
  return <div>
    <h5>{heading}</h5>
    {players.length ? <ul>{players.map(player => <li key={player.id}>
      <span><small>{player.slot}</small> {names[player.id] || player.id}</span>
      <span>{score(player.points)} pts</span>
    </li>)}</ul> : <p>None</p>}
  </div>;
}

function TeamSwaps({ team, names }) {
  return <section className="lineup-swap-team" aria-label={`${team.name} lineup swaps`}>
    <header>
      <h4>{team.name}</h4>
      <span>{score(team.actual)} → {score(team.optimal)} <strong>+{score(team.optimal - team.actual)}</strong></span>
    </header>
    {team.swapsIn.length || team.swapsOut.length
      ? <div className="lineup-swap-lists">
        <SwapList heading="Start" players={team.swapsIn} names={names} />
        <SwapList heading="Bench" players={team.swapsOut} names={names} />
      </div>
      : <p>No starter changes.</p>}
  </section>;
}

export default function LineupReview({ liveData }) {
  const [archive, setArchive] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [season, setSeason] = useState(String(liveData.season));
  const [manager, setManager] = useState(null);
  const [sortBy, setSortBy] = useState('missedOne');
  const [changedOnly, setChangedOnly] = useState(false);
  const [expanded, setExpanded] = useState(null);
  const detail = useRef(null);

  useEffect(() => {
    if (manager) detail.current?.focus();
  }, [manager]);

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
  const matchups = (active?.matchups || [])
    .filter(row => !changedOnly || row.actual !== row.one || row.actual !== row.both)
    .sort((a, b) => b.season - a.season || b.week - a.week);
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
        {' '}Select a manager to see matchup scores and player swaps for both teams.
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
            <th scope="row"><button aria-pressed={manager === row.name} onClick={() => {
              setManager(row.name);
              setExpanded(null);
              if (manager === row.name) detail.current?.focus();
            }}>{row.name}</button></th>
            <td>{row.games}</td><td>{row.actualWins}</td><td>{row.oneWins}</td>
            <td><MissedWins count={row.missedOne} max={max} tone="single" /></td>
            <td>{row.bothWins}</td>
            <td><MissedWins count={row.missedBoth} max={max} tone="double" /></td>
            <td>{score(row.pointsLeft)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {active && <section className="lineup-detail" ref={detail} tabIndex={-1} aria-labelledby="lineup-matchups-heading">
        <div className="lineup-heading">
          <h3 id="lineup-matchups-heading">{active.name} · Matchups</h3>
          <label className="lineup-changed-filter">
            <input type="checkbox" checked={changedOnly} onChange={event => setChangedOnly(event.target.checked)} />
            Only changed results
          </label>
        </div>
        {matchups.length === 0 ? <p>No matchup results changed.</p> : <div className="table-container" tabIndex={0} aria-label="Matchup scores and lineup swaps">
          <table className="data-table lineup-table">
            <thead><tr>
              <th scope="col">Week</th><th scope="col">Opponent</th><th scope="col">Actual</th>
              <th scope="col">Optimal vs. actual</th><th scope="col">Optimal vs. optimal</th>
            </tr></thead>
            <tbody>{matchups.map(row => {
              const key = `${row.season}-${row.week}`;
              const open = expanded === key;
              return <React.Fragment key={key}>
                <tr>
                  <td className="lineup-matchup-week">
                    {row.season} · W{row.week}
                    <button aria-expanded={open} aria-label={`Lineup swaps for ${row.season} Week ${row.week} against ${row.opponent.name}`}
                      onClick={() => setExpanded(open ? null : key)}>{open ? 'Hide swaps' : 'Show swaps'}</button>
                  </td><td>{row.opponent.name}</td>
                  <td>{result(row.actual)} {score(row.team.actual)}–{score(row.opponent.actual)}</td>
                  <td>{result(row.one)} {score(row.team.optimal)}–{score(row.opponent.actual)}</td>
                  <td>{result(row.both)} {score(row.team.optimal)}–{score(row.opponent.optimal)}</td>
                </tr>
                {open && <tr><td colSpan={5} className="lineup-swaps-cell">
                  <div className="lineup-swap-grid">
                    <TeamSwaps team={row.team} names={archive.playerNames} />
                    <TeamSwaps team={row.opponent} names={archive.playerNames} />
                  </div>
                </td></tr>}
              </React.Fragment>;
            })}</tbody>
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
