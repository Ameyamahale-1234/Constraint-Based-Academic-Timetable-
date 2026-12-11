import { useCallback, useEffect, useState } from "react";
import {
  LayoutDashboard, Users, BookOpen, Building2, CalendarDays, Clock, ShieldCheck, Menu, GraduationCap,
  ClipboardList, Sparkles, AlertTriangle, LogOut, Table2, Database, Loader2, XCircle, CheckCircle2, X
} from "lucide-react";
import "./App.css";
import "./dev.css";
import "./theme.css";
import { ENTITIES, useStored } from "./store";
import { ROLES } from "./auth";
import { LABEL, wfFromServer, wfFromPublished } from "../../engines/E4-timetable-review/client/workflow";
import { api, getSession, signOut, onSessionEnded } from "./api";
import Login from "./Login";
import EntityPage from "./EntityPage";
import GenerateTimetable from "./GenerateTimetable";
import E2 from "./pages/E2";
import Dashboard from "./pages/Dashboard";
import Conflicts from "./pages/Conflicts";
import TimetablePage from "./pages/TimetablePage";

const ENTITY_ICONS = { courses: BookOpen, faculty: Users, rooms: Building2, divisions: GraduationCap, slots: Clock, assignments: ClipboardList };
const ENTITY_HINTS = {
  courses: "Subjects offered this term, with their weekly hours.",
  faculty: "Teachers who can be scheduled, and their weekly hour limits.",
  rooms: "Classrooms and labs available for scheduling.",
  divisions: "Student divisions and their lab batches.",
  slots: "The college's class periods.",
  assignments: "Who teaches which course to which division or batch.",
};
const NAV = {
  coordinator: [
    { section: "Overview" },
    { id: "dashboard", name: "Dashboard", icon: LayoutDashboard, sub: "Your term at a glance — import or review your academic data here" },
    { section: "Academic data" },
    ...Object.entries(ENTITIES).map(([key, e]) => ({ id: "entity:" + key, name: e.title, icon: ENTITY_ICONS[key], sub: ENTITY_HINTS[key] })),
    { section: "Timetable" },
    { id: "e2", name: "Data Check", icon: ShieldCheck, sub: "Find missing or wrong data before generating" },
    { id: "generate", name: "Generate & Review", icon: Sparkles, sub: "Generate timetable options, compare them and publish one" },
    { id: "timetable", name: "Timetable", icon: Table2, sub: "Preview by division, teacher or room and export" },
    { id: "conflicts", name: "Problems & Audit", icon: AlertTriangle, sub: "Why a run failed, or proof the timetable is clash-free" }
  ],
  faculty: [
    { id: "dashboard", name: "Dashboard", icon: LayoutDashboard, sub: "Today's classes and your teaching load" },
    { id: "timetable", name: "My Timetable", icon: CalendarDays, sub: "Your weekly teaching schedule" }
  ],
  student: [
    { id: "dashboard", name: "Dashboard", icon: LayoutDashboard, sub: "Today's classes and your week" },
    { id: "timetable", name: "My Timetable", icon: CalendarDays, sub: "Your division's weekly timetable" }
  ]
};
const EMPTY_DATA = Object.fromEntries(Object.keys(ENTITIES).map((k) => [k, []]));

