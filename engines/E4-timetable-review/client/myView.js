// What each person sees: a teacher's own classes, a student's division (and lab batch).
import { viewOptions, divisionLabel } from './sheetModel'
import { resultForOption } from './workflow'

const DAY_ORDER = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
export const todayCode = (d = new Date()) => DAY_ORDER[(d.getDay() + 6) % 7]
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const sortRows = (rows) => [...rows].sort((a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day) || a.start.localeCompare(b.start))

/** The approved timetable (what faculty and students may see), or null. */
export function publishedResult(wf) {
  if (wf.status !== 'approved' || !wf.result?.success) return null
  return resultForOption(wf.result, wf.approvedId)
}

export const teacherChoices = (result) => viewOptions(result, 'faculty')
export const divisionChoices = (result) => (result?.divisions || []).map((d) => ({ value: String(d.id), label: divisionLabel(d) }))
export function batchChoices(result, divisionId) {
  const set = new Set((result?.timetable || []).filter((r) => String(r.divisionId) === String(divisionId) && r.courseType === 'LAB' && r.batch).map((r) => r.batch))
  return [...set].sort()
}

/** Rows that belong to this person. */
export function myRows(result, role, identity) {
  if (!result?.timetable) return []
  if (role === 'faculty') return identity.facultyId ? sortRows(result.timetable.filter((r) => r.facultyIds.includes(identity.facultyId))) : []
  if (role === 'student') {
    if (!identity.divisionId) return []
    return sortRows(result.timetable.filter((r) => String(r.divisionId) === String(identity.divisionId)
      && (r.courseType !== 'LAB' || !identity.batch || r.batch === identity.batch)))
  }
  return result.timetable
}

/** Numbers for the dashboard. */
export function weekSummary(rows) {
  const minutes = rows.reduce((s, r) => s + toMin(r.end) - toMin(r.start), 0)
  const days = new Set(rows.map((r) => r.day))
  return {
    classes: rows.length,
    hours: Math.round((minutes / 60) * 10) / 10,
    labs: rows.filter((r) => r.courseType === 'LAB').length,
    courses: new Set(rows.map((r) => r.courseName)).size,
    divisions: new Set(rows.map((r) => r.divisionName)).size,
    days: days.size,
  }
}

/** Today's classes and the next one still to come. */
export function today(rows, now = new Date()) {
  const code = todayCode(now)
  const list = rows.filter((r) => r.day === code).sort((a, b) => a.start.localeCompare(b.start))
  const minute = now.getHours() * 60 + now.getMinutes()
  const next = list.find((r) => toMin(r.end) > minute) || null
  return { code, list, next, nowMinute: minute }
}

export const isNow = (r, minute) => toMin(r.start) <= minute && minute < toMin(r.end)
