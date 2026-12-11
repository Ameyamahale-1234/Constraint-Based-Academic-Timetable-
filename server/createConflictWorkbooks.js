/**
 * Builds small "problem" workbooks in samples/test_cases/ for testing how
 * ClassSync reacts to data that cannot produce a valid timetable.
 * Every workbook has an Expected_Result sheet saying what should happen.
 * All names are fictional.  Run: node createConflictWorkbooks.js
 */
const path = require('node:path');
const fs = require('node:fs');
const XLSX = require('xlsx');

const OUT_DIR = path.join(__dirname, '..', 'samples', 'test_cases');

const ROOMS = [
  { room_id: 101, room_name: '101', room_type: 'Classroom', capacity: 70 },
  { room_id: 102, room_name: '102', room_type: 'Classroom', capacity: 70 },
  { room_id: 103, room_name: '103', room_type: 'Classroom', capacity: 70 },
  { room_id: 104, room_name: '104', room_type: 'Classroom', capacity: 70 },
  { room_id: 201, room_name: 'Lab 1', room_type: 'Lab', capacity: 40 },
  { room_id: 202, room_name: 'Lab 2', room_type: 'Lab', capacity: 40 },
];
const teacher = (id, name) => ({ faculty_id: id, faculty_name: name });
const theory = (id, name, credits = 3) => ({ course_id: id, course_name: name, course_type: 'Theory', credits });
const lab = (id, name, credits = 1) => ({ course_id: id, course_name: name, course_type: 'Lab', credits });

