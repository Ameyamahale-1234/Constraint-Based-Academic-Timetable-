import { UserRound } from 'lucide-react'
import { teacherChoices, divisionChoices, batchChoices } from '../../engines/E4-timetable-review/client/myView'

/** Lets a teacher pick their name, or a student their division and lab batch. Saved in this browser. */
export default function IdentityPicker({ role, result, identity, setIdentity, compact = false }) {
  if (role === 'faculty') {
    const choices = teacherChoices(result)
    return (
      <div className={'identity' + (compact ? ' compact' : '')}>
        {!compact && <div className="identity-icon"><UserRound size={20} /></div>}
        <label>
          <span>{compact ? 'Teacher' : 'Who are you? Pick your name to see your classes.'}</span>
          <select value={identity.facultyId || ''} onChange={(e) => setIdentity({ ...identity, facultyId: e.target.value })}>
            <option value="">Select your name…</option>
            {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      </div>
    )
  }
  const divisions = divisionChoices(result)
  const batches = identity.divisionId ? batchChoices(result, identity.divisionId) : []
  return (
    <div className={'identity' + (compact ? ' compact' : '')}>
      {!compact && <div className="identity-icon"><UserRound size={20} /></div>}
      <label>
        <span>{compact ? 'Division' : 'Pick your division (and lab batch) to see your classes.'}</span>
        <select value={identity.divisionId || ''} onChange={(e) => setIdentity({ ...identity, divisionId: e.target.value, batch: '' })}>
          <option value="">Select your division…</option>
          {divisions.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </label>
      {batches.length > 0 && (
        <label>
          <span>Lab batch</span>
          <select value={identity.batch || ''} onChange={(e) => setIdentity({ ...identity, batch: e.target.value })}>
            <option value="">All batches</option>
            {batches.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
      )}
    </div>
  )
}
