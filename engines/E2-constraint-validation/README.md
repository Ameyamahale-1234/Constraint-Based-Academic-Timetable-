# E2 · Constraint & Validation

Makes sure a timetable is only generated from correct data, and that every generated timetable follows
every rule. It runs twice: **before** scheduling (data checks) and **after** scheduling (final audit).

## Before scheduling: data checks

| Check | Example message |
|---|---|
| Required values | "the course code is missing" |
| Duplicates | "Division 4A is listed more than once" |
| References | "unknown course code ZZ1", "division 4A has no batch B3" |
| Ranges | lab length 1-3 h, positive capacity and strength |
| Feasibility | a teacher or division has more hours than the week allows; not enough lab rooms in the lab window |

If anything fails, nothing is generated and the coordinator sees each problem with a suggested fix.

## After scheduling: final audit

Every option produced by E3 is re-checked independently:

- no teacher, room, division or lab batch is double-booked
- classes fall inside college periods, lunch and break rules are kept
- correct durations (credits / lab hours), labs inside the lab window
- room large enough, teacher hour limits respected
- every class has a teacher, a room and a time

An option that fails the audit cannot be published.

## Inputs and outputs

- **In:** E1 data set (before), E3 timetable (after).
- **Out:** a list of errors and warnings, a pass/fail audit with counts per rule.

## Code (in this folder)

| File | Role |
|---|---|
| `sourceDataValidator.js` | Source data rules |
| `feasibilityChecker.js` | Is a timetable possible at all (hours, rooms, lab windows) |
| `constraintChecker.js` | Hard constraints for one placement |
| `availabilityChecker.js`, `roomAvailabilityChecker.js` | Teacher and room availability |
| `workingHours.js`, `timeRestrictions.js` | College hours and time restrictions |
| `finalTimetableValidator.js`, `timetableValidator.js` | Final audit of a finished timetable |
| `conflictReporter.js` | Groups problems into a readable report |
| `client/validationEngine.js` | Data Check page: validation and clash re-check in the browser |
| `tests/` | Unit tests (`npm run test:e2` in `engines/`) |
| `index.js` | Public functions of the engine |

Required-value, duplicate and reference checks of the input are in `../E1-academic-data/data/dataNormalizer.js`
(`validateNormalizedData`). Screens: `frontend/src/pages/E2.jsx`, `ConflictReport.jsx`, `Conflicts.jsx`.
