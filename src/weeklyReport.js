import jsPDF from 'jspdf'
import html2canvas from 'html2canvas'
import { buildLuckHistory, calculateLuckRows, rankLuckRows } from './luckIndex'
import { buildHistoricalContext, getHeadToHeadWinStreak, mergeCurrentSeasonRegularGames, shouldShowCohortTable } from './historicalContext'
import { buildSimulationSpotlight } from './simulationSpotlight'
import { buildPlayoffNewsletter } from './playoffNewsletter'

const C = { ink:'#111827', paper:'#f7f3ea', gold:'#d97706', green:'#047857', playoffBg:'#dcfce7', red:'#b91c1c', blue:'#1d4ed8', muted:'#6b7280', line:'#d6d3d1' }
const esc = (value = '') => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;')
const score = value => Number(value || 0).toFixed(2)
const pct = value => `${Number(value || 0).toFixed(1)}%`
const teamName = team => team?.team_name || team?.canonical_name || 'Unknown Team'
const managerName = team => team?.canonical_name || team?.display_name || teamName(team)
const section = label => `<div style="border-top:2px solid ${C.ink};border-bottom:1px solid ${C.ink};padding:7px 0 6px;margin-bottom:9px;font-family:Arial,sans-serif;font-size:8px;font-weight:900;letter-spacing:1.2px;color:${C.gold};text-transform:uppercase;">${esc(label)}</div>`

const liveGames = (liveData, week, season) => (liveData?.matchups_by_week?.[String(week)] || [])
  .filter(pair => Array.isArray(pair) && pair.length >= 2)
  .map(pair => {
    const away = pair[0].team_info || pair[0]
    const home = pair[1].team_info || pair[1]
    const awayScore = Number(pair[0].points || 0)
    const homeScore = Number(pair[1].points || 0)
    const awayWon = awayScore >= homeScore
    return { awayTeamName:managerName(away), homeTeamName:managerName(home), awayScore, homeScore, winner:managerName(awayWon ? away : home), loser:managerName(awayWon ? home : away), season, week, game_type:'regular' }
  })

const playoffRound = (season, week) => {
  const rounds = Number(season) <= 2020
    ? { 14:'Quarters', 15:'Semis', 16:'Finals' }
    : { 15:'Quarters', 16:'Semis', 17:'Finals' }
  return rounds[Number(week)] || 'Playoffs'
}

const matchupHistory = (log, a, b) => {
  const games = log.filter(game => {
    const away = String(game.awayTeamName||'').toLowerCase()
    const home = String(game.homeTeamName||'').toLowerCase()
    const ma = String(a||'').toLowerCase()
    const mb = String(b||'').toLowerCase()
    return (away===ma && home===mb) || (away===mb && home===ma)
  }).sort((x,y) => Number(y.season)-Number(x.season) || Number(y.week)-Number(x.week))
  const lastFive=games.slice(0,5)
  const wins=name => lastFive.filter(game => String(game.winner||'').toLowerCase()===String(name||'').toLowerCase()).length
  const aWins=wins(a), bWins=wins(b)
  const lastFiveText=aWins>bWins?`${a} ${aWins}-${bWins}`:bWins>aWins?`${b} ${bWins}-${aWins}`:`Tied ${aWins}-${bWins}`
  const streak=getHeadToHeadWinStreak(log,a,b)
  if(streak) return { lastFiveText, note:`${streak.team} has won ${streak.wins} straight meetings` }
  const playoff=games.find(game => String(game.game_type||'').toLowerCase()==='playoff' || game.is_championship)
  if(playoff) return { lastFiveText, note:`${playoff.season} ${playoffRound(playoff.season,playoff.week)} rematch` }
  const closest=[...games].sort((x,y)=>Number(x.margin||99)-Number(y.margin||99))[0]
  if(closest && Number(closest.margin||99)<=3) return { lastFiveText, note:`Closest game: ${closest.winner||'Tie'} won by ${score(closest.margin)} - ${closest.season} W${closest.week}` }
  const blowout=[...games].sort((x,y)=>Number(y.margin||0)-Number(x.margin||0))[0]
  if(blowout && Number(blowout.margin||0)>=35) return { lastFiveText, note:`Biggest blowout: ${blowout.winner||'Winner'} won by ${score(blowout.margin)} - ${blowout.season} W${blowout.week}` }
  return { lastFiveText, note:'' }
}

