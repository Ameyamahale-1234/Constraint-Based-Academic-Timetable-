# E4 · Timetable Review & Visualization

Turns the generated options into something people can review and use: the coordinator compares and
publishes one option, and faculty and students see their own timetable.

## Review and approval (coordinator)

- Options side by side: quality score, each measure (the best value per measure is starred),
  how different each option is from the recommended one, audit result.
- Preview any option by division, teacher or room.
- **Approve & publish** one option. Publishing archives the previously published timetable;
  **Withdraw** takes it back. An earlier published timetable stays visible until a new one is published.

## Viewing (everyone)

| Role | Sees |
|---|---|
| Coordinator | Every option, all views, PDF (one or all divisions) and CSV export |
| Faculty | Only the published timetable: today's classes, next class, weekly hours, own weekly timetable |
| Student | Only the published timetable: their division (optionally one lab batch), today's classes, weekly hours |

The printable sheet shows the college's periods with the lunch break as a band; a multi-period lab shows
in each period it covers.

## Inputs and outputs

- **In:** stored options of the latest run (E3), the published option, the signed-in user's role.
- **Out:** screens, PDF and CSV files; publication records in Supabase (`timetable_publications`).

## API

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/v1/workspace` | Latest options and the published timetable (faculty/students: published only) |
| `POST` | `/api/v1/workspace/publish` | Publish one option `{ optionId }` |
| `POST` | `/api/v1/workspace/unpublish` | Withdraw the published timetable |

## Code (in this folder)

| File | Role |
|---|---|
| `publication.js` | Rebuilds stored options for review; what each role may see; publish and withdraw |
| `client/workflow.js` | Review states (not generated, options ready, published), options of a run, quality labels |
| `client/sheetModel.js` | Printable timetable sheet: periods, lunch band, cell text per view |
| `client/myView.js` | A teacher's or student's own classes, today's classes, weekly totals |
| `index.js` | Public functions of the engine |

Screens (in `frontend/src`): `GenerateTimetable.jsx` (option cards, approve, withdraw), `pages/TimetablePage.jsx`,
`TimetableSheet.jsx`, `pdfExport.js`, `pages/Dashboard.jsx`, `IdentityPicker.jsx`.
