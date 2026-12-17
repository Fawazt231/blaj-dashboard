import React from 'react'
import FileDown from 'lucide-react/dist/esm/icons/file-down'

const seasons = [2026]

export default function RegularSeasonReports() {
  return (
    <ul className="season-report-list" aria-label="Regular season reports">
      {seasons.map(season => {
        const filename = `Blaj-${season}-Regular-Season-Report.pdf`
        return (
          <li key={season}>
            <div>
              <h2>{season} Regular Season Recap</h2>
              <p>Final standings, playoff seeds, and season awards</p>
            </div>
            <a href={`${import.meta.env.BASE_URL}reports/${filename}`} download={filename}
              aria-label={`Download the ${season} regular season recap PDF`}>
              <FileDown size={17} aria-hidden="true" /> Download PDF
            </a>
          </li>
        )
      })}
    </ul>
  )
}
