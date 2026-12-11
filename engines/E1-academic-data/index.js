/**
 * E1 · Academic Data Management: public functions of the engine.
 */
const { readWorkbook, applyDivisionCount, SHEETS } = require('./excelImport');
const { rawToE1, e1ToRaw, slotsToTimeConfig } = require('./e1Adapter');
const { normalizeData, toId, toNumber, parseList, normalizeCourseType } = require('./data/dataNormalizer');
const { workbookToRaw, SHEET_ALIASES } = require('./data/excelAdapter');

/** Excel workbook (Buffer) -> page data { courses, faculty, rooms, divisions, slots, assignments }. */
function importWorkbook(buffer, divisionsPerSemester) {
  const { raw, found } = readWorkbook(buffer);
  const { notes } = applyDivisionCount(raw, divisionsPerSemester);
  return { data: rawToE1(raw), notes, sheetsUsed: found };
}

// Database functions are loaded on first use, so the engine also runs without Supabase settings.
const store = () => require('./dataStore');

module.exports = {
  // Excel import
  importWorkbook, readWorkbook, applyDivisionCount, workbookToRaw, SHEETS, SHEET_ALIASES,
  // Conversions
  rawToE1, e1ToRaw, slotsToTimeConfig,
  // Normalisation helpers
  normalizeData, toId, toNumber, parseList, normalizeCourseType,
  // Database (Supabase)
  activeTerm: (...a) => store().activeTerm(...a),
  loadData: (...a) => store().loadData(...a),
  saveData: (...a) => store().saveData(...a),
  importWorkbookToDatabase: (...a) => require('./importService').importWorkbook(...a),
};
