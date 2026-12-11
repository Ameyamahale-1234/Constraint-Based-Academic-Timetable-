import { useState } from 'react'
import { CalendarDays, ShieldCheck, BookOpen, GraduationCap, User, Lock, Eye, EyeOff, ArrowRight, Loader2, CheckCircle2, Layers, Send, MapPin } from 'lucide-react'
import { ROLES } from './auth.js'
import { signIn, signOut } from './api.js'
import './login.css'

const ROLE_TABS = [
  ['coordinator', 'Coordinator', ShieldCheck],
  ['faculty', 'Faculty', BookOpen],
  ['student', 'Student', GraduationCap],
]
// Illustration only: made-up classes and rooms. No real teacher, student, room or college data here.
const EXAMPLE_DAY = [
  ['09:00', '11:00', 'Physics Lab', 'Batch 1 · Lab 1', 'lab'],
  ['11:15', '12:15', 'Mathematics', 'Room 101', 'theory'],
  ['12:15', '13:15', 'Data Structures', 'Room 102', 'theory'],
  ['14:00', '15:00', 'English', 'Room 103', 'theory'],
]
const POINTS = [
  [CheckCircle2, 'Zero clashes', 'Teachers, rooms, divisions and lab batches are never double-booked.'],
  [Layers, 'Compare options', 'Every run gives 2–3 scored timetables to choose from.'],
  [Send, 'Publish to everyone', 'Faculty and students see their own timetable instantly.'],
]

export default function Login({ onLogin }) {
  const [role, setRole] = useState('coordinator')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (!username.trim() || !password) return setError('Enter your username and password.')
    setBusy(true)
    setError('')
    try {
      const user = await signIn(username.trim(), password)
      if (user.role !== role) {
        signOut()
        const label = ROLE_TABS.find(([k]) => k === user.role)?.[1] || user.role
        setError(`This is a ${label} account. Choose "${label}" above and sign in again.`)
        return
      }
      onLogin(user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const pickRole = (r) => { setRole(r); setError('') }

  return (
    <div className="login">
      <div className="login-shell">
        <section className="login-form-side">
          <div className="login-logo">
            <span><CalendarDays size={20} /></span>
            <b>ClassSync</b>
          </div>

          <form onSubmit={submit} className="login-form">
            <div>
              <h1>Welcome back</h1>
              <p>Sign in to plan, review and view your timetable.</p>
            </div>

            <div className="role-switch" role="tablist" aria-label="Sign in as">
              {ROLE_TABS.map(([key, label, Icon]) => (
                <button key={key} type="button" role="tab" aria-selected={role === key} className={role === key ? 'on' : ''} onClick={() => pickRole(key)}>
                  <Icon size={16} /> {label}
                </button>
              ))}
            </div>
            <p className="role-hint">{ROLES[role].hint}</p>

            <label className="login-field">
              <span>Username</span>
              <div>
                <User size={17} />
                <input value={username} placeholder="Enter your username" onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
              </div>
            </label>
            <label className="login-field">
              <span>Password</span>
              <div>
                <Lock size={17} />
                <input type={showPw ? 'text' : 'password'} value={password} placeholder="Enter your password" onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
                <button type="button" className="icon-btn" onClick={() => setShowPw(!showPw)} title={showPw ? 'Hide password' : 'Show password'}>
                  {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>

            {error && <p className="login-error">{error}</p>}

            <button type="submit" className="login-submit" disabled={busy}>{busy ? <><Loader2 size={18} className="spin" /> Signing in…</> : <>Sign in <ArrowRight size={18} /></>}</button>
            <p className="login-help">Don't have an account? Ask your timetable coordinator.</p>
          </form>

          <p className="login-foot">Smart Academic Timetable · Constraint-based scheduling</p>
        </section>

        <aside className="login-show" aria-hidden="true">
          <div className="show-head">
            <span className="show-chip">Example timetable</span>
            <h2>Every class, room and teacher — in place.</h2>
          </div>

          <div className="day-card">
            <div className="day-card-head">
              <b>Monday</b>
              <span>Sample division</span>
            </div>
            <ul>
              {EXAMPLE_DAY.map(([start, end, course, where, kind], i) => (
                <li key={course} className={kind} style={{ animationDelay: `${150 + i * 110}ms` }}>
                  <time>{start}<small>{end}</small></time>
                  <div><b>{course}</b><span><MapPin size={11} /> {where}</span></div>
                </li>
              ))}
            </ul>
          </div>

          <div className="show-points">
            {POINTS.map(([Icon, title, text]) => (
              <div key={title}>
                <span><Icon size={16} /></span>
                <p><b>{title}</b>{text}</p>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}