const CASES = [
  {
    file: '01_teacher_overloaded.xlsx',
    divisions: 3,
    problem: 'One teacher (Prof. Ravi Overload) teaches 5 courses of 4 credits to all 3 divisions = 60 hours a week, more than the week has periods.',
    expected: 'No timetable. Generate stops at the feasibility check and names Prof. Ravi Overload, the hours needed and the hours available.',
    faculty: [teacher(1, 'Prof. Ravi Overload'), teacher(2, 'Dr. Meera Normal'), teacher(3, 'Ms. Kavya Normal')],
    courses: [theory(1, 'Data Structures', 4), theory(2, 'Operating Systems', 4), theory(3, 'Computer Networks', 4), theory(4, 'DBMS', 4), theory(5, 'Software Engineering', 4), theory(6, 'Mathematics', 3), lab(7, 'Programming Lab', 2)],
    courseFaculty: [
      ...[1, 2, 3, 4, 5].map((c) => ({ course_id: c, faculty_id: 1, division_batch: 'A, B, C' })),
      { course_id: 6, faculty_id: 2, division_batch: 'A, B, C' },
      { course_id: 7, faculty_id: 3, division_batch: 'A, B, C' },
    ],
    rooms: ROOMS,
  },
  {
    file: '02_not_enough_lab_rooms.xlsx',
    divisions: 3,
    problem: 'Each of the 3 divisions has four 3-hour labs (in 2 batches each) but the college has only ONE lab room. Labs run only in the morning, so one room fits one 3-hour lab per day.',
    expected: 'No timetable. The feasibility check reports that the lab sessions cannot fit into the lab rooms available.',
    faculty: [teacher(1, 'Dr. Anil Lab'), teacher(2, 'Dr. Bina Lab'), teacher(3, 'Dr. Chetan Lab'), teacher(4, 'Dr. Deepa Lab'), teacher(5, 'Prof. Esha Theory')],
    courses: [lab(1, 'Networks Lab', 3), lab(2, 'DBMS Lab', 3), lab(3, 'OS Lab', 3), lab(4, 'AI Lab', 3), theory(5, 'Discrete Maths', 3)],
    courseFaculty: [
      ...[1, 2, 3, 4].map((c) => ({ course_id: c, faculty_id: c, division_batch: 'A, B, C' })),
      { course_id: 5, faculty_id: 5, division_batch: 'A, B, C' },
    ],
    rooms: ROOMS.filter((r) => r.room_id !== 202),
  },
  {
    file: '03_division_too_many_hours.xlsx',
    divisions: 1,
    problem: 'Division A has 14 theory courses of 4 credits = 56 hours of class a week, more than the week has periods. Every course has its own teacher, so no teacher is overloaded.',
    expected: 'No timetable. The feasibility check reports that division A needs more hours than the week has.',
    faculty: Array.from({ length: 14 }, (_, i) => teacher(i + 1, `Teacher ${String.fromCharCode(65 + i)}`)),
    courses: Array.from({ length: 14 }, (_, i) => theory(i + 1, `Subject ${i + 1}`, 4)),
    courseFaculty: Array.from({ length: 14 }, (_, i) => ({ course_id: i + 1, faculty_id: i + 1, division_batch: 'A' })),
    rooms: ROOMS,
  },
  {
    file: '04_data_errors.xlsx',
    divisions: 2,
    problem: 'Broken data: Course_Faculty points to teacher 99 and course 77, which do not exist; teacher id 2 is used twice; one course has 0 credits; one row has no course id.',
    expected: 'The data is rejected before scheduling. The error list names each bad row (unknown teacher 99, unknown course 77, duplicate id 2, invalid credits, missing id). In E2, "Validation report" also shows errors.',
    faculty: [teacher(1, 'Dr. Asha Valid'), teacher(2, 'Dr. Bharat Valid'), teacher(2, 'Dr. Duplicate Id')],
    courses: [theory(1, 'Algorithms', 3), theory(2, 'Compilers', 0), theory(3, 'Graph Theory', 3)],
    courseFaculty: [
      { course_id: 1, faculty_id: 1, division_batch: 'A, B' },
      { course_id: 2, faculty_id: 2, division_batch: 'A, B' },
      { course_id: 3, faculty_id: 99, division_batch: 'A, B' },
      { course_id: 77, faculty_id: 1, division_batch: 'A' },
      { course_id: null, faculty_id: 2, division_batch: 'B' },
    ],
    rooms: ROOMS,
  },
  {
    file: '05_course_without_teacher.xlsx',
    divisions: 3,
    problem: 'Machine Learning is offered to divisions A, B and C, but a teacher is assigned only for A and B. Nobody teaches it to division C.',
    expected: 'No timetable. The error says Machine Learning has no teacher for division C. After import, E2 "Validation report" shows "No teacher assigned" and the Teaching Assignments page marks the missing teacher.',
    faculty: [teacher(1, 'Dr. Farah ML'), teacher(2, 'Prof. Gopal Web'), teacher(3, 'Ms. Hema Lab')],
    courses: [theory(1, 'Machine Learning', 3), theory(2, 'Web Technologies', 3), lab(3, 'ML Lab', 2)],
    courseFaculty: [
      { course_id: 1, faculty_id: 1, division_batch: 'A, B' },
      { course_id: 2, faculty_id: 2, division_batch: 'A, B, C' },
      { course_id: 3, faculty_id: 3, division_batch: 'A, B, C' },
    ],
    courseDivision: [1, 2, 3].flatMap((c) => ['A', 'B', 'C'].map((d) => ({ course_id: c, division_id: d }))),
    rooms: ROOMS,
  },
  {
    file: '06_tight_but_valid.xlsx',
    divisions: 3,
    problem: 'Control case: busy but possible. Teachers share several divisions, labs compete for 2 lab rooms. Nothing is impossible.',
    expected: 'A conflict-free timetable is generated. E2 "Conflict graph" shows 0 conflicting edges. Compare with files 01-05.',
    faculty: [teacher(1, 'Dr. Isha Busy'), teacher(2, 'Prof. Jay Busy'), teacher(3, 'Dr. Kiran Busy'), teacher(4, 'Ms. Lata Lab'), teacher(5, 'Mr. Manoj Lab')],
    courses: [theory(1, 'Theory of Computation', 4), theory(2, 'Microprocessors', 4), theory(3, 'Cloud Computing', 3), theory(4, 'Statistics', 3), lab(5, 'Microprocessor Lab', 2), lab(6, 'Cloud Lab', 2)],
    courseFaculty: [
      { course_id: 1, faculty_id: 1, division_batch: 'A, B, C' },
      { course_id: 2, faculty_id: 2, division_batch: 'A, B, C' },
      { course_id: 3, faculty_id: 3, division_batch: 'A, B, C' },
      { course_id: 4, faculty_id: 1, division_batch: 'A, B' },
      { course_id: 4, faculty_id: 3, division_batch: 'C' },
      { course_id: 5, faculty_id: 4, division_batch: 'A, B, C' },
      { course_id: 6, faculty_id: 5, division_batch: 'A, B, C' },
    ],
    rooms: ROOMS,
  },
];

function createConflictWorkbooks() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const written = [];
  for (const c of CASES) {
    const wb = XLSX.utils.book_new();
    const add = (name, rows) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), name);
    add('Expected_Result', [
      { Item: 'Test file', Value: c.file },
      { Item: 'Divisions to enter', Value: c.divisions },
      { Item: 'What is wrong', Value: c.problem },
      { Item: 'Expected result', Value: c.expected },
    ]);
    wb.Sheets.Expected_Result['!cols'] = [{ wch: 20 }, { wch: 120 }];
    add('Faculty', c.faculty);
    add('Course', c.courses);
    add('Room', c.rooms);
    add('Course_Faculty', c.courseFaculty);
    if (c.courseDivision) add('Course_Division', c.courseDivision);
    const file = path.join(OUT_DIR, c.file);
    XLSX.writeFile(wb, file);
    written.push(file);
  }
  return written;
}

if (require.main === module) createConflictWorkbooks().forEach((f) => console.log('written', f));

module.exports = { createConflictWorkbooks, CASES, OUT_DIR };