function App() {
  const [user, setUser] = useState(() => { const u = getSession()?.user; return u && ROLES[u.role] ? u : null; });
  const [page, setPage] = useState("dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [e2, setE2] = useStored("e2", { payload: null, schedule: null, sent: false });
  const [identity, setIdentity] = useStored("identity", {});
  const [previewId, setPreviewId] = useStored("previewId", null);
  const [ws, setWs] = useState(null);          // workspace from the database
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(null);      // 'generate' | 'publish' | 'save' | null
  const [toast, setToast] = useState(null);

  const notify = useCallback((t) => { setToast(t); if (t?.ok) setTimeout(() => setToast((cur) => (cur === t ? null : cur)), 3500); }, []);
  const load = useCallback(async () => {
    setLoadError(null);
    try { setWs(await api("GET", "/workspace")); } catch (e) { setLoadError(e); }
  }, []);

  useEffect(() => {
    if (!user) return;
    load();
  }, [user, load]);
  useEffect(() => { onSessionEnded(() => { setUser(null); setWs(null); }); }, []);

  const login = (u) => { setUser(u); setPage("dashboard"); };
  const logout = () => { signOut(); setUser(null); setWs(null); };

  if (!user) return <Login onLogin={login} />;

  const isCoord = user.role === "coordinator";
  const data = ws?.data || EMPTY_DATA;
  const wf = isCoord ? wfFromServer(ws?.latest, previewId) : wfFromPublished(ws?.published);

  /** Runs a server action; shows errors (with details) in the toast. Returns the response or null. */
  async function run(kind, fn, okText) {
    setBusy(kind);
    try {
      const out = await fn();
      if (okText) notify({ ok: true, text: okText });
      return out;
    } catch (e) {
      notify({ ok: false, text: e.message, details: e.details });
      return null;
    } finally {
      setBusy(null);
    }
  }
  /** Saves one or more data pages; the page shows the change at once and is corrected from the server reply. */
  async function saveData(partial, okText) {
    const before = ws;
    setWs((cur) => (cur ? { ...cur, data: { ...cur.data, ...partial } } : cur));
    const out = await run("save", () => api("PUT", "/workspace/data", partial), okText);
    if (out) {
      setWs((cur) => ({ ...cur, data: out.data }));
      if (out.warnings?.length) notify({ ok: true, text: "Saved, with notes:", details: out.warnings });
    } else setWs(before);
    return out;
  }
  const actions = {
    saveData,
    async generate(opts) {
      const out = await run("generate", () => api("POST", "/workspace/generate", opts));
      if (out) { setWs(out); setPreviewId(null); }
      return out;
    },
    async publish(optionId) {
      const out = await run("publish", () => api("POST", "/workspace/publish", { optionId }), `${optionId} is published. Faculty and students can see it now.`);
      if (out) { setWs(out); setPreviewId(optionId); }
      return out;
    },
    async unpublish() {
      const out = await run("publish", () => api("POST", "/workspace/unpublish"), "The timetable was withdrawn.");
      if (out) setWs(out);
      return out;
    },
    setPreview: setPreviewId,
  };

  const counts = Object.fromEntries(Object.keys(ENTITIES).map((k) => [k, data[k].length]));
  const nav = NAV[user.role];
  const current = nav.find((n) => n.id === page) || nav.find((n) => n.id);
  const pageId = current.id;

  let content;
  if (loadError) {
    content = (
      <div className="dev"><div className="panel empty-state">
        <XCircle size={30} />
        <h3>Could not load data from the database</h3>
        <p className="muted">{loadError.message}</p>
        <p className="muted small">If this keeps happening, check that the Supabase project is not paused and that the server is running.</p>
        <button onClick={load}>Try again</button>
      </div></div>
    );
  } else if (!ws) {
    content = <div className="dev"><div className="panel empty-state"><Loader2 size={30} className="spin" /><h3>Loading from the database…</h3></div></div>;
  } else if (pageId.startsWith("entity:")) {
    const key = pageId.split(":")[1];
    content = <div className="dev"><EntityPage key={key} entity={ENTITIES[key]} rows={data[key]} setRows={(rows) => saveData({ [key]: rows })} /></div>;
  } else if (pageId === "e2") content = <div className="dev"><E2 e2={e2} setE2={setE2} e1={data} wf={wf} go={setPage} actions={actions} /></div>;
  else if (pageId === "generate") content = <GenerateTimetable e1={data} wf={wf} actions={actions} busy={busy} published={ws.published} go={setPage} />;
  else if (pageId === "timetable") content = <TimetablePage user={user} wf={wf} actions={actions} busy={busy} go={setPage} identity={identity} setIdentity={setIdentity} />;
  else if (pageId === "conflicts") content = <div className="dev"><Conflicts wf={wf} go={setPage} /></div>;
  else content = <div className="dev"><Dashboard user={user} counts={counts} go={setPage} wf={wf} identity={identity} setIdentity={setIdentity} actions={actions} /></div>;

  const title = pageId === "dashboard" ? `Welcome, ${user.name}` : current.name;

  return (
    <div className="app">
      <aside className={`sidebar ${sidebarOpen ? "" : "collapsed"}`}>
        <div className="brand">
          <div className="brand-icon"><CalendarDays size={22} /></div>
          {sidebarOpen && <div><h2>ClassSync</h2><span>Smart Academic Timetable</span></div>}
        </div>
        <nav>
          {nav.map((item) => {
            if (item.section) return sidebarOpen ? <p className="nav-label" key={item.section}>{item.section}</p> : null;
            const Icon = item.icon;
            return (
              <button key={item.id} className={`nav-item ${pageId === item.id ? "active" : ""}`} onClick={() => setPage(item.id)} title={item.name}>
                <Icon size={18} />
                {sidebarOpen && <span>{item.name}</span>}
              </button>
            );
          })}
        </nav>
        <button className="sidebar-footer" onClick={logout} title="Sign out">
          <LogOut size={18} />
          {sidebarOpen && <span>Sign out</span>}
        </button>
      </aside>

      <main className="main">
        <header className="topbar">
          <button className="menu-button" onClick={() => setSidebarOpen(!sidebarOpen)} title="Toggle menu"><Menu size={20} /></button>
          <div className="topbar-right">
            {ws && <span className="db-pill" title="Data is stored in Supabase">{busy === "save" ? <Loader2 size={14} className="spin" /> : <Database size={14} />}{ws.term.name}</span>}
            <span className={`status status-${wf.status}`}><i />{LABEL[wf.status]}</span>
            <div className="who">
              <strong>{user.name}</strong>
              <small>{ROLES[user.role].label}</small>
            </div>
            <div className="profile">{user.name.slice(0, 2).toUpperCase()}</div>
          </div>
        </header>
        <section className="content">
          <div className="page-head">
            <span className="eyebrow">{ROLES[user.role].label}</span>
            <h1>{title}</h1>
            {current.sub && <p>{current.sub}</p>}
          </div>
          {content}
        </section>
      </main>

      {toast && (
        <div className={`toast ${toast.ok ? "ok" : "fail"}`} role="status">
          {toast.ok ? <CheckCircle2 size={18} /> : <XCircle size={18} />}
          <div>
            <b>{toast.text}</b>
            {toast.details?.length > 0 && <ul>{toast.details.slice(0, 8).map((d, i) => <li key={i}>{d}</li>)}{toast.details.length > 8 && <li>…and {toast.details.length - 8} more</li>}</ul>}
          </div>
          <button type="button" onClick={() => setToast(null)} title="Close"><X size={16} /></button>
        </div>
      )}
    </div>
  );
}

export default App;
