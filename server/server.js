/**
 * ClassSync API server (no framework, only Node's http module).
 *
 *   GET  /api/health            -> { ok: true }
 *   GET  /api/sample            -> sample Excel workbook (download)
 *   POST /api/import            -> body JSON { fileBase64, divisions } -> E1 data (courses, faculty, rooms, divisions, assignments)
 *   POST /api/generate          -> body JSON { data: <E1 data> | fileBase64 + divisions, collegeName, timeLimitSeconds }
 *
 * If ../frontend/dist exists (after `npm run build` in frontend/), the built
 * web app is served from the same port, so one command runs everything.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { applyDivisionCount, UserError } = require('../engines/E1-academic-data/excelImport');
const { createSampleWorkbook, SAMPLE_PATH } = require('./createSampleWorkbook');
const { rawToE1 } = require('../engines/E1-academic-data/e1Adapter');
const { generate, decodeWorkbook } = require('../engines/E3-scheduling/generateService');

const { createLargeSampleWorkbook, LARGE_SAMPLE_PATH } = require('./createLargeSampleWorkbook');
// Database-backed API (Supabase), see v1/app.js. The routes below stay for the current web app.
const apiV1 = require('express')().use('/api/v1', require('./v1/app'));

const PORT = Number(process.env.PORT || 5050);
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const DIST = path.join(__dirname, '..', 'frontend', 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', ...headers });
  res.end(data);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) { reject(new UserError('The uploaded file is too large (limit 15 MB).')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Excel workbook -> E1 data for the data-entry pages. */
function importWorkbook(body) {
  const { raw, found } = decodeWorkbook(body?.fileBase64);
  const { notes } = applyDivisionCount(raw, body?.divisions);
  const data = rawToE1(raw);
  return { data, notes, sheetsUsed: found, counts: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length])) };
}

function serveStatic(req, res) {
  if (!fs.existsSync(DIST)) return send(res, 404, { error: 'Not found. Run the frontend with "npm run dev" in frontend/, or build it with "npm run build".' });
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.normalize(path.join(DIST, urlPath));
  if (!file.startsWith(DIST)) return send(res, 403, { error: 'Forbidden' });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (req.url.startsWith('/api/v1/') || req.url === '/api/v1') return apiV1(req, res);
    if (req.url === '/api/health') return send(res, 200, { ok: true });
    if (req.url === '/api/sample' && req.method === 'GET') {
      if (!fs.existsSync(SAMPLE_PATH)) createSampleWorkbook();
      return send(res, 200, fs.readFileSync(SAMPLE_PATH), {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="ClassSync_sample_input.xlsx"'
      });
    }
    if (req.url === '/api/sample-large' && req.method === 'GET') {
      if (!fs.existsSync(LARGE_SAMPLE_PATH)) createLargeSampleWorkbook();
      return send(res, 200, fs.readFileSync(LARGE_SAMPLE_PATH), {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="ClassSync_large_sample_input.xlsx"'
      });
    }
    if (req.url === '/api/import' && req.method === 'POST') {
      const text = await readBody(req);
      let body;
      try { body = JSON.parse(text); } catch { throw new UserError('Invalid request body.'); }
      return send(res, 200, importWorkbook(body));
    }
    if (req.url === '/api/generate' && req.method === 'POST') {
      const text = await readBody(req);
      let body;
      try { body = JSON.parse(text); } catch { throw new UserError('Invalid request body.'); }
      const started = Date.now();
      const out = generate(body);
      console.log(`[generate] ${out.collegeName}: ${out.success ? 'SUCCESS' : out.stage} ${out.summary.placed}/${out.summary.sessions} sessions in ${Date.now() - started} ms`);
      return send(res, 200, out);
    }
    if (req.url.startsWith('/api/')) return send(res, 404, { error: 'Unknown API route' });
    return serveStatic(req, res);
  } catch (error) {
    if (error instanceof UserError) return send(res, 400, { success: false, stage: 'UPLOAD', errors: [error.message], warnings: [], timetable: [] });
    console.error(error);
    return send(res, 500, { success: false, stage: 'SERVER_ERROR', errors: [`Unexpected server error: ${error.message}`], warnings: [], timetable: [] });
  }
});

server.listen(PORT, () => {
  console.log(`ClassSync API running at http://localhost:${PORT}`);
  if (fs.existsSync(DIST)) console.log(`Web app served at http://localhost:${PORT}`);
});
