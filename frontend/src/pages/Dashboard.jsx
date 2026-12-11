import { BookOpen, Users, Building2, GraduationCap, Clock, ClipboardList, Sparkles, ShieldCheck, CheckCircle2, XCircle, Hourglass, CalendarDays, FlaskConical, Timer, MapPin, ArrowRight } from 'lucide-react'
import { LABEL, STEPS, DONE, optionsOf, resultForOption } from '../../../engines/E4-timetable-review/client/workflow.js'
import { publishedResult, myRows, weekSummary, today, isNow } from '../../../engines/E4-timetable-review/client/myView.js'
import { DAY_NAMES } from '../../../engines/E4-timetable-review/client/sheetModel.js'
import IdentityPicker from '../IdentityPicker.jsx'
import DataImport from '../DataImport.jsx'

export default function Dashboard({ user, counts, go, wf, identity, setIdentity, actions }) {
  if (user.role === 'coordinator') return <CoordinatorHome counts={counts} go={go} wf={wf} actions={actions} />
  return <PersonalHome role={user.role} go={go} wf={wf} identity={identity} setIdentity={setIdentity} />
}

function Tile({ icon: Icon, value, label, tone = 'indigo', onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={'tile tone-' + tone} onClick={onClick}>
      <span className="tile-icon"><Icon size={18} /></span>
      <strong>{value}</strong>
      <small>{label}</small>
    </Tag>
  )
}

function CoordinatorHome({ counts, go, wf, actions }) {
  const data = [
    [BookOpen, counts.courses, 'Courses', 'entity:courses', 'indigo'],
    [Users, counts.faculty, 'Faculty', 'entity:faculty', 'teal'],
    [Building2, counts.rooms, 'Rooms & labs', 'entity:rooms', 'amber'],
    [GraduationCap, counts.divisions, 'Divisions', 'entity:divisions', 'rose'],
    [Clock, counts.slots || 'Default', 'Time slots', 'entity:slots', 'sky'],
    [ClipboardList, counts.assignments, 'Teaching assignments', 'entity:assignments', 'violet'],
  ]
  const done = DONE[wf.status]
  const options = optionsOf(wf.result)
  const approved = wf.status === 'approved' ? resultForOption(wf.result, wf.approvedId).option : null
  const recommended = options.find((o) => o.recommended)
  const summary = wf.result?.summary
  return (
    <div className="dash">
      <div className="tiles">{data.map(([icon, n, label, page, tone]) => <Tile key={label} icon={icon} value={n} label={label} tone={tone} onClick={() => go(page)} />)}</div>

      <DataImport hasData={counts.courses + counts.faculty + counts.assignments > 0} actions={actions} />

      <div className="dash-grid">
        <div className="panel">
          <h3>Progress</h3>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i < done ? 'done' : i === done ? 'now' : ''}><span>{i < done ? '✓' : i + 1}</span>{s}</li>
            ))}
          </ol>
          <div className="row-actions">
            <button onClick={() => go('generate')}><Sparkles size={15} /> Generate &amp; review</button>
            <button className="ghost" onClick={() => go('e2')}><ShieldCheck size={15} /> Check data</button>
          </div>
        </div>

        <div className={'panel status-card s-' + wf.status}>
          {wf.status === 'none' && <><Hourglass size={26} /><h3>No timetable yet</h3><p className="muted">Add your academic data, then generate. You will get up to 3 options to compare.</p></>}
          {wf.status === 'failed' && <><XCircle size={26} /><h3>Last run failed</h3><p className="muted">{wf.conflicts.length} problem(s) need fixing before a timetable can be made.</p><button className="danger" onClick={() => go('conflicts')}>See problems</button></>}
          {wf.status === 'review' && <><Sparkles size={26} /><h3>{options.length} option(s) waiting for your review</h3><p className="muted">Recommended: <b>{recommended?.id}</b>{recommended?.score != null && <> (score {recommended.score})</>}. Compare them and approve one to publish it.</p><button onClick={() => go('generate')}>Review options <ArrowRight size={15} /></button></>}
          {wf.status === 'approved' && <><CheckCircle2 size={26} /><h3>{approved?.id} is published</h3><p className="muted">Faculty and students can now see their timetables.</p><button className="ghost" onClick={() => go('timetable')}>Open timetable</button></>}
          {summary && <p className="foot">Last run {new Date(wf.generatedAt).toLocaleString()} · {summary.placed}/{summary.sessions} classes placed · {(summary.timeMs / 1000).toFixed(1)} s</p>}
        </div>
      </div>
      <p className="muted small">Status: {LABEL[wf.status]}</p>
    </div>
  )
}

function PersonalHome({ role, go, wf, identity, setIdentity }) {
  const result = publishedResult(wf)
  if (!result) {
    return (
      <div className="panel empty-state">
        <Hourglass size={30} />
        <h3>Your timetable isn't published yet</h3>
        <p className="muted">{role === 'faculty' ? 'Your teaching schedule' : "Your division's timetable"} will appear here as soon as the coordinator approves it.</p>
      </div>
    )
  }
  const chosen = role === 'faculty' ? identity.facultyId : identity.divisionId
  const rows = myRows(result, role, identity)
  const week = weekSummary(rows)
  const t = today(rows)
  return (
    <div className="dash">
      <div className="panel"><IdentityPicker role={role} result={result} identity={identity} setIdentity={setIdentity} /></div>
      {chosen && (
        <>
          <div className="tiles">
            <Tile icon={CalendarDays} value={week.classes} label="Classes this week" tone="indigo" />
            <Tile icon={Timer} value={`${week.hours} h`} label={role === 'faculty' ? 'Teaching hours / week' : 'Class hours / week'} tone="teal" />
            {role === 'faculty'
              ? <Tile icon={BookOpen} value={week.courses} label="Courses you teach" tone="amber" />
              : <Tile icon={FlaskConical} value={week.labs} label="Lab sessions / week" tone="amber" />}
            {role === 'faculty'
              ? <Tile icon={GraduationCap} value={week.divisions} label="Divisions you teach" tone="rose" />
              : <Tile icon={BookOpen} value={week.courses} label="Courses" tone="rose" />}
          </div>
          <div className="dash-grid">
            <div className="panel">
              <h3>Today · {DAY_NAMES[t.code]}</h3>
              {t.list.length === 0 ? <p className="muted">No classes today. 🎉</p> : (
                <ul className="agenda">
                  {t.list.map((r) => (
                    <li key={r.sessionId} className={(isNow(r, t.nowMinute) ? 'now ' : '') + (r.courseType === 'LAB' ? 'lab' : 'theory')}>
                      <time>{r.start}<small>{r.end}</small></time>
                      <div>
                        <b>{r.courseName}{r.courseType === 'LAB' && r.batch ? ` · ${r.batch}` : ''}</b>
                        <span><MapPin size={12} /> Room {r.roomName} · {role === 'faculty' ? `Division ${r.divisionName}` : r.facultyNames.join(' & ')}</span>
                      </div>
                      {isNow(r, t.nowMinute) && <em>Now</em>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="panel status-card s-approved">
              <Clock size={26} />
              <h3>{t.next ? 'Next class' : 'Done for today'}</h3>
              {t.next
                ? <p className="muted"><b>{t.next.courseName}</b> at {t.next.start} in room {t.next.roomName}</p>
                : <p className="muted">You have {week.days} day(s) with classes this week.</p>}
              <button onClick={() => go('timetable')}>Full week <ArrowRight size={15} /></button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
