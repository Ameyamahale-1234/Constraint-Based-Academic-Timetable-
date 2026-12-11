import { useState } from "react";
import { Upload, Download, Loader2, CheckCircle2, XCircle, FileSpreadsheet } from "lucide-react";
import "./GenerateTimetable.css";
import { importExcel, readAsBase64 } from "./e2/bridge";

/** Excel import of the academic data (saved to the database). Shown on the coordinator dashboard. */
export default function DataImport({ hasData, actions }) {
  const [divisions, setDivisions] = useState(3);
  const [file, setFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState(null);

  async function handleImport(event) {
    event.preventDefault();
    if (!file) { setMsg({ ok: false, text: "Choose an Excel file first." }); return; }
    if (hasData && !window.confirm("Importing replaces the courses, faculty, rooms, divisions and teaching assignments you have now. Continue?")) return;
    setImporting(true);
    setMsg(null);
    try {
      const res = await importExcel(await readAsBase64(file), Number(divisions));
      if (!res.data) { setMsg({ ok: false, text: (res.errors || ["Import failed."]).join(" ") }); return; }
      const { courses, faculty, rooms, divisions: divs, assignments } = res.data;
      const saved = await actions.saveData({ courses, faculty, rooms, divisions: divs, assignments });
      if (!saved) { setMsg({ ok: false, text: "The workbook was read but could not be saved. See the message for details." }); return; }
      setMsg({ ok: true, text: `Imported ${res.counts.courses} courses, ${res.counts.faculty} faculty, ${res.counts.rooms} rooms, ${res.counts.divisions} divisions and ${res.counts.assignments} teaching assignments.`, notes: res.notes });
      setFile(null);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="panel import-panel">
      <div className="upload-header">
        <div>
          <h3><FileSpreadsheet size={18} /> Import academic data from Excel</h3>
          <p className="muted">Upload a workbook to fill all the Academic data pages at once, or enter the data by hand on those pages.</p>
        </div>
        <div className="sample-links">
          <a className="sample-link" href="/api/sample"><Download size={16} /> Sample Excel</a>
          <a className="sample-link" href="/api/sample-large"><Download size={16} /> Larger template</a>
        </div>
      </div>
      <form className="form-grid" onSubmit={handleImport}>
        <label className="file-field">
          <span>Excel workbook (.xlsx)</span>
          <div className={`dropzone ${file ? "has-file" : ""}`}>
            <FileSpreadsheet size={20} />
            <span>{file ? file.name : "Choose a file…"}</span>
            <input type="file" accept=".xlsx,.xls" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </div>
        </label>
        <label>
          <span>Divisions per semester</span>
          <input type="number" min="1" max="26" value={divisions} onChange={(e) => setDivisions(e.target.value)} required />
        </label>
        <label>
          <span>&nbsp;</span>
          <button className="secondary-btn" type="submit" disabled={importing}>
            {importing ? <Loader2 size={16} className="spin" /> : <Upload size={16} />} {importing ? "Importing…" : "Import data"}
          </button>
        </label>
      </form>
      {msg && (
        <div className={`import-msg ${msg.ok ? "ok" : "fail"}`}>
          {msg.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />} {msg.text}
          {msg.notes?.length > 0 && <ul>{msg.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}
