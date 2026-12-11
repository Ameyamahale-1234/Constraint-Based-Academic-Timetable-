import { useState } from 'react'
import { samplePayload, dirtyPayload, validate, detect } from '../../../engines/E2-constraint-validation/client/validationEngine.js'
import ConflictReport from './ConflictReport.jsx'
import { e1ToPayload, payloadToE1, scheduleFromResult, generateTimetable } from '../e2/bridge.js'

const TABS = ['Steps', 'Data errors', 'Problems', 'Class list']

/** Data Check: validates the academic data, runs the scheduler and re-checks the result for clashes. */
export default function E2({ e2, setE2, e1, wf, go, actions }) {
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('Steps')
  const [log, setLog] = useState([])
  const say = (m) => setLog((l) => [...l, m])
  const p = e2.payload
  const issues = p ? validate(p) : []
  const errors = issues.filter((i) => i.sev === 'error')
  const valid = p && errors.length === 0
  const det = p && e2.schedule ? detect(p, e2.schedule) : null
  const clean = det && det.conflicts.length === 0

  const load = (data, label, mine = false) => { setE2({ payload: data, schedule: null, sent: false, mine }); setLog([`Loaded ${label}.`]) }
  const run = async () => {
    setBusy(true)
    // Your own data: generated and saved in the database (options appear on Generate & Review).
    // Sample data: generated only for this check, nothing is saved.
    say(e2.mine ? 'Generating and saving timetable options from your data…' : 'Generating a trial timetable from the sample (not saved)…')
    const result = e2.mine ? (await actions.generate({}))?.latest?.result : await generateTimetable(payloadToE1(p))
    setBusy(false)
    if (!result) { say('Generation could not be started. See the message at the bottom right.'); return }
    if (!result.success) {
      say(`No timetable could be made. ${(result.errors || []).slice(0, 3).join(' | ')}`)
      return
    }
    const schedule = scheduleFromResult(result)
    setE2({ ...e2, schedule, sent: false })
    say(`${result.options?.length || 1} option(s) generated; ${schedule.length} classes in the recommended one, placed in ${(result.summary.timeMs / 1000).toFixed(1)} s. Final audit: ${result.summary.auditPassed ? 'passed' : 'FAILED'}.`)
  }

  const steps = [
    ['1. Load academic data', p ? 'done' : 'now', 'Courses, faculty, rooms, divisions, time slots and teaching assignments.',
      <><button onClick={() => load(e1ToPayload(e1), 'your academic data', true)}>Load my data</button> <button className="ghost" onClick={() => load(samplePayload(), 'sample data')}>Sample data</button> <button className="ghost" onClick={() => load(dirtyPayload(), 'sample data with errors')}>Sample with errors</button></>],
    ['2. Check the data', !p ? '' : valid ? 'done' : 'now', p ? (valid ? 'All checks passed.' : `${errors.length} error(s) found — see Data errors, then fix them on the Academic data pages.`) : 'Looks for missing values, duplicates, unknown references and impossible workloads.', null],
    ['3. Generate timetable options', !valid ? '' : e2.schedule ? 'done' : 'now', 'The scheduler assigns a teacher, room and time to every class.', valid && !e2.schedule && <button onClick={run} disabled={busy}>{busy ? 'Generating…' : 'Generate'}</button>],
    ['4. Clash re-check', !e2.schedule ? '' : clean ? 'done' : 'now', det ? `${det.conflicts.length} clash(es) found between teachers, rooms, divisions and batches.` : 'Every pair of classes is checked again for teacher, room, division and batch clashes.', null],
    ['5. Review and approve', !clean ? '' : wf.status === 'approved' ? 'done' : 'now', 'Compare the options and publish one.', clean && <button onClick={() => go('generate')}>Review options</button>],
  ]

  return (
    <div>
      <div className="tabs">{TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}
        {t === 'Data errors' && errors.length > 0 ? <span className="tab-count">{errors.length}</span> : null}
        {t === 'Problems' && wf?.result && !wf.result.success ? <span className="tab-count">{(wf.result.errors || []).length}</span> : null}</button>)}</div>

      {tab === 'Steps' && (
        <div className="panel">
          <ol className="pipe">{steps.map(([t, st, d, act]) => (
            <li key={t} className={st}><div><b>{t}</b><div className="muted">{d}</div></div><div>{act}</div></li>))}</ol>
          {wf?.result && !wf.result.success && (
            <div className="cr-alert">
              <span><b>No timetable could be made.</b> {(wf.result.errors || []).length} problem(s) found.</span>
              <button className="danger" onClick={() => setTab('Problems')}>See problems</button>
            </div>
          )}
          {log.length > 0 && <pre className="log">{log.join('\n')}</pre>}
        </div>
      )}

      {tab === 'Data errors' && (!p ? <p className="muted">Load your data on the Steps tab first.</p> : (
        <div>
          <p><span className={'badge ' + (valid ? 'ok' : 'bad')}>{valid ? 'ALL CHECKS PASSED' : errors.length + ' ERRORS'}</span></p>
          <table><thead><tr><th>Where</th><th>Issue</th></tr></thead><tbody>
            {issues.length === 0 && <tr><td colSpan="2" className="empty">No missing values, duplicates or invalid references found.</td></tr>}
            {issues.map((i, k) => <tr key={k}><td>{i.where}</td><td>{i.msg}</td></tr>)}</tbody></table>
        </div>))}

      {tab === 'Problems' && <ConflictReport wf={wf} issues={issues} det={det} onRun={() => setTab('Steps')} />}

      {tab === 'Class list' && (!e2.schedule ? <p className="muted">Generate on the Steps tab first.</p> : (
        <table><thead><tr><th>Class</th><th>Course</th><th>Teacher</th><th>Division</th><th>Batch</th><th>Time</th><th>Room</th></tr></thead><tbody>
          {e2.schedule.map((s) => <tr key={s.id}><td>{s.id}</td><td>{s.course}</td><td>{s.faculty}</td><td>{s.division}</td><td>{s.batch || '-'}</td><td>{s.slot}</td><td>{s.room}</td></tr>)}</tbody></table>))}

    </div>
  )
}
