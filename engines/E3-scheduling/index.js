/**
 * E3 · Scheduling & Conflict Resolution: public functions of the engine.
 */
const { generateTimetableOptions, generateTimetableFromData, DEFAULTS } = require('./resourceScheduler');
const { generateSessions } = require('./sessionGenerator');
const { greedySchedule } = require('./greedyScheduler');
const { backtracking } = require('./backtracking');
const { forwardChecking } = require('./forwardChecking');
const { buildConflictGraph } = require('./graphBuilder');
const { graphColoring } = require('./graphColoring');
const { getCollegeSlots, DEFAULT_CONFIG } = require('./collegeTimeConfig');
const { scoreTimetable, differenceBetween, DEFAULT_WEIGHTS } = require('./solutionScorer');
const { generate } = require('./generateService');

module.exports = {
  // Entry points
  generateTimetableOptions, generateTimetableFromData, DEFAULTS,
  // Options ready for display (names filled in, college layout, audit summary)
  generate,
  // Building blocks
  generateSessions, greedySchedule, backtracking, forwardChecking, buildConflictGraph, graphColoring,
  // Time model
  getCollegeSlots, DEFAULT_CONFIG,
  // Quality of a timetable
  scoreTimetable, differenceBetween, DEFAULT_WEIGHTS,
  // Database (Supabase): generate and store a run
  generateAndSave: (...a) => require('./runStore').generateAndSave(...a),
};
