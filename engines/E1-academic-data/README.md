# E1 · Academic Data Management

Manages all the academic data a timetable is built from, for one department and its active term.

## What it handles

| Data | Fields | Notes |
|---|---|---|
| Courses | code, name, type (Theory / Lab / Project), hours per week | Theory: one 1-hour class per credit. Lab: length of the weekly lab (1, 2 or 3 h) |
| Faculty | name, department, max hours per week | The name identifies the teacher in teaching assignments |
| Rooms & labs | name, type (Classroom / Lab), capacity | |
| Divisions & batches | name (e.g. 4A), semester, batches (e.g. A1, A2), strength | Division names are unique in a term |
| Time slots | day, start, end | Empty = the college's default periods |
| Teaching assignments | course code, teacher, divisions or batches (`4A, 4B` or `4A:A1`) | Who teaches which course to whom |

## Inputs and outputs

- **In:** data typed on the Academic data pages, or an Excel workbook
  (sheets `Faculty`, `Course`, `Room`, `Course_Faculty`, optional `Division`, `Course_Division`).
- **Out:** the same data stored in Supabase tables (`courses`, `faculty`, `rooms`, `divisions`, `batches`,
  `time_slots`, `teaching_assignments`), and handed to E2/E3 as one data set.

Saving matches records by id, then by code or name: an edit updates the record in place, so divisions keep
their ids (student links and published timetables survive a re-import). Bad rows are rejected with a
message per row and nothing is saved.

## API

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/api/import` | Read an Excel workbook into page data |
| `GET` | `/api/v1/workspace` | Load the term's data (coordinator) |
| `PUT` | `/api/v1/workspace/data` | Save one or more data pages |

## Code (in this folder)

| File | Role |
|---|---|
| `excelImport.js` | Reads the workbook sheets, applies the number of divisions per semester |
| `e1Adapter.js` | Converts between the page model and the engine's raw data; time slots to college periods |
| `data/dataNormalizer.js` | Normalises ids, numbers, course types, lists; checks required values and references |
| `data/excelAdapter.js`, `data/supabaseAdapter.js` | Raw data from workbook rows or Supabase tables (CLI and tests) |
| `dataStore.js` | Loads and saves the term's data in Supabase (`loadData`, `saveData`), row-by-row checks |
| `importService.js` | Excel workbook straight into the database (`/api/v1/terms/:id/import`) |
| `index.js` | Public functions of the engine |

Screens: `frontend/src/EntityPage.jsx`, `frontend/src/store.js` (data pages), `frontend/src/DataImport.jsx` (Excel import on the dashboard).