const ordinal = value => {
  const n=Number(value), mod100=n%100
  if(mod100>=11&&mod100<=13)return `${n}th`
  return `${n}${n%10===1?'st':n%10===2?'nd':n%10===3?'rd':'th'}`
}
const extremeRank = item => {
  const word=Number(item.rank)===1?'':Number(item.rank)===2?'second-':Number(item.rank)===3?'third-':`${ordinal(item.rank)}-`
  return `${word}${item.direction}`
}

const joinNames = names => {
  if(names.length<=1)return names[0]||''
  if(names.length===2)return `${names[0]} and ${names[1]}`
  return `${names.slice(0,-1).join(', ')}, and ${names.at(-1)}`
}

const groupedStreakCandidates = streaks => {
  const groups=new Map()
  ;(streaks||[]).forEach(item=>{
    const id=[item.streak,item.sampleSize,item.madePlayoffs,item.finalists,item.champions].join('|')
    if(!groups.has(id))groups.set(id,[])
    groups.get(id).push(item)
  })
  return [...groups.values()].map(items=>{
    const first=items[0]
    const names=items.map(item=>item.team).sort()
    const subject=joinNames(names)
    const opening=names.length>1?`${subject}: ${first.streak} straight wins each.`:`${subject}: ${first.streak} straight wins.`
    const context=first.sampleSize
      ?` Across ${first.sampleSize} prior team-seasons with a ${first.streak}-game winning streak at any point, ${first.madePlayoffs} made the playoffs, ${first.finalists} reached the Finals, and ${first.champions} won titles.`
      :` This is the first single-season streak of that length in league history.`
    return {team:subject,text:`${opening}${context}`,score:98+first.streak/100}
  })
}

const groupedPointsAllowedCandidates = (items, recapWeek) => {
  const groups=new Map()
  ;(items||[]).forEach(item=>{
    if(!groups.has(item.direction))groups.set(item.direction,[])
    groups.get(item.direction).push(item)
  })
  return [...groups.values()].map(group=>{
    const sorted=[...group].sort((a,b)=>a.rank-b.rank||a.team.localeCompare(b.team))
    const details=sorted.map(item=>`${item.team} ranks ${ordinal(item.rank)}-${item.direction} (${score(item.pointsAllowed)})`).join('; ')
    return {
      team:sorted.map(item=>item.team).join(', '),
      text:`Points allowed through Week ${recapWeek}: ${details}, among ${sorted[0].total} team-seasons.`,
      score:97-Math.min(...sorted.map(item=>item.rank))/100
    }
  })
}

