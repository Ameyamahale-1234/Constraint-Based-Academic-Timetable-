/**
 * E2 · Constraint & Validation: public functions of the engine.
 * The browser-side checks used by the Data Check page are in client/validationEngine.js.
 */
const { normalizeData, validateNormalizedData } = require('../E1-academic-data/data/dataNormalizer');
const { validateSourceData } = require('./sourceDataValidator');
const { checkFeasibility } = require('./feasibilityChecker');
const { checkConstraints } = require('./constraintChecker');
const { isFacultyAvailable } = require('./availabilityChecker');
const { isRoomAvailable } = require('./roomAvailabilityChecker');
const { isWithinWorkingHours, filterWorkingHours } = require('./workingHours');
const { filterAllowedSlots } = require('./timeRestrictions');
const { validateFinalTimetable } = require('./finalTimetableValidator');
const { validateTimetable } = require('./timetableValidator');
const { generateConflictReport } = require('./conflictReporter');

/** Data checks before scheduling: raw academic data -> { valid, errors }. */
function validateData(raw) {
  return validateNormalizedData(normalizeData(JSON.parse(JSON.stringify(raw))));
}

module.exports = {
  // Before scheduling
  validateData, validateNormalizedData, validateSourceData, checkFeasibility,
  // Single placements
  checkConstraints, isFacultyAvailable, isRoomAvailable, isWithinWorkingHours, filterWorkingHours, filterAllowedSlots,
  // After scheduling
  validateFinalTimetable, validateTimetable, generateConflictReport,
};
