import React, { useEffect, useMemo, useRef, useState } from 'react';
import './playoffOddsChart.css';

const colors = ['#62efd1', '#f5be65', '#77bfff', '#f58cc0', '#aadb65', '#bfa0ff', '#f08775', '#adbaff', '#54caa1', '#de9c62', '#aab7c9', '#dc97f4'];
const dashPatterns = ['', '', '9 4', '', '', '12 5', '', '10 6', '3 5', '12 4 3 4', '4 5', '14 5 3 5'];
const formatPercent = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format;

function readHistory(history) {
  return Object.entries(history?.snapshots || {})
    .map(([key, snapshot]) => ({
      week: Number(snapshot.weekCompleted ?? key),
      trials: snapshot.simulations,
      teams: new Map((snapshot.results || []).flatMap(team => {
        const percent = Number.isFinite(team.playoffCount) && snapshot.simulations > 0
          ? 100 * team.playoffCount / snapshot.simulations : team.playoffPct;
        return team.name && Number.isFinite(percent) && percent >= 0 && percent <= 100
          ? [[team.name, { percent, count: team.playoffCount }]] : [];
      }))
    }))
    .filter(entry => Number.isInteger(entry.week) && entry.week >= 0 && entry.teams.size)
    .sort((a, b) => a.week - b.week);
}

export default function PlayoffOddsChart({ history }) {
  const chart = useRef(null);
  const [width, setWidth] = useState(0);
  const [selectedWeek, setSelectedWeek] = useState(null);
  const [focusedTeam, setFocusedTeam] = useState(null);
  const weeks = useMemo(() => readHistory(history), [history]);
  const names = useMemo(() => [...new Set(weeks.flatMap(week => [...week.teams.keys()]))]
    .sort((a, b) => a.localeCompare(b)), [weeks]);
  const first = weeks[0];
  const latest = weeks.at(-1);
  const hasHistory = Boolean(latest);
  const selected = weeks.find(entry => entry.week === selectedWeek) || latest;
  const focus = names.includes(focusedTeam) ? focusedTeam : null;

  useEffect(() => {
    if (!hasHistory || !chart.current) return;
    const node = chart.current;
    const update = () => setWidth(node.clientWidth);
    const observer = new ResizeObserver(update);
    observer.observe(node);
    update();
    return () => observer.disconnect();
  }, [hasHistory]);

  if (!latest) return <section className="card playoff-odds-history">
    <h2>Playoff odds history</h2>
    <p>Weekly odds will appear after the first snapshot is saved.</p>
  </section>;

  const height = width < 500 ? 268 : 340;
  const left = 43;
  const right = width - 18;
  const top = 14;
  const bottom = height - 33;
  const range = latest.week - first.week;
  const x = week => range ? left + (right - left) * (week - first.week) / range : (left + right) / 2;
  const y = percent => bottom - (bottom - top) * percent / 100;
  const ticks = weeks.filter((_, index) => index === 0 || index === weeks.length - 1 ||
    (width > 530 || index % 3 === 0 && index < weeks.length - 2));
  const rankedNames = [...names].sort((a, b) => (selected.teams.get(b)?.percent ?? -1) -
    (selected.teams.get(a)?.percent ?? -1) || a.localeCompare(b));
  const series = names.map((name, index) => {
    const points = weeks.map(week => ({ week: week.week, value: week.teams.get(name) }));
    let previous = false;
    const path = points.map(point => {
      if (!point.value) { previous = false; return ''; }
      const mark = `${previous ? 'L' : 'M'}${x(point.week)},${y(point.value.percent)}`;
      previous = true;
      return mark;
    }).join(' ');
    return { name, path, index };
  });

  function chooseWeek(event) {
    if (event.pointerType === 'touch' && event.type === 'pointermove') return;
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const nearest = weeks.reduce((best, entry) => Math.abs(x(entry.week) - offset) <
      Math.abs(x(best.week) - offset) ? entry : best, first);
    setSelectedWeek(nearest.week);
  }

  return <section className="card playoff-odds-history" aria-labelledby="playoff-odds-history-title">
    <div className="playoff-odds-heading">
      <div>
        <h2 id="playoff-odds-history-title">Playoff odds history</h2>
        <p>{history.season} season · Saved forecasts through Week {latest.week}</p>
      </div>
      <div className="playoff-odds-control">
        <label htmlFor="playoff-odds-week">Completed week</label>
        <select id="playoff-odds-week" value={selected.week} onChange={event => setSelectedWeek(Number(event.target.value))}>
          {weeks.map(entry => <option key={entry.week} value={entry.week}>Week {entry.week}</option>)}
        </select>
      </div>
    </div>
    <div ref={chart} className="playoff-odds-plot">
      {width > left + 18 && <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}
        role="img" aria-label="Weekly playoff chances from zero to one hundred percent"
        onPointerMove={chooseWeek} onPointerDown={chooseWeek}>
        {[0, 25, 50, 75, 100].map(percent => <g key={percent}>
          <line className="playoff-odds-grid" x1={left} x2={right} y1={y(percent)} y2={y(percent)} />
          <text x={left - 8} y={y(percent)} textAnchor="end" dominantBaseline="middle">{percent}%</text>
        </g>)}
        {ticks.map(entry => <text key={entry.week} x={x(entry.week)} y={bottom + 21} textAnchor="middle">W{entry.week}</text>)}
        <line className="playoff-odds-cursor" x1={x(selected.week)} x2={x(selected.week)} y1={top} y2={bottom} />
        {[...series].sort((a, b) => Number(a.name === focus) - Number(b.name === focus)).map(team => {
          const value = selected.teams.get(team.name);
          return <g key={team.name} opacity={focus && focus !== team.name ? 0.15 : 1}>
            <path d={team.path} fill="none" stroke={colors[team.index % colors.length]} strokeWidth={focus === team.name ? 3.5 : 2.25}
              strokeDasharray={dashPatterns[team.index % dashPatterns.length]} />
            {value && <circle cx={x(selected.week)} cy={y(value.percent)} r={focus === team.name ? 5 : 3}
              fill={colors[team.index % colors.length]} />}
          </g>;
        })}
      </svg>}
    </div>
    <div className="playoff-odds-legend" aria-label="Teams and playoff odds">
      {rankedNames.map(name => {
        const value = selected.teams.get(name);
        const colorIndex = names.indexOf(name) % colors.length;
        return <button key={name} type="button" aria-pressed={focus === name} onClick={() => setFocusedTeam(focus === name ? null : name)}
          title={value && Number.isFinite(value.count) && selected.trials > 0
            ? `${value.count.toLocaleString()} of ${selected.trials.toLocaleString()} simulations made playoffs` : undefined}>
          <svg width="20" height="10" aria-hidden="true"><line x1="0" x2="20" y1="5" y2="5"
            stroke={colors[colorIndex]} strokeWidth="3" strokeDasharray={dashPatterns[colorIndex]} /></svg>
          <span>{name}</span><strong>{value ? `${formatPercent(value.percent)}%` : '—'}</strong>
        </button>;
      })}
    </div>
    <p className="playoff-odds-caption">Select a team to highlight its path. The chart uses saved weekly simulations.</p>
  </section>;
}