const compactHistoricalMarkup = (context, recapWeek, season) => {
  const showCohorts=shouldShowCohortTable(context.cohorts)
  const table=[...context.tables].sort((a,b)=>{
    const aRank=Math.min(...a.rows.map((row,index)=>row.season===season?index+1:99))
    const bRank=Math.min(...b.rows.map((row,index)=>row.season===season?index+1:99))
    return aRank-bRank||a.label.localeCompare(b.label)
  })[0]
  const ranking=table?`<div><div style="font-family:Arial,sans-serif;font-size:5.8px;font-weight:900;color:${C.muted};text-transform:uppercase;margin-bottom:3px;">${esc(table.label)} by PF</div>${table.rows.map((item,index)=>`<div style="min-height:20px;display:grid;grid-template-columns:13px 1fr 43px 1.55fr;gap:4px;align-items:center;padding:2px 0;box-sizing:border-box;border-bottom:1px solid ${C.line};background:${item.season===season?C.playoffBg:'transparent'};font-family:Arial,sans-serif;font-size:5.5px;line-height:1.15;"><strong style="color:${C.gold};">${index+1}</strong><strong>${esc(item.team)} '${String(item.season).slice(-2)}</strong><span style="text-align:right;font-weight:800;">${score(item.pf)}</span><span style="text-align:right;">${esc(item.outcome)}</span></div>`).join('')}</div>`:!showCohorts?`<div><div style="font-family:Arial,sans-serif;font-size:5.8px;font-weight:900;color:${C.muted};text-transform:uppercase;margin-bottom:3px;">This season in the record book</div>${context.annotations.map(item=>`<div style="min-height:27px;padding:4px 0;border-bottom:1px solid ${C.line};font-family:Arial,sans-serif;font-size:6px;"><strong>${esc(item.team)}</strong> · ${ordinal(item.displayRank)}-${item.direction} of ${item.total} (${score(item.pf)} PF)</div>`).join('')}</div>`:''

  const cohorts=showCohorts?`<div><div style="font-family:Arial,sans-serif;font-size:5.8px;font-weight:900;color:${C.muted};text-transform:uppercase;margin-bottom:3px;">What these records have meant</div><div style="display:grid;grid-template-columns:29px 1.15fr 47px 1.5fr;gap:4px;padding-bottom:3px;border-bottom:1px solid ${C.ink};font-family:Arial,sans-serif;font-size:5px;font-weight:900;color:${C.muted};text-transform:uppercase;"><span>Start</span><span>Current</span><span style="text-align:right;">Playoffs</span><span style="text-align:right;">Champions</span></div>${context.cohorts.map(item=>`<div style="min-height:20px;display:grid;grid-template-columns:29px 1.15fr 47px 1.5fr;gap:4px;align-items:center;padding:2px 0;box-sizing:border-box;border-bottom:1px solid ${C.line};font-family:Arial,sans-serif;font-size:5.1px;line-height:1.15;"><strong style="color:${C.gold};">${esc(item.record)}</strong><strong>${esc(item.teams.join(', '))}</strong><span style="text-align:right;font-weight:800;">${pct(item.playoffPct)}</span><span style="text-align:right;">${item.championTeams.length?esc(item.championTeams.join(', ')):'None'}</span></div>`).join('')}</div>`:''

  const candidates=[
    ...context.milestones.map(item=>({team:item.team,text:item.text,score:100})),
    ...groupedStreakCandidates(context.winStreaks),
    ...groupedPointsAllowedCandidates(context.pointsAllowedExtremes,recapWeek),
    ...context.stretchExtremes.map(item=>({team:item.team,text:`${item.team}: ${extremeRank(item)} ${item.length}-week stretch in league history (${score(item.points)} PF, Weeks ${item.startWeek}-${item.endWeek}).`,score:96-item.rank+item.length/100})),
    ...context.weeklyExtremes.map(item=>({team:item.team,text:`${item.team}: ${extremeRank(item)} franchise score (${score(item.score)}) across ${item.total} regular-season games.`,score:95-item.rank})),
    ...context.allTimeStandingsMovements.map(item=>({team:item.team,text:`${item.team} moved from ${ordinal(item.from)} to ${ordinal(item.to)} in the all-time regular-season standings${item.passed.length?`, passing ${item.passed.join(', ')}`:''} (${item.wins}-${item.losses}${item.ties?`-${item.ties}`:''}, ${(item.winPct*100).toFixed(1)}%).`,score:87+item.positions*2+Math.max(0,6-item.to)})),
    ...context.annotations.map(item=>({team:item.team,text:`${item.team}: ${ordinal(item.displayRank)}-${item.direction} of ${item.total} starts (${score(item.pf)} PF).`,score:80-item.displayRank}))
  ].sort((a,b)=>b.score-a.score||a.team.localeCompare(b.team))
  const facts=[],seen=new Set()
  candidates.forEach(item=>{const id=String(item.text||'').toLowerCase();if(facts.length<3&&!seen.has(id)){seen.add(id);facts.push(item)}})
  const historyColumns=table&&showCohorts?'1fr 1fr':'minmax(0,1fr)'
  return `<div style="margin-top:5px;">${section(`Historical context | through Week ${recapWeek}`)}</div><div style="display:grid;grid-template-columns:${historyColumns};gap:20px;">${ranking}${cohorts}</div>${facts.length?`<div style="display:grid;grid-template-columns:repeat(${facts.length},1fr);gap:10px;margin-top:6px;">${facts.map(item=>`<div style="min-height:32px;padding:5px 7px;border-top:2px solid ${C.ink};background:#fffdf8;font-size:5.7px;line-height:1.3;"><strong>${esc(item.text)}</strong></div>`).join('')}</div>`:''}`
}

