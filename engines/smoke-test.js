/**
 * Runs the four engines end to end on the sample workbook, without a database:
 *   E1 read workbook -> E2 validate data -> E3 generate options -> E2 audit -> E4 compare + layout
 *
 *   node engines/smoke-test.js [path/to/workbook.xlsx] [divisionsPerSemester]
 */
const fs = require('node:fs');
const path = require('node:path');
const E1 = require('./E1-academic-data');
const E2 = require('./E2-constraint-validation');
const E3 = require('./E3-scheduling');
const E4 = require('./E4-timetable-review');

const file = process.argv[2] || path.join(__dirname, '..', 'samples', 'ClassSync_sample_input.xlsx');
const divisions = Number(process.argv[3]) || 2;
let failed = 0;
const step = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(34)} ${detail}`); if (!ok) failed++; };

// E1: workbook -> page data -> raw engine data
const { data } = E1.importWorkbook(fs.readFileSync(file), divisions);
step('E1 import workbook', data.courses.length > 0 && data.assignments.length > 0,
  `${data.courses.length} courses, ${data.faculty.length} faculty, ${data.rooms.length} rooms, ${data.divisions.length} divisions, ${data.assignments.length} assignments`);
const { raw, options } = E1.e1ToRaw(data);

// E2: data checks before scheduling
const check = E2.validateData(raw);
step('E2 validate data', check.valid, check.valid ? 'no errors' : check.errors.slice(0, 3).join(' | '));

// E3: several scored options
const result = E3.generateTimetableOptions(raw, { ...options, solutionCount: 3, timeLimitMs: 60000 });
step('E3 generate options', result.success, result.success
  ? `${result.solutions.length} option(s), ${result.sessions.length} sessions each, ${result.stats.timeMs} ms`
  : `${result.stage}: ${(result.errors || []).slice(0, 2).join(' | ')}`);

if (result.success) {
  // E2: every option passed the independent audit
  step('E2 final audit of every option', result.solutions.every(s => s.auditPassed), result.solutions.map(s => `${s.id}: ${s.auditPassed ? 'passed' : 'failed'}`).join(', '));

  // E4: comparison and display layout
  const shaped = E3.generate({ data, solutionCount: 3 });
  const table = E4.compareOptions(shaped);
  step('E4 compare options', table.length > 0 && table.filter(o => o.recommended).length === 1,
    table.map(o => `${o.id}${o.recommended ? ' (recommended)' : ''} score ${o.score}`).join(', '));
  const layout = E4.collegeLayout(options.timeConfig);
  const firstDivision = shaped.divisions[0];
  const rows = E4.rowsFor(shaped.options[0], 'division', firstDivision.id);
  step('E4 timetable view', layout.periods.length > 0 && rows.length > 0, `${layout.days.length} days, ${layout.periods.length} periods; division ${firstDivision.name}: ${rows.length} classes`);
}

console.log(failed ? `\n${failed} step(s) failed` : '\nAll engines OK');
process.exit(failed ? 1 : 0);
