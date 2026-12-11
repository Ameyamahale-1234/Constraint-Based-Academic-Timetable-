import { useState } from "react";
import { Loader2, CheckCircle2, AlertTriangle, XCircle, Sparkles, ShieldCheck, Eye, Award, Undo2, Database } from "lucide-react";
import "./GenerateTimetable.css";
import { ENTITIES } from "./store";
import { LABEL, optionsOf, MEASURE_TEXT } from "../../engines/E4-timetable-review/client/workflow";

/**
 * Generate & Review: (1) generate 2-3 different conflict-free timetable options from the academic data,
 * (2) the coordinator compares them, previews and approves one. Data import lives on the Dashboard.
 */
export default function GenerateTimetable({ e1, wf, actions, busy, published, go }) {
  const [collegeName, setCollegeName] = useState(() => wf.result?.collegeName && wf.result.collegeName !== "College" ? wf.result.collegeName : "");
  const [optionCount, setOptionCount] = useState(3);
  const result = wf.result;
  const counts = Object.fromEntries(Object.keys(ENTITIES).map((k) => [k, e1[k].length]));
  const hasData = counts.courses + counts.faculty + counts.assignments > 0;
  const loading = busy === "generate";
  const options = optionsOf(result);

  async function handleGenerate() {
    if (wf.status === "approved" && !window.confirm("A timetable is already published. Generating again creates new options; the published one stays visible until you publish a new option. Continue?")) return;
    await actions.generate({ collegeName, solutionCount: Number(optionCount) });
  }

  const preview = (id) => { actions.setPreview(id); go("timetable"); };
  const approve = (id) => {
    if (!window.confirm(`Approve ${id} and publish it to faculty and students?`)) return;
    actions.publish(id);
  };
  const unpublish = () => { if (window.confirm("Withdraw the published timetable? Faculty and students will no longer see it.")) actions.unpublish(); };

  // Best (lowest) value of each measure across options, to highlight it.
  const best = {};
  for (const o of options) for (const b of o.breakdown || []) best[b.key] = Math.min(best[b.key] ?? Infinity, b.value);

  return (
    <div className="generate">
      <div className="panel">
        <h2 className="section-title"><span className="step-num">1</span> Generate timetable options</h2>
        <p className="muted">The scheduler builds several different clash-free timetables, scores each one for quality (fewer gaps, evenly spread days, no overloaded teachers), and recommends the best. You then choose which one to publish.</p>
        {hasData && (
          <p className="data-line">
            <Database size={14} /> Using {counts.courses} courses, {counts.faculty} teachers, {counts.rooms} rooms, {counts.divisions} divisions and {counts.assignments} teaching assignments
            {" · "}<button type="button" className="link-btn" onClick={() => go("dashboard")}>change data</button>
          </p>
        )}
        <div className="form-grid">
          <label>
            <span>College name</span>
            <input type="text" placeholder="e.g. KLE Technological University" value={collegeName} onChange={(e) => setCollegeName(e.target.value)} />
          </label>
          <label>
            <span>Number of options</span>
            <select value={optionCount} onChange={(e) => setOptionCount(e.target.value)}>
              <option value="2">2 options</option>
              <option value="3">3 options</option>
            </select>
          </label>
        </div>
        <div className="button-row">
          <button className="generate-btn" type="button" disabled={loading || !hasData} onClick={handleGenerate}>
            {loading ? <Loader2 size={18} className="spin" /> : <Sparkles size={18} />}
            {loading ? "Generating options…" : "Generate timetable options"}
          </button>
          <button className="secondary-btn" type="button" onClick={() => go("e2")}><ShieldCheck size={16} /> Check data first</button>
        </div>
        {!hasData && <p className="muted">No academic data yet. <button type="button" className="link-btn" onClick={() => go("dashboard")}>Import an Excel workbook on the Dashboard</button> or add data on the Academic data pages.</p>}
      </div>

      {result && !result.success && (
        <div className="panel result-banner fail">
          <div className="banner-title"><XCircle size={22} /><h2>No timetable could be generated</h2></div>
          <ul className="error-list">
            {(result.errors || []).slice(0, 8).map((e, i) => <li key={i}>{e}</li>)}
            {(result.errors || []).length > 8 && <li>…and {result.errors.length - 8} more.</li>}
          </ul>
          <div className="button-row"><button className="secondary-btn" type="button" onClick={() => go("conflicts")}>See all problems and how to fix them</button></div>
        </div>
      )}

      {result?.success && (
        <div className="panel review">
          <div className="review-head">
            <div>
              <h2 className="section-title"><span className="step-num">2</span> Review and approve</h2>
              <p className="muted">
                {options.length} clash-free option{options.length === 1 ? "" : "s"} · {result.summary.placed}/{result.summary.sessions} classes placed in each ·
                generated in {(result.summary.timeMs / 1000).toFixed(1)} s. Lower quality score = better timetable.
              </p>
            </div>
            <span className={`pill pill-${wf.status}`}>{LABEL[wf.status]}</span>
          </div>
          {published && !published.fromLatestRun && (
            <p className="note-banner"><CheckCircle2 size={15} /> An earlier timetable ({published.optionId}) is still published. Faculty and students keep seeing it until you publish one of these options.</p>
          )}

          <div className="options">
            {options.map((o) => {
              const isApproved = wf.status === "approved" && wf.approvedId === o.id;
              return (
                <article key={o.id} className={`option ${o.recommended ? "recommended" : ""} ${isApproved ? "approved" : ""}`}>
                  <header>
                    <h3>{o.id}</h3>
                    {o.recommended && <span className="tag rec"><Award size={13} /> Recommended</span>}
                    {isApproved && <span className="tag ok"><CheckCircle2 size={13} /> Published</span>}
                  </header>
                  <div className="score">
                    <strong>{o.score ?? "—"}</strong>
                    <span>quality score</span>
                  </div>
                  <ul className="measures">
                    {(o.breakdown || []).map((b) => (
                      <li key={b.key} className={options.length > 1 && b.value === best[b.key] ? "best" : ""}>
                        <span>{MEASURE_TEXT[b.key] || b.label}</span><b>{b.value}</b>
                      </li>
                    ))}
                  </ul>
                  <p className="option-meta">
                    <span className={o.auditPassed ? "good" : "bad"}>{o.auditPassed ? "✓ Passed clash audit" : "✗ Audit failed"}</span>
                    {!o.recommended && <span>{Math.round((o.differenceFromRecommended || 0) * 100)}% different from recommended</span>}
                  </p>
                  <div className="option-actions">
                    <button type="button" className="secondary-btn" onClick={() => preview(o.id)}><Eye size={15} /> Preview</button>
                    {!isApproved && <button type="button" className="generate-btn small" disabled={!o.auditPassed || busy === "publish"} onClick={() => approve(o.id)}><CheckCircle2 size={15} /> {wf.status === "approved" ? "Publish this instead" : "Approve & publish"}</button>}
                    {isApproved && <button type="button" className="secondary-btn" disabled={busy === "publish"} onClick={unpublish}><Undo2 size={15} /> Withdraw</button>}
                  </div>
                </article>
              );
            })}
          </div>

          {result.selection?.notes?.length > 0 && <p className="muted small">{result.selection.notes.join(" ")}</p>}
          {result.warnings?.length > 0 && (
            <details className="warnings">
              <summary><AlertTriangle size={15} /> {result.warnings.length} note(s)</summary>
              <ul>{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
