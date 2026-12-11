// Role labels shown in the app. Accounts and passwords live in the database (Supabase Auth);
// the server checks them, see server/v1/accounts.js. Nothing secret is stored in the web app.
export const ROLES = {
  coordinator: { label: 'Timetable Coordinator', hint: 'Enter data, review and approve' },
  faculty: { label: 'Faculty Member', hint: 'View your timetable' },
  student: { label: 'Student', hint: 'View timetable' },
}
