# ClassSync engines

ClassSync is built from four engines. Each engine folder here has a `README.md` (what the engine does,
its inputs and outputs, its files) and an `index.js` with the engine's public functions.

Each folder holds the engine's own code and tests. The server (API routes) and the frontend (screens)
use the engines; the React screens stay in frontend/ because they need its packages.

| Engine | Folder | Responsibility |
|---|---|---|
| **E1** Academic Data Management | [E1-academic-data](E1-academic-data/) | Courses, faculty, rooms, divisions and batches, time slots, teaching assignments: entry, Excel import, storage in Supabase |
| **E2** Constraint & Validation | [E2-constraint-validation](E2-constraint-validation/) | Checks the data before scheduling (missing values, duplicates, references, feasibility) and audits every generated timetable |
| **E3** Scheduling & Conflict Resolution | [E3-scheduling](E3-scheduling/) | Builds 2-3 different clash-free timetables (greedy placement, backtracking with forward checking) and scores their quality |
| **E4** Timetable Review & Visualization | [E4-timetable-review](E4-timetable-review/) | Coordinator compares the options, previews, approves and publishes one; faculty and students view their own timetable; PDF/CSV export |

## How the engines work together

```
            Excel workbook / data pages
                        |
                        v
   E1  Academic Data  ---------->  Supabase (courses, faculty, rooms, divisions, assignments)
                        |
                        v
   E2  Validation (before)  --- errors? --> reported to the coordinator, nothing is generated
                        |
                        v
   E3  Scheduling  --> 2-3 options, each scored (lower score = better timetable)
                        |
                        v
   E2  Final audit of every option (teacher / room / division / batch clashes, time rules)
                        |
                        v
   E4  Review --> coordinator approves one --> published --> faculty & students view it
```

## Try it

```bash
cd engines && npm install
npm test            # E2 tests, E3 tests, then the end-to-end smoke test
```

The smoke test runs the whole chain on `samples/ClassSync_sample_input.xlsx` (E1 read, E2 validate,
E3 generate, E2 audit, E4 layout) without touching the database.
