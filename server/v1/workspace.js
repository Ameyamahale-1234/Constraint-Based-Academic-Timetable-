/**
 * Workspace = what the web app works with for the department's active term. It joins the engines:
 *   E1 data (load / save), E3 generation runs, E4 review and publication.
 */
const { activeTerm, loadData, saveData } = require('../../engines/E1-academic-data/dataStore');
const { generateAndSave } = require('../../engines/E3-scheduling/runStore');
const { workspace, publish, unpublish } = require('../../engines/E4-timetable-review/publication');

module.exports = { activeTerm, workspace, saveData, generateAndSave, publish, unpublish, loadData };
