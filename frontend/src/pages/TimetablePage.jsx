import { useMemo, useState } from "react";
import { CalendarDays, FileDown, Files, Loader2, CheckCircle2, Award, Hourglass } from "lucide-react";
import TimetableSheet from "../TimetableSheet";
import IdentityPicker from "../IdentityPicker";
import { DAY_NAMES, defaultAcademicYear, divisionLabel, rowsFor, viewOptions } from "../../../engines/E4-timetable-review/client/sheetModel";
import { downloadAllDivisionsPdf, downloadPdf } from "../pdfExport";
import { optionsOf, resultForOption } from "../../../engines/E4-timetable-review/client/workflow";
import { publishedResult, myRows } from "../../../engines/E4-timetable-review/client/myView";

function downloadCsv(result) {
  const header = ["Day", "Start", "End", "Semester/Division", "Batch", "Course", "Type", "Teacher(s)", "Room"];
  const divisionById = new Map(result.divisions.map((d) => [String(d.id), d]));
  const lines = result.timetable.map((r) => {
    const d = divisionById.get(String(r.divisionId));
    return [DAY_NAMES[r.day] || r.day, r.start, r.end, d ? divisionLabel(d) : r.divisionName, r.batch, r.courseName, r.courseType, r.facultyNames.join(" & "), r.roomName]
      .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",");
  });
  const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(result.collegeName || "timetable").replace(/[^a-z0-9]+/gi, "_")}_${(result.option?.id || "timetable").replace(/\s+/g, "_")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Timetable viewer.
 * Coordinator: switch between the generated options, every view, exports, approve.
 * Faculty: only their own classes. Student: only their division (and lab batch). Both only after approval.
 */
export default function TimetablePage({ user, wf, actions, busy, go, identity, setIdentity }) {
  const isCoord = user.role === "coordinator";
  const options = optionsOf(wf.result);
  const optionId = isCoord ? (wf.previewId || options[0]?.id) : wf.approvedId;
  const result = isCoord ? (wf.result?.success ? resultForOption(wf.result, optionId) : null) : publishedResult(wf);

  const [view, setView] = useState("division");
  const [selected, setSelected] = useState("");
  const [department, setDepartment] = useState("");
  const [academicYear, setAcademicYear] = useState(defaultAcademicYear());
  const [pdfBusy, setPdfBusy] = useState(false);

  // Faculty/students: their own rows only, shown as one personal sheet.
  const personalView = user.role === "faculty" ? "faculty" : "division";
  const personalValue = user.role === "faculty" ? identity.facultyId : identity.divisionId;
  const activeView = isCoord ? view : personalView;
  const opts = useMemo(() => (isCoord ? viewOptions(result, view) : []), [isCoord, result, view]);
  const activeSelection = isCoord ? (opts.some((o) => o.value === selected) ? selected : opts[0]?.value || "") : String(personalValue || "");
  const rows = useMemo(() => (isCoord ? rowsFor(result, view, activeSelection) : myRows(result, user.role, identity)), [isCoord, result, view, activeSelection, user.role, identity]);
  const meta = { department, academicYear };

  if (!result) {
    return (
      <div className="dev">
        <div className="panel empty-state">
          <Hourglass size={30} />
          {isCoord ? <><h3>No timetable generated yet</h3><p className="muted">Generate timetable options first, then preview them here.</p><button onClick={() => go("generate")}>Generate options</button></>
            : <><h3>Not published yet</h3><p className="muted">Your timetable will appear here once the coordinator approves it.</p></>}
        </div>
      </div>
    );
  }

  function makePdf(all) {
    setPdfBusy(true);
    setTimeout(() => {
      try {
        if (all) downloadAllDivisionsPdf(result, meta);
        else downloadPdf({ ...result, timetable: rows }, activeView, activeSelection, meta, isCoord ? opts.find((o) => o.value === activeSelection)?.label : undefined);
      } finally {
        setPdfBusy(false);
      }
    }, 30);
  }
  const approve = () => {
    if (!window.confirm(`Approve ${optionId} and publish it to faculty and students?`)) return;
    actions.publish(optionId);
  };
  const isPublished = wf.status === "approved" && wf.approvedId === optionId;

  return (
    <div className="generate">
      {isCoord && (
        <div className={`panel status-strip ${isPublished ? "ok" : ""}`}>
          <div className="option-tabs">
            {options.map((o) => (
              <button key={o.id} type="button" className={o.id === optionId ? "active" : ""} onClick={() => actions.setPreview(o.id)}>
                {o.id}{o.recommended && <Award size={13} />}{wf.status === "approved" && wf.approvedId === o.id && <CheckCircle2 size={13} />}
                {o.score != null && <small>score {o.score}</small>}
              </button>
            ))}
          </div>
          {isPublished
            ? <span className="approved-tag"><CheckCircle2 size={16} /> Published — visible to faculty and students</span>
            : <button className="generate-btn" type="button" disabled={busy === "publish"} onClick={approve}><CheckCircle2 size={16} /> {wf.status === "approved" ? "Publish this option instead" : "Approve & publish this option"}</button>}
        </div>
      )}
      {!isCoord && (
        <div className="panel">
          <IdentityPicker role={user.role} result={result} identity={identity} setIdentity={setIdentity} compact />
        </div>
      )}
      {!isCoord && !personalValue ? null : (
        <div className="panel">
          <div className="view-bar">
            {isCoord && (
              <>
                <div className="tabs">
                  {[["division", "By division"], ["faculty", "By teacher"], ["room", "By room"]].map(([key, label]) => (
                    <button type="button" key={key} className={view === key ? "active" : ""} onClick={() => { setView(key); setSelected(""); }}>{label}</button>
                  ))}
                </div>
                <select value={activeSelection} onChange={(e) => setSelected(e.target.value)}>
                  {opts.map((o) => <option key={o.value} value={o.value}>{view === "room" ? `Room ${o.label}` : o.label}</option>)}
                </select>
              </>
            )}
            <div className="export-buttons">
              <button type="button" className="pdf-btn" disabled={pdfBusy} onClick={() => makePdf(false)}>
                {pdfBusy ? <Loader2 size={16} className="spin" /> : <FileDown size={16} />} Download PDF
              </button>
              {isCoord && view === "division" && (
                <button type="button" className="csv-btn" disabled={pdfBusy} onClick={() => makePdf(true)}>
                  <Files size={16} /> All divisions (PDF)
                </button>
              )}
              {isCoord && (
                <button type="button" className="csv-btn" onClick={() => downloadCsv(result)}>
                  <CalendarDays size={16} /> CSV
                </button>
              )}
            </div>
          </div>
          {isCoord && (
            <div className="sheet-meta">
              <label>
                <span>Department</span>
                <input type="text" value={department} placeholder="e.g. Computer Science and Engineering" onChange={(e) => setDepartment(e.target.value)} />
              </label>
              <label>
                <span>Academic year</span>
                <input type="text" value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} />
              </label>
            </div>
          )}
          <TimetableSheet result={result} rows={rows} view={activeView} value={activeSelection} meta={meta} />
        </div>
      )}
    </div>
  );
}
