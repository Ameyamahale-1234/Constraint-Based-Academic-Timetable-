# E3 · Scheduling & Conflict Resolution

Assigns a time, a room and a teacher to every class of every division and lab batch, without clashes,
and produces **2-3 different timetables** so the coordinator can choose.

## How a timetable is built

1. **Sessions.** Each course becomes weekly sessions: one per credit for theory, one lab of 1-3 hours per
   batch for labs.
2. **Feasibility.** Impossible data (too many hours, too few lab rooms) is reported before searching.
3. **Greedy placement.** The most constrained session is always placed next (fewest options left, the
   MRV rule), in its least-loaded day and time.
4. **Backtracking with forward checking.** When a session has no option left, earlier placements are undone
   and retried; forward checking removes options that would leave another session with none. Sessions
   that caused dead ends are tried earlier on the next attempt; randomized restarts run until a time limit.
5. **Final audit** by E2. Only audited timetables are returned.

## Several options and the quality score

The search runs again with different seeds and avoids repeating earlier timetables, until it has the
requested number of sufficiently different options. Each option gets a quality score (lower is better):

| Measure | Weight |
|---|---|
| Free periods inside a division's or batch's day | 10 |
| Free periods inside a teacher's day | 4 |
| Uneven daily load (standard deviation of hours) | 6 |
| A course at the same time on different days | 8 |
| Classes in the last period | 2 |
| Teacher hours above 4 per day | 5 |

The lowest score is marked **Recommended**.

## Inputs and outputs

- **In:** raw academic data from E1, college time configuration, number of options, time limit.
- **Out:** `success`, ranked options (timetable rows, score, breakdown, audit result), the selection
  reason, or the stage and reasons why no timetable is possible.

## API

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/api/v1/workspace/generate` | Generate options from the term's data and store them |
| `POST` | `/api/generate` | Generate from data in the request (no database) |

## Code (in this folder)

| File | Role |
|---|---|
| `resourceScheduler.js` | Entry point: `generateTimetableOptions`, `generateTimetableFromData` (search, restarts, options) |
| `sessionGenerator.js`, `sourceSessionPreparer.js` | Courses to weekly sessions |
| `greedyScheduler.js`, `backtracking.js`, `forwardChecking.js` | Placement and conflict resolution |
| `graphBuilder.js`, `graphColoring.js` | Conflict graph between sessions |
| `labScheduler.js`, `collegeTimeConfig.js` | Lab blocks, college periods and lunch |
| `facultyAutoAssign.js` | Picks a teacher when several can teach a course |
| `solutionScorer.js` | Quality score of a timetable, difference between two timetables |
| `generateService.js` | Options ready for display (names, college layout, audit summary) |
| `runStore.js` | Generates from the term's data and stores the run and every option in Supabase |
| `scheduler.js`, `run*.js`, `diagnose*.js` | Earlier scheduler and command-line tools |
| `tests/`, `fixtures/` | Unit and integration tests (`npm run test:e3` in `engines/`), test data |
| `index.js` | Public functions of the engine |

More detail: `IMPLEMENTATION_GUIDE.md`, `TEST_CASE_REGISTER.md`.