const playoffHistoryMarkup = ({ tables, resumes, archivedGames, averageFact }) => {
  const compact = tables.length === 1 && resumes.length > 0 && resumes.length <= 2
  const columns = compact ? 'minmax(0,1fr) 58px 58px 46px 36px' : '1fr repeat(4,104px)'
  return `
  <div style="display:grid;grid-template-columns:${compact ? '1fr 1fr' : '1fr'};gap:${compact ? '18px' : '0'};">
  ${tables.length || averageFact ? `
    <div style="min-width:0;margin-top:16px;">
    ${section('Playoff record book')}
    ${averageFact ? `<div style="font-size:12px;line-height:1.3;margin:0 0 9px;color:${C.ink};"><strong>${esc(averageFact)}</strong></div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(${Math.max(1,tables.length)},minmax(0,1fr));gap:18px;">
      ${tables.map(table => `
        <div style="min-width:0;">
          <div style="font-size:15px;font-weight:900;">${esc(table.title)}</div>
          <div style="font:10px Arial;color:${C.muted};margin:3px 0 6px;">Top five of ${table.size} archived ${table.measure === 'Margin' ? 'games' : 'scores'}</div>
          <div style="display:grid;grid-template-columns:15px minmax(0,1fr) 68px 44px;gap:5px;align-items:end;font:800 9px Arial;color:${C.muted};padding:3px 0;border-bottom:1px solid ${C.ink};">
            <span>#</span><span>${table.measure === 'Margin' ? 'MATCHUP' : 'MANAGER'}</span><span>YEAR / ROUND</span><span style="text-align:right;">${esc(table.measure.toUpperCase())}</span>
          </div>
          ${table.rows.map(row => `
            <div style="display:grid;grid-template-columns:15px minmax(0,1fr) 68px 44px;gap:5px;align-items:center;padding:5px 0;border-bottom:1px solid ${C.line};font:10px Arial;background:${row.current ? C.playoffBg : 'transparent'};font-weight:${row.current ? 800 : 400};">
              <span>${row.rank}</span><span>${esc(row.label)}${row.outcome ? ` (${row.outcome})` : ''}</span>
              <span>${row.year} ${esc(row.stage)}</span><span style="text-align:right;">${score(row.value)}</span>
            </div>`).join('')}
        </div>`).join('')}
    </div></div>` : ''}
  ${resumes.length ? `
    <div style="min-width:0;margin-top:16px;">
    ${section('Playoff resumes')}
    <div style="font:10px Arial;color:${C.muted};margin-bottom:4px;">Championship-bracket history · ${archivedGames} archived league games</div>
    <div style="display:grid;grid-template-columns:${columns};gap:5px;align-items:end;font:800 9px Arial;color:${C.muted};padding:4px 0;border-bottom:1px solid ${C.ink};">
      <span>MANAGER</span><span>PLAYOFF${compact ? '<br/>' : ' '}W–L</span><span>SEMIFINAL${compact ? '<br/>' : ' '}W–L</span><span>FINALS${compact ? '<br/>' : ' '}REACHED</span><span>TITLES</span>
    </div>
    ${resumes.map(row => `
      <div style="display:grid;grid-template-columns:${columns};gap:5px;padding:5px 0;border-bottom:1px solid ${C.line};font:11px Arial;">
        <strong>${esc(row.name)}</strong><span>${esc(row.record)}</span><span>${esc(row.semis)}</span><span>${row.finals}</span><span>${row.titles}</span>
      </div>`).join('')}
    </div>
  ` : ''}
  </div>
  `
}

const playoffMarkup = ({ editionWeek, recapLabel, previewLabel, preview, results, byes, facts, openingTeamFacts, pendingBracket, historic }, season) => `
  <div style="display:flex;justify-content:space-between;align-items:center;">
    <img src="/league_logo.jpg" alt="Blaj league logo" style="width:48px;height:48px;object-fit:cover;" />
    <div style="font-size:48px;font-weight:900;">BLAJ WEEKLY</div>
    <div style="font:800 11px Arial;color:${C.gold};">WEEK ${editionWeek} | ${season}</div>
  </div>
  <div style="margin-top:12px;">${section('Playoff edition')}</div>
  <div style="font-size:39px;font-weight:900;line-height:1.1;margin:16px 0 ${recapLabel ? 13 : 20}px;">
    ${esc((recapLabel && `${recapLabel} recap`) || `${previewLabel} preview`)}
  </div>
  ${recapLabel ? section('Playoff results') : ''}
  <div style="display:grid;grid-template-columns:repeat(${Math.max(1,results.length)},minmax(0,1fr));gap:20px;">
  ${results.map(({ teams, scores, winner }) => `
    <div style="padding:${recapLabel ? 8 : 11}px 0;border-bottom:1px solid ${C.line};">
      <div style="font-size:18px;font-weight:900;">${esc(teamName(winner))} ${recapLabel === 'Final' ? 'wins the title' : 'advances'}</div>
      <div style="font:12px Arial;margin-top:5px;">${teams.map((team, index) =>
        `${esc(teamName(team))}${Number.isFinite(scores[index]) ? ` ${score(scores[index])}` : ''}`).join(' · ')}</div>
    </div>`).join('')}
  </div>
  ${recapLabel && !results.length ? '<p>Final playoff results are pending.</p>' : ''}
  ${pendingBracket ? `<div style="font:11px Arial;color:${C.muted};margin-top:10px;">Advancing teams based on finalized scores. Sleeper’s bracket update is pending.</div>` : ''}

  ${previewLabel ? `
    <div style="margin-top:${recapLabel ? 16 : 22}px;">${section(`${previewLabel} matchups`)}</div>
    <div style="display:grid;grid-template-columns:repeat(${recapLabel ? Math.max(1,preview.length) : 1},minmax(0,1fr));gap:${recapLabel ? '20px' : '0'};">
    ${preview.map(({ teams, history }) => `
      <div style="padding:${recapLabel ? '8px 0 9px' : '12px 0 15px'};border-bottom:1px solid ${C.line};">
        <div style="font-size:20px;font-weight:900;">${esc(teamName(teams[0]))} vs. ${esc(teamName(teams[1]))}</div>
        <div style="font:800 12px Arial;color:${C.muted};margin-top:6px;">
          Playoff H2H · ${history.games.length ? `${history.leftWins}–${history.rightWins}${history.games.length > history.leftWins + history.rightWins ? `–${history.games.length - history.leftWins - history.rightWins}` : ''}` : 'First meeting in the league archive'}
        </div>
      </div>`).join('')}
    </div>
    ${preview.length ? '' : '<p>Playoff matchups are pending.</p>'}
  ` : ''}
  ${byes.length ? `<div style="font:12px Arial;padding:12px 0;"><strong>First-round byes</strong> · ${byes.map(team => esc(teamName(team))).join(', ')}</div>` : ''}
  ${facts.length ? `
    <div style="margin-top:${recapLabel ? 16 : 22}px;">${section('Playoff fun facts')}</div>
    <div style="display:grid;grid-template-columns:repeat(${recapLabel && facts.length>1 ? 2 : 1},minmax(0,1fr));gap:7px 12px;">
    ${facts.map(fact => `<div data-playoff-fact style="font-size:14px;line-height:1.4;padding:${recapLabel ? '6px 10px' : '8px 10px'};margin-bottom:${recapLabel ? '0' : '7px'};background:#fffdf8;border-left:3px solid ${C.gold};">${esc(fact)}</div>`).join('')}
    </div>
  ` : ''}
  ${playoffHistoryMarkup(historic)}
  ${openingTeamFacts.length ? `
    <div style="margin-top:22px;">${section('Six teams, six playoff stories')}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 20px;">
      ${openingTeamFacts.map(({ name, fact }) => `
        <div style="padding:9px 0;border-bottom:1px solid ${C.line};">
          <div style="font:800 11px Arial;color:${C.gold};">${esc(name)}</div>
          <div style="font-size:13px;line-height:1.35;margin-top:4px;">${esc(fact)}</div>
        </div>`).join('')}
    </div>
  ` : ''}
  <div data-playoff-footer style="position:absolute;left:48px;right:48px;bottom:15px;border-top:1px solid ${C.ink};padding-top:6px;font:9px Arial;color:${C.muted};">BLAJ WEEKLY · PLAYOFF EDITION</div>
`

async function fetchPlayoffRows(url) {
  try {
    const response = await fetch(url)
    if (response.ok) {
      const data = await response.json()
      if (Array.isArray(data)) return data
    }
  } catch (error) {
    console.warn('Could not load Sleeper playoff data', error)
  }
  return []
}

async function saveNewsletter(report, filename) {
  const shell=document.createElement('div');shell.style.position='absolute';shell.style.left='-10000px';shell.style.top='0';shell.appendChild(report);document.body.appendChild(shell)
  try{
    if(document.fonts?.ready)await document.fonts.ready
    const footer = report.querySelector('[data-playoff-footer]')
    if (footer) {
      const facts = [...report.querySelectorAll('[data-playoff-fact]')]
      while (facts.length > 2 && footer.previousElementSibling.getBoundingClientRect().bottom >
        footer.getBoundingClientRect().top - 30) {
        facts.pop().remove()
      }
    }
    const canvas=await html2canvas(report,{scale:3,backgroundColor:C.paper,useCORS:true,logging:false})
    const pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true})
    pdf.addImage(canvas.toDataURL('image/png'),'PNG',0,0,210,297,undefined,'FAST')
    pdf.save(filename)
  }finally{document.body.removeChild(shell)}
}

export async function downloadWeeklyNewsletter({ liveData, excelData, simResults, currentMatchups, selectedWeek, getH2HRecord, leagueId }) {
  const currentWeek=Number(liveData?.current_week||1)
  const recapWeek=Math.max(1,currentWeek-1)
  const regularWeeks=Number(liveData?.total_weeks||14)
  const completedWeek=Number(liveData?.lineupCompletedWeek ?? recapWeek)
  const season=Number(liveData?.season||2026)
  const log=excelData?.MatchLog_PlayoffIncluded||[]
  const report=document.createElement('section')
  report.setAttribute('style',`box-sizing:border-box;width:794px;height:1123px;padding:31px 48px 28px;overflow:hidden;position:relative;background:${C.paper};color:${C.ink};font-family:Georgia,"Times New Roman",serif;`)
  if (completedWeek >= regularWeeks && leagueId) {
    const base = `https://api.sleeper.app/v1/league/${leagueId}`
    const [bracket, matchupScores] = await Promise.all([
      fetchPlayoffRows(`${base}/winners_bracket`),
      completedWeek > regularWeeks ? fetchPlayoffRows(`${base}/matchups/${Math.min(completedWeek, regularWeeks + 3)}`) : [],
    ])
    const edition = buildPlayoffNewsletter({ liveData, log, bracket, matchupScores, completedWeek })
    report.innerHTML = playoffMarkup(edition, season)
    return saveNewsletter(report, `Blaj_Playoffs_Week_${edition.editionWeek}.pdf`)
  }

  const previewWeek=Number(selectedWeek||currentWeek)
  const previewMatchups=(currentMatchups||[]).filter(pair=>Array.isArray(pair)&&pair[0]&&pair[1]).slice(0,6)
  const completedLiveGames=Array.from({length:recapWeek},(_,index)=>liveGames(liveData,index+1,season)).flat()
  const contextLog=mergeCurrentSeasonRegularGames(log,completedLiveGames,season)
  const archived=log.filter(game=>Number(game.season)===season&&Number(game.week)===recapWeek)
  const games=(archived.length?archived:liveGames(liveData,recapWeek,season)).slice(0,6)
  const standings=[...(liveData?.standings||[])].sort((a,b)=>Number(a.rank||99)-Number(b.rank||99))
  const teams=new Map(standings.map(team=>[String(team.canonical_name||'').toLowerCase(),team]))
  const display=manager=>teamName(teams.get(String(manager||'').toLowerCase()))
  const playoff=new Set((liveData?.playoff_picture||[]).map(item=>item.team?.canonical_name))
  const danger=new Set((liveData?.punishment_watch||[]).map(item=>item.canonical_name))
  const headlineGame=[...games].sort((a,b)=>Math.max(Number(b.awayScore||0),Number(b.homeScore||0))-Math.max(Number(a.awayScore||0),Number(a.homeScore||0)))[0]
  const headlineManager=headlineGame?(Number(headlineGame.awayScore||0)>=Number(headlineGame.homeScore||0)?headlineGame.awayTeamName:headlineGame.homeTeamName):''
  const headlineTeam=display(headlineManager)
  const luck=calculateLuckRows(standings,{
    matchupsByWeek:liveData?.matchups_by_week,
    matchLog:log,
    season,
    throughWeek:recapWeek,
  })
  const comparableLuck = buildLuckHistory(log).filter(row =>
    row.season < season && row.throughWeek === recapWeek && row.expectedGames === recapWeek
  )
  const completedLuck = luck.filter(row =>
    row.expectedGames === recapWeek && Number(row.wins || 0) + Number(row.losses || 0) + Number(row.ties || 0) === recapWeek
  )
  const showLuckRank = comparableLuck.length > 0 && completedLuck.length === luck.length && luck.length > 0
  const luckRanks = new Map(showLuckRank
    ? rankLuckRows([...comparableLuck, ...completedLuck]).slice(comparableLuck.length)
      .map(row => [row.canonical_name, row.luckiestRank])
    : [])
  const standingsColumns = '20px minmax(0,1fr) 28px 38px 43px 30px' + (showLuckRank ? ' 36px' : '')
  const snapshots=liveData?.playoff_odds_history?.snapshots||{}
  const currentSnapshotEntry=snapshots[String(recapWeek)]||{}
  const previousSnapshotEntry=snapshots[String(recapWeek-1)]||{}
  const currentSnapshot=currentSnapshotEntry.results||simResults||[]
  const previousSnapshot=previousSnapshotEntry.results||[]
  const previousByName=new Map(previousSnapshot.map(item=>[String(item.name||'').toLowerCase(),item]))
  const odds=[...currentSnapshot].sort((a,b)=>Number(b.playoffPct||0)-Number(a.playoffPct||0)).map(item=>({
    ...item,
    delta:Number(item.playoffPct||0)-Number(previousByName.get(String(item.name||'').toLowerCase())?.playoffPct||0),
  }))
  const historical=buildHistoricalContext({log:contextLog,recapGames:games,throughWeek:recapWeek,currentSeason:season})
  const simulationSpotlight=buildSimulationSpotlight({liveData,excelData})

  report.innerHTML=`
    <div style="display:grid;grid-template-columns:48px 1fr 95px;align-items:center;gap:12px;">
      <img src="/league_logo.jpg" alt="Blaj league logo" style="width:44px;height:44px;object-fit:cover;"/>
      <div style="font-size:42px;line-height:1;font-weight:900;text-align:center;">BLAJ WEEKLY</div>
      <div style="font-family:Arial,sans-serif;text-align:right;font-size:8px;line-height:1.7;color:${C.muted};text-transform:uppercase;">Week ${recapWeek} | ${season}<br/>Next: Week ${previewWeek}</div>
    </div>
    <div style="border-top:4px solid ${C.ink};border-bottom:1px solid ${C.ink};margin-top:10px;padding:7px 0 6px;font-family:Arial,sans-serif;font-size:7px;font-weight:800;color:${C.muted};text-transform:uppercase;">The official league intelligence newspaper</div>
    <div style="font-size:30px;line-height:1.05;font-weight:900;margin-top:15px;">${esc(headlineTeam)} owns Week ${recapWeek}</div>
    <div style="font-size:10px;line-height:1.4;color:${C.muted};margin-top:7px;">Week ${recapWeek} is in the books. The playoff outlook reflects the latest results.</div>

    <div style="margin-top:8px;">${section(`Week ${recapWeek} final scores`)}</div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:0 19px;">
      ${games.map(game=>{const winnerScore=Math.max(Number(game.awayScore||0),Number(game.homeScore||0));const loserScore=Math.min(Number(game.awayScore||0),Number(game.homeScore||0));return `<div style="height:30px;border-bottom:1px solid ${C.line};padding:1px 0;box-sizing:border-box;font-family:Arial,sans-serif;"><div style="display:flex;justify-content:space-between;gap:6px;font-size:6.4px;font-weight:900;"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(display(game.winner))}</span><span>${score(winnerScore)}</span></div><div style="display:flex;justify-content:space-between;gap:6px;font-size:6.2px;color:${C.muted};margin-top:2px;"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(display(game.loser))}</span><span>${score(loserScore)}</span></div></div>`}).join('')}
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:11px;height:286px;">
      <div style="padding-right:12px;border-right:1px solid ${C.line};">
        ${section(showLuckRank ? 'Standings & luck index | Rank 1 is luckiest' : 'Standings & luck index')}
        <div style="display:grid;grid-template-columns:${standingsColumns};gap:3px;padding-bottom:5px;border-bottom:1px solid ${C.ink};font-family:Arial,sans-serif;font-size:6px;font-weight:900;color:${C.muted};text-transform:uppercase;"><span>#</span><span>Team</span><span>Rec</span><span style="text-align:right;">PF</span><span>Exp</span><span style="text-align:right;">Luck</span>${showLuckRank ? `<span style="text-align:right;">Hist. rank</span>` : ''}</div>
        ${luck.map(team => {
          const isPlayoff = playoff.has(team.canonical_name)
          const isDanger = danger.has(team.canonical_name)
          const sign = team.luck > 0 ? '+' : ''
          const historicalRank = showLuckRank
            ? `<span style="font-size:6px;text-align:right;">${luckRanks.get(team.canonical_name)}/${comparableLuck.length + luck.length}</span>`
            : ''
          return `<div style="height:20px;display:grid;grid-template-columns:${standingsColumns};gap:3px;align-items:center;border-bottom:1px solid ${C.line};background:${isPlayoff ? C.playoffBg : 'transparent'};font-family:Arial,sans-serif;">
            <strong style="font-size:8px;color:${isDanger ? C.red : isPlayoff ? C.green : C.ink};">${esc(team.rank)}</strong>
            <strong style="font-size:6.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(teamName(team))}</strong>
            <span style="font-size:6px;">${Number(team.wins || 0)}-${Number(team.losses || 0)}</span>
            <span style="font-size:6px;text-align:right;">${score(team.points_for)}</span>
            <span style="font-size:6px;">${team.expectedWins.toFixed(1)}-${team.expectedLosses.toFixed(1)}</span>
            <strong style="font-size:7px;text-align:right;color:${team.luck > .1 ? C.green : team.luck < -.1 ? C.red : C.muted};">${sign}${team.luck.toFixed(1)}</strong>
            ${historicalRank}
          </div>`
        }).join('')}
      </div>
      <div>
        ${section(`Playoff outlook | 10k sims | vs Week ${Math.max(1,recapWeek-1)}`)}
        <div style="display:grid;grid-template-columns:1fr 53px 38px 40px 40px;gap:4px;padding-bottom:5px;border-bottom:1px solid ${C.ink};font-family:Arial,sans-serif;font-size:6px;font-weight:900;color:${C.muted};text-transform:uppercase;"><span>Team</span><span style="text-align:right;">Playoff</span><span style="text-align:right;">Change</span><span style="text-align:right;">Bye</span><span style="text-align:right;">Last</span></div>
        ${odds.map(item=>{const team=teams.get(String(item.name||'').toLowerCase());const tiny=Number(item.playoffCount||0)<100?` (${Number(item.playoffCount||0).toLocaleString()})`:'';const sign=item.delta>0?'+':'';return `<div style="height:20px;display:grid;grid-template-columns:1fr 53px 38px 40px 40px;gap:4px;align-items:center;border-bottom:1px solid ${C.line};font-family:Arial,sans-serif;"><strong style="font-size:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(teamName(team))}</strong><span style="font-size:6px;text-align:right;font-weight:900;">${pct(item.playoffPct)}${tiny}</span><span style="font-size:6px;text-align:right;color:${item.delta>0?C.green:item.delta<0?C.red:C.muted};">${sign}${item.delta.toFixed(1)}</span><span style="font-size:6px;text-align:right;">${pct(item.byePct)}</span><span style="font-size:6px;text-align:right;">${pct(item.lastPct)}</span></div>`}).join('')}
      </div>
    </div>

    ${compactHistoricalMarkup(historical,recapWeek,season)}

    ${simulationSpotlight?`<div style="margin-top:5px;">${section('Simulation spotlight')}</div><div style="min-height:25px;padding:5px 8px;box-sizing:border-box;border-left:3px solid ${C.green};background:#fffdf8;font-size:6.2px;line-height:1.35;"><strong>${esc(simulationSpotlight.text)}</strong> <span style="font-family:Arial,sans-serif;color:${C.muted};">10,000 deterministic trials.</span></div>`:''}

    <div style="margin-top:5px;">${section(`Week ${previewWeek} preview`)}</div>
    <div style="font-size:18px;font-weight:900;margin-top:4px;margin-bottom:3px;">Games to watch</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0 28px;">
      ${previewMatchups.map((pair,index)=>{const rawA=pair[0].team_info||pair[0];const rawB=pair[1].team_info||pair[1];const a=teams.get(String(managerName(rawA)).toLowerCase())||rawA;const b=teams.get(String(managerName(rawB)).toLowerCase())||rawB;const history=matchupHistory(log,managerName(a),managerName(b));const allTime=getH2HRecord(managerName(a),managerName(b));return `<div style="height:54px;padding:3px 0 2px;border-bottom:1px solid ${C.line};box-sizing:border-box;overflow:hidden;"><div style="font-family:Arial,sans-serif;font-size:5.2px;font-weight:900;color:${C.gold};text-transform:uppercase;line-height:1;">Matchup ${index+1}</div><div style="display:grid;grid-template-columns:minmax(0,1fr) 20px minmax(0,1fr);gap:6px;align-items:end;margin-top:2px;"><div style="min-width:0;"><strong style="display:block;font-size:7.5px;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(teamName(a))}</strong><span style="font-family:Arial,sans-serif;font-size:5.5px;color:${C.muted};">${Number(a.wins||0)}-${Number(a.losses||0)}</span></div><span style="font-size:5.2px;text-align:center;color:${C.gold};">vs</span><div style="text-align:right;min-width:0;"><strong style="display:block;font-size:7.5px;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(teamName(b))}</strong><span style="font-family:Arial,sans-serif;font-size:5.5px;color:${C.muted};">${Number(b.wins||0)}-${Number(b.losses||0)}</span></div></div><div style="display:flex;justify-content:space-between;gap:8px;margin-top:2px;font-family:Arial,sans-serif;font-size:5.3px;font-weight:800;line-height:1.1;"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">All-time: ${esc(allTime)}</span><span style="white-space:nowrap;">L5: ${esc(history.lastFiveText)}</span></div>${history.note?`<div style="margin-top:2px;font-family:Arial,sans-serif;font-size:5.2px;line-height:1.1;color:${C.blue};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(history.note)}</div>`:''}</div>`}).join('')}
    </div>
    ${!previewMatchups.length?`<div style="font-size:8px;color:${C.muted};">Matchups are not available yet.</div>`:''}
    <div style="position:absolute;left:48px;right:48px;bottom:15px;border-top:1px solid ${C.ink};padding-top:6px;display:flex;justify-content:space-between;font-family:Arial,sans-serif;font-size:7px;color:${C.muted};text-transform:uppercase;"><span>Blaj Weekly | Week ${recapWeek}</span><span>One-page portrait edition</span></div>
  `

  return saveNewsletter(report, `Blaj_Weekly_Week_${recapWeek}.pdf`)
}
