import { useEffect, useRef, useState } from 'react';
import { supabase } from './utils/supabase';
import Timer from './Timer.jsx';
import RichEditor, { toPlainText, toSafeHtml } from './RichEditor.jsx';

const PREFS_KEY = 'ambot365_workshop_prefs';
const WEBSITE_LOGO = 'https://ambot365.com/assets/AmBot%20365-Logo-DRLX41D4.png';
const INCLUDED_LOGO = '/logo.png';
// Used until the days table exists (run supabase/schema.sql), and as the starting list.
const DEFAULT_DAYS = [{ id: 'day1', name: 'Day 1', position: 0 }, { id: 'day2', name: 'Day 2', position: 1 }];
const ICONS = [['none', 'No icon'], ['copilot', 'Microsoft 365 Copilot'], ['m365', 'Microsoft 365'], ['word', 'Word'], ['excel', 'Excel'], ['powerpoint', 'PowerPoint'], ['outlook', 'Outlook'], ['teams', 'Teams'], ['onenote', 'OneNote / Notebook'], ['sharepoint', 'SharePoint'], ['onedrive', 'OneDrive'], ['loop', 'Loop'], ['forms', 'Forms'], ['powerbi', 'Power BI'], ['image', 'Image generation']];
// Icon names saved before the official logos map onto them.
const ICON_ALIASES = { skills: 'copilot', note: 'onenote', generic: 'm365' };
// Practice topics are marked by this ID prefix (same as the Excel template's Topic ID column).
const PRACTICE_PREFIX = '__ambot_practice__';
const isPractice = t => t.id.startsWith(PRACTICE_PREFIX);
// A topic shows the icon chosen for it; "No icon" with nothing uploaded shows nothing.
const showIcon = t => t.icon !== 'none' || !!safeIconData(t.iconData);
const SETTINGS_TABS = [
  ['content', 'Course content', 'Titles and topics', 'M4 5h16M4 12h16M4 19h10'],
  ['links', 'Quick links', 'Websites in the Links menu', 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1'],
  ['appearance', 'Appearance', 'Logo and mode names', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 3v18M3 12h9'],
  ['general', 'Timer & backup', 'Chime, download, restore', 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z'],
];
const iconNames = new Set([...ICONS.map(i => i[0]), ...Object.keys(ICON_ALIASES)]);
const makeID = () => 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const normalizedName = name => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const countWords = text => (text.trim() ? text.trim().split(/\s+/).length : 0);
const nextPosition = rows => rows.reduce((m, r) => Math.max(m, r.position ?? 0), -1) + 1;

function safeIconData(value) { return typeof value === 'string' && value.length <= 180000 && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(value) ? value : ''; }
function checkedUrl(raw) { try { const u = new URL(String(raw).trim()); if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return null; return u.href; } catch { return null; } }

// Validates an imported backup (same format the original HTML exported).
function safeDays(value) {
  if (!Array.isArray(value) || !value.length) return null;
  const seen = new Set();
  const clean = value.slice(0, 30).filter(d => d && d.id && typeof d.name === 'string' && d.name.trim() && !seen.has(String(d.id)) && seen.add(String(d.id))).map((d, i) => ({ id: String(d.id).slice(0, 80), name: d.name.trim().slice(0, 45), position: i }));
  return clean.length ? clean : null;
}
function safeTopics(t, dayIds) {
  if (!Array.isArray(t) || !t.length || t.length > 150) return null;
  const seenTopics = new Set(), seenTabs = new Set();
  const clean = t.map((topic, position) => {
    if (!topic || !Array.isArray(topic.tabs) || !topic.tabs.length) return null;
    let id = String(topic.id || makeID()); if (seenTopics.has(id)) id = makeID(); seenTopics.add(id);
    const tabs = topic.tabs.slice(0, 120).map((tab, i) => { if (!tab) return null; let tid = String(tab.id || makeID()); if (seenTabs.has(tid)) tid = makeID(); seenTabs.add(tid); return { id: tid, name: String(tab.name || 'Prompt').slice(0, 65), text: String(tab.text || '').slice(0, 200000), position: i }; });
    if (!tabs.every(Boolean)) return null;
    return { id, name: String(topic.name || 'Topic').slice(0, 45), icon: iconNames.has(topic.icon) ? topic.icon : 'generic', iconData: safeIconData(topic.iconData), day: dayIds.includes(topic.day) ? topic.day : dayIds[0], position, tabs };
  });
  return clean.every(Boolean) ? clean : null;
}
function safeLinks(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 75).filter(x => x && typeof x.name === 'string' && checkedUrl(x.url)).map((x, i) => ({ id: String(x.id || makeID()), name: x.name.slice(0, 65), url: checkedUrl(x.url), position: i }));
}

const topicRow = t => ({ id: t.id, name: t.name, icon: t.icon, icon_data: t.iconData || '', day: t.day, position: t.position });
const promptRow = (topicId, p) => ({ id: p.id, topic_id: topicId, name: p.name, text: p.text, position: p.position });

function loadPrefs() {
  try { const p = JSON.parse(localStorage.getItem(PREFS_KEY)); if (p && typeof p === 'object') return p; } catch { /* storage unavailable */ }
  return {};
}

const imgSVG = <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9" r="1.5" /><path d="m4 17 5-5 3.3 3.2 2.6-2.6L21 19" /></svg>;
const panelSVG = <svg className="svgicon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
const upSVG = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg>;
const downSVG = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;
const editSVG = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z" /></svg>;
const trashSVG = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15" /></svg>;
const gearSVG = <svg className="svgicon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>;
function AppIcon({ icon, iconData }) {
  const uploaded = safeIconData(iconData);
  if (uploaded) return <span className="appicon custom" aria-hidden="true"><img src={uploaded} alt="" /></span>;
  const value = ICON_ALIASES[icon] || (iconNames.has(icon) ? icon : 'm365');
  if (value === 'image') return <span className="appicon image" aria-hidden="true">{imgSVG}</span>;
  return <span className="appicon product" aria-hidden="true"><img src={`/icons/${value}.svg`} alt="" /></span>;
}

// A native <select> cannot show pictures, so this is a small listbox that shows each icon beside its name.
function IconSelect({ id, value, onChange }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(), buttonRef = useRef(), listRef = useRef();
  const index = Math.max(0, ICONS.findIndex(([v]) => v === value));
  const iconOf = v => (v === 'none' ? <span className="appicon icon-none" aria-hidden="true" /> : <AppIcon icon={v} />);
  useEffect(() => {
    if (!open) return;
    listRef.current?.children[index]?.focus();
    const close = e => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close); return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const pick = v => { onChange(v); setOpen(false); buttonRef.current?.focus(); };
  function onListKey(e) {
    const items = [...listRef.current.children], at = items.indexOf(document.activeElement);
    const move = n => { e.preventDefault(); items[Math.min(items.length - 1, Math.max(0, n))]?.focus(); };
    if (e.key === 'ArrowDown') move(at + 1);
    else if (e.key === 'ArrowUp') move(at - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(items.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (at >= 0) pick(ICONS[at][0]); }
    // Esc closes only this list, not the Settings window behind it.
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); buttonRef.current?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  }
  return (
    <div className="icon-select" ref={wrapRef}>
      <button ref={buttonRef} id={id} type="button" className="form-field icon-select-button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(o => !o)} onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); } }}>
        {iconOf(ICONS[index][0])}<span className="icon-select-label">{ICONS[index][1]}</span>
      </button>
      {open && (
        <ul ref={listRef} className="icon-select-list" role="listbox" aria-labelledby={id} onKeyDown={onListKey}>
          {ICONS.map(([v, label]) => <li key={v} role="option" tabIndex={-1} aria-selected={v === value} onClick={() => pick(v)}>{iconOf(v)}<span>{label}</span></li>)}
        </ul>
      )}
    </div>
  );
}

export default function App({ onSignOut }) {
  const [topics, setTopics] = useState([]);
  const [links, setLinks] = useState([]);
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [daysTableReady, setDaysTableReady] = useState(true);
  const [dayForm, setDayForm] = useState({ editingId: null, name: '' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [prefs, setPrefs] = useState(() => ({ selectedTopic: null, activeTabs: {}, collapsedDays: { day1: false, day2: true }, chime: false, logoMode: 'included', logoData: '', ...loadPrefs() }));
  const [toast, setToast] = useState({ msg: '', show: false });
  const [linksOpen, setLinksOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState('content');
  const [nameModal, setNameModal] = useState(null); // 'add' | 'rename' | null
  const [nameInput, setNameInput] = useState('');
  const [topicForm, setTopicForm] = useState({ editingId: null, adding: null, name: '', day: 'day1', icon: 'copilot', iconData: '' });
  const [linkForm, setLinkForm] = useState({ editingId: null, name: '', url: '' });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const toastTimer = useRef(), pendingText = useRef({}), iconUploadVersion = useRef(0);
  const editorRef = useRef(), linksHolderRef = useRef(), closeSettingsRef = useRef(), nameInputRef = useRef(), topicNameRef = useRef(), linkNameRef = useRef();
  const drawerPrevFocus = useRef(null);
  const iconFileRef = useRef(), logoFileRef = useRef(), backupFileRef = useRef();

  const notify = msg => { setToast({ msg, show: true }); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(t => ({ ...t, show: false })), 3000); };
  // Every write goes through here so a failed save is never silent.
  const db = async query => { const { error } = await query; if (error) { notify('Not saved to database: ' + error.message); return false; } return true; };
  const updatePrefs = patch => setPrefs(p => ({ ...p, ...patch }));
  const modeNames = { workshop: prefs.modeNames?.workshop || 'Workshop', practice: prefs.modeNames?.practice || 'Practice' };
  const [modeForm, setModeForm] = useState(modeNames);
  function submitModeNames(e) {
    e.preventDefault();
    const workshop = modeForm.workshop.trim().slice(0, 30), practice = modeForm.practice.trim().slice(0, 30);
    if (!workshop || !practice) { notify('Both modes need a name.'); return; }
    updatePrefs({ modeNames: { workshop, practice } }); setModeForm({ workshop, practice }); notify('Mode names saved.');
  }

  useEffect(() => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* prefs are a convenience only */ } }, [prefs]);

  async function loadAll() {
    const [t, p, l, d] = await Promise.all([
      supabase.from('topics').select('*').order('position'),
      supabase.from('prompts').select('*').order('position'),
      supabase.from('links').select('*').order('position'),
      supabase.from('days').select('*').order('position'),
    ]);
    const error = t.error || p.error || l.error;
    if (error) { setLoadError(error.message); setLoading(false); return; }
    // Without the days table the app keeps working with Day 1 / Day 2, but days cannot be edited.
    setDaysTableReady(!d.error);
    setDays(!d.error && d.data.length ? d.data : DEFAULT_DAYS);
    setTopics(t.data.map(x => ({ id: x.id, name: x.name, icon: x.icon, iconData: x.icon_data, day: x.day, position: x.position, tabs: p.data.filter(y => y.topic_id === x.id) })));
    setLinks(l.data);
    setLoadError(''); setLoading(false);
  }
  useEffect(() => { loadAll(); }, []);

  const railMode = !!prefs.sidebarCollapsed;
  const allDaysOpen = days.every(d => !prefs.collapsedDays[d.id]);
  const [topicQuery, setTopicQuery] = useState('');
  const query = topicQuery.trim().toLowerCase(), searching = !!query;
  const visibleTopics = topics.filter(t => isPractice(t) === !!prefs.practiceMode);
  // A topic whose day was removed outside the app is shown under the first day.
  const dayOf = t => (days.some(d => d.id === t.day) ? t.day : days[0].id);
  const current = visibleTopics.find(t => t.id === prefs.selectedTopic) || visibleTopics[0];
  const currentTab = current && (current.tabs.find(x => x.id === prefs.activeTabs[current.id]) || current.tabs[0]);
  const setTopic = (id, fn) => setTopics(ts => ts.map(t => (t.id === id ? fn(t) : t)));
  const selectTopic = id => updatePrefs({ selectedTopic: id });
  const doneTabs = prefs.doneTabs || {};
  const toggleDone = id => updatePrefs({ doneTabs: { ...doneTabs, [id]: !doneTabs[id] } });
  const selectTab = (topicId, tabId) => setPrefs(p => ({ ...p, activeTabs: { ...p.activeTabs, [topicId]: tabId } }));

  // ---- Prompt text: optimistic local update, debounced single-row save.
  function flushText(id) { const job = pendingText.current[id]; if (!job) return; clearTimeout(job.timer); delete pendingText.current[id]; return db(supabase.from('prompts').update({ text: job.text }).eq('id', id)); }
  function onEditorChange(text) {
    const id = currentTab.id;
    setTopic(current.id, t => ({ ...t, tabs: t.tabs.map(x => (x.id === id ? { ...x, text } : x)) }));
    clearTimeout(pendingText.current[id]?.timer);
    pendingText.current[id] = { text, timer: setTimeout(() => flushText(id), 700) };
  }
  const flushAll = () => Promise.all(Object.keys(pendingText.current).map(flushText));
  // Save unsent prompt text while the session is still valid.
  async function signOut() { await flushAll(); onSignOut(); }
  useEffect(() => { window.addEventListener('pagehide', flushAll); return () => window.removeEventListener('pagehide', flushAll); }, []);

  async function copyPrompt() {
    const text = toPlainText(currentTab?.text || ''); if (!text.trim()) { notify('This prompt is empty.'); return; }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      // Plain text for Copilot; apps that accept formatting (Word, Outlook) also get the bold and highlights.
      if (window.ClipboardItem && navigator.clipboard.write) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([toSafeHtml(currentTab.text)], { type: 'text/html' }) })]);
      else await navigator.clipboard.writeText(text);
      notify('Prompt copied.');
    } catch { const e = editorRef.current; e.selectAll(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* unsupported */ } notify(ok ? 'Prompt copied.' : 'Selected your prompt. Press Ctrl+C to copy.'); }
  }
  async function pastePrompt() {
    const editor = editorRef.current;
    try {
      if (!navigator.clipboard?.readText) throw new Error('no clipboard');
      const pasted = await navigator.clipboard.readText(); if (!pasted) { notify('Nothing to paste.'); return; }
      editor.insertText(pasted); notify('Text pasted.');
    } catch { editor.focus(); notify('Press Ctrl+V to paste (clipboard permission is unavailable).'); }
  }

  // ---- Prompt tabs
  function openNameModal(mode) { setNameModal(mode); setNameInput(mode === 'rename' ? currentTab.name : ''); setTimeout(() => nameInputRef.current?.focus(), 20); }
  async function submitNameModal(e) {
    e.preventDefault(); const name = nameInput.trim().slice(0, 65); if (!name) return; const mode = nameModal;
    if (mode === 'rename') {
      const id = currentTab.id;
      setTopic(current.id, t => ({ ...t, tabs: t.tabs.map(x => (x.id === id ? { ...x, name } : x)) }));
      setNameModal(null);
      if (await db(supabase.from('prompts').update({ name }).eq('id', id))) notify('Prompt tab renamed.');
    } else {
      const tab = { id: makeID(), name, text: '', position: nextPosition(current.tabs) };
      setTopic(current.id, t => ({ ...t, tabs: [...t.tabs, tab] })); selectTab(current.id, tab.id);
      setNameModal(null); editorRef.current?.focus();
      if (await db(supabase.from('prompts').insert(promptRow(current.id, tab)))) notify('New prompt tab added.');
    }
  }
  async function deleteTab() {
    if (current.tabs.length < 2 || !confirm('Delete the prompt tab "' + currentTab.name + '" and its content?')) return;
    const id = currentTab.id; flushText(id);
    setTopic(current.id, t => ({ ...t, tabs: t.tabs.filter(x => x.id !== id) })); selectTab(current.id, current.tabs.find(x => x.id !== id).id);
    if (await db(supabase.from('prompts').delete().eq('id', id))) notify('Prompt tab deleted.');
  }

  // ---- Topics
  async function moveTopic(id, delta) {
    const t = topics.find(x => x.id === id); if (!t) return;
    const members = topics.filter(x => x.day === t.day && isPractice(x) === isPractice(t)), other = members[members.indexOf(t) + delta]; if (!other) return;
    const a = topics.indexOf(t), b = topics.indexOf(other);
    const next = [...topics]; [next[a], next[b]] = [{ ...other, position: t.position }, { ...t, position: other.position }];
    // Positions may collide after imports; fall back to array order when they do.
    if (t.position === other.position) { next.forEach((x, i) => { next[i] = { ...x, position: i }; }); }
    setTopics(next);
    const changed = next.filter(x => topics.find(y => y.id === x.id).position !== x.position);
    if (await db(supabase.from('topics').upsert(changed.map(topicRow)))) notify(t.name + ' moved ' + (delta < 0 ? 'up.' : 'down.'));
  }
  function editTopic(id) { const t = topics.find(x => x.id === id); if (!t) return; setSettingsTab('content'); iconUploadVersion.current++; setTopicForm({ editingId: id, adding: null, name: t.name, day: t.day, icon: t.icon, iconData: t.iconData || '' }); }
  function startAddTopic(day) { iconUploadVersion.current++; setTopicForm({ editingId: null, adding: day, name: '', day, icon: prefs.practiceMode ? 'none' : 'copilot', iconData: '' }); }
  function clearTopicEdit() { iconUploadVersion.current++; setTopicForm({ editingId: null, adding: null, name: '', day: current?.day || days[0]?.id || 'day1', icon: 'copilot', iconData: '' }); }

  // ---- Workshop days (Day 1, Day 2, or any title)
  const needDaysTable = () => { if (daysTableReady) return false; notify('Run supabase/schema.sql in Supabase first to enable editable days.'); return true; };
  const clearDayEdit = () => setDayForm({ editingId: null, name: '' });
  async function submitDay(e) {
    e.preventDefault(); if (needDaysTable()) return;
    const name = dayForm.name.trim().slice(0, 45); if (!name) return;
    let row;
    if (dayForm.editingId) { row = { ...days.find(d => d.id === dayForm.editingId), name }; setDays(ds => ds.map(d => (d.id === row.id ? row : d))); }
    else { if (days.length >= 30) { notify('Maximum of 30 titles.'); return; } row = { id: makeID(), name, position: nextPosition(days) }; setDays(ds => [...ds, row]); }
    clearDayEdit();
    if (await db(supabase.from('days').upsert(row))) notify(dayForm.editingId ? 'Title renamed.' : 'Title added.');
  }
  async function moveDay(id, delta) {
    if (needDaysTable()) return;
    const i = days.findIndex(d => d.id === id), j = i + delta; if (i < 0 || !days[j]) return;
    const next = [...days]; [next[i], next[j]] = [next[j], next[i]];
    const rows = next.map((d, position) => ({ ...d, position })); setDays(rows);
    if (await db(supabase.from('days').upsert(rows))) notify(days[i].name + ' moved ' + (delta < 0 ? 'up.' : 'down.'));
  }
  async function deleteDay(id) {
    if (needDaysTable()) return;
    const d = days.find(x => x.id === id); if (!d || days.length <= 1) return;
    if (topics.some(t => t.day === id)) { notify('Move or delete the topics in "' + d.name + '" first (' + modeNames.workshop + ' and ' + modeNames.practice + ').'); return; }
    if (!confirm('Delete the title "' + d.name + '"?')) return;
    setDays(ds => ds.filter(x => x.id !== id)); if (dayForm.editingId === id) clearDayEdit();
    if (topicForm.day === id) setTopicForm(f => ({ ...f, day: days.find(x => x.id !== id).id }));
    if (await db(supabase.from('days').delete().eq('id', id))) notify('Title deleted.');
  }
  async function onTopicIconFile(e) {
    const file = e.target.files?.[0]; if (!file) return; const version = ++iconUploadVersion.current;
    try {
      if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) throw Error('Choose an image below 5 MB.');
      const url = URL.createObjectURL(file); let image; try { image = new Image(); image.src = url; await image.decode(); } finally { URL.revokeObjectURL(url); }
      if (!image.width || !image.height) throw Error('This image could not be read.');
      const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128; const ctx = canvas.getContext('2d'), scale = Math.min(128 / image.width, 128 / image.height), w = image.width * scale, h = image.height * scale; ctx.drawImage(image, (128 - w) / 2, (128 - h) / 2, w, h);
      const result = canvas.toDataURL('image/png'); if (!safeIconData(result)) throw Error('Choose a simpler or smaller image.'); if (version !== iconUploadVersion.current) return;
      setTopicForm(f => ({ ...f, iconData: result })); notify('Square icon ready. Save the topic to keep it.');
    } catch (err) { if (version === iconUploadVersion.current) notify(err.message || 'Could not load the icon.'); } finally { e.target.value = ''; }
  }
  async function submitTopic(e) {
    e.preventDefault(); const { editingId, icon, iconData } = topicForm, name = topicForm.name.trim().slice(0, 45), day = days.some(d => d.id === topicForm.day) ? topicForm.day : days[0].id; if (!name) return;
    let ok;
    if (editingId) {
      const t = topics.find(x => x.id === editingId); if (!t) return;
      const updated = { ...t, name, icon, iconData, day, position: t.day !== day ? nextPosition(topics) : t.position };
      setTopics(ts => { const rest = ts.filter(x => x.id !== editingId); return t.day !== day ? [...rest, updated] : ts.map(x => (x.id === editingId ? updated : x)); });
      ok = await db(supabase.from('topics').update(topicRow(updated)).eq('id', editingId));
    } else {
      if (topics.length >= 150) { notify('Maximum of 150 topics.'); return; }
      const tab = { id: makeID(), name: 'Prompt 1', text: '', position: 0 };
      const t = { id: (prefs.practiceMode ? PRACTICE_PREFIX : '') + makeID(), name, icon, iconData, day, position: nextPosition(topics), tabs: [tab] };
      setTopics(ts => [...ts, t]); selectTopic(t.id);
      ok = await db(supabase.from('topics').insert(topicRow(t))) && await db(supabase.from('prompts').insert(promptRow(t.id, tab)));
    }
    updatePrefs({ collapsedDays: { ...prefs.collapsedDays, [day]: false } });
    clearTopicEdit(); if (ok) notify(editingId ? 'Topic saved.' : 'Topic added.');
  }
  async function deleteTopic(id) {
    const t = topics.find(x => x.id === id); if (!t || topics.length <= 1) return;
    if (!confirm('Delete "' + t.name + '" and all its prompt tabs?')) return;
    t.tabs.forEach(x => { clearTimeout(pendingText.current[x.id]?.timer); delete pendingText.current[x.id]; });
    setTopics(ts => ts.filter(x => x.id !== id));
    if (prefs.selectedTopic === id) { const first = visibleTopics.find(x => x.id !== id); if (first) updatePrefs({ selectedTopic: first.id, collapsedDays: { ...prefs.collapsedDays, [first.day]: false } }); }
    if (topicForm.editingId === id) clearTopicEdit();
    if (await db(supabase.from('topics').delete().eq('id', id))) notify('Topic deleted.');
  }

  // ---- Links: only validated HTTP(S) addresses.
  function editLink(id) { const item = links.find(x => x.id === id); if (!item) return; setLinkForm({ editingId: id, name: item.name, url: item.url }); linkNameRef.current?.focus(); }
  const clearLinkEdit = () => setLinkForm({ editingId: null, name: '', url: '' });
  async function submitLink(e) {
    e.preventDefault(); const name = linkForm.name.trim().slice(0, 65), url = checkedUrl(linkForm.url);
    if (!name || !url) { notify('Enter a valid http:// or https:// website URL.'); return; }
    let row;
    if (linkForm.editingId) { row = { ...links.find(x => x.id === linkForm.editingId), name, url }; setLinks(ls => ls.map(x => (x.id === row.id ? row : x))); }
    else { if (links.length >= 75) { notify('Maximum of 75 links.'); return; } row = { id: makeID(), name, url, position: nextPosition(links) }; setLinks(ls => [...ls, row]); }
    clearLinkEdit();
    if (await db(supabase.from('links').upsert(row))) notify('Website link saved.');
  }
  async function deleteLink(id) {
    const item = links.find(x => x.id === id); if (!item || !confirm('Delete the link "' + item.name + '"?')) return;
    setLinks(ls => ls.filter(x => x.id !== id)); if (linkForm.editingId === id) clearLinkEdit();
    if (await db(supabase.from('links').delete().eq('id', id))) notify('Link deleted.');
  }
  useEffect(() => {
    const close = e => { if (!linksHolderRef.current?.contains(e.target)) setLinksOpen(false); };
    document.addEventListener('pointerdown', close); return () => document.removeEventListener('pointerdown', close);
  }, []);

  // ---- Branding (per browser)
  const logoSrc = prefs.logoMode === 'uploaded' && prefs.logoData ? prefs.logoData : prefs.logoMode === 'site' ? WEBSITE_LOGO : INCLUDED_LOGO;
  const logoFallback = e => { if (e.target.getAttribute('src') !== INCLUDED_LOGO) e.target.src = INCLUDED_LOGO; };
  async function onLogoFile(e) {
    const file = e.target.files?.[0]; if (!file) return;
    try {
      if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) throw new Error('Choose an image below 5 MB.');
      const blobUrl = URL.createObjectURL(file); let image; try { image = new Image(); image.src = blobUrl; await image.decode(); } finally { URL.revokeObjectURL(blobUrl); }
      const scale = Math.min(1, 850 / image.width, 210 / image.height), canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale)); canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const result = canvas.toDataURL('image/png'); if (result.length > 650000) throw new Error('This logo is too large after resizing. Choose a smaller PNG or JPG.');
      updatePrefs({ logoData: result, logoMode: 'uploaded' }); notify('Logo uploaded and saved in this browser.');
    } catch (err) { notify(err.message || 'Could not load the logo.'); } finally { e.target.value = ''; }
  }

  // ---- Settings drawer, backup, fullscreen, keyboard
  function openSettings() { setLinksOpen(false); drawerPrevFocus.current = document.activeElement; setSettingsOpen(true); setTimeout(() => closeSettingsRef.current?.focus(), 100); }
  function closeSettings() { setSettingsOpen(false); drawerPrevFocus.current?.focus?.(); }
  function exportBackup() {
    flushAll();
    const data = { format: 'ambot365-workshop', version: 4, exportedAt: new Date().toISOString(), schemaVersion: 4, days, topics: topics.map(t => ({ ...t, activeTab: prefs.activeTabs[t.id] || t.tabs[0]?.id })), selectedTopic: current?.id, collapsedDays: prefs.collapsedDays, chime: prefs.chime, links, logoData: prefs.logoData, logoMode: prefs.logoMode };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'Ambot365_Prompt_Workshop_Backup.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    notify('Backup downloaded.');
  }
  async function onBackupFile(e) {
    const file = e.target.files?.[0]; if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw Error('File is too large.');
      const raw = JSON.parse(await file.text());
      // Older backups have no days list; keep the current days for those.
      const newDays = (daysTableReady && safeDays(raw?.days)) || days;
      const newTopics = safeTopics(raw?.topics, newDays.map(d => d.id)); if (!newTopics) throw Error('Invalid backup.');
      const newLinks = Array.isArray(raw.links) ? safeLinks(raw.links) : links;
      if (!confirm('Replace existing topics and prompts with this backup?')) return;
      Object.values(pendingText.current).forEach(j => clearTimeout(j.timer)); pendingText.current = {};
      // Write the new rows first, then remove the old ones, so a failure never leaves the DB empty.
      const ok = (!daysTableReady || await db(supabase.from('days').upsert(newDays)))
        && await db(supabase.from('topics').upsert(newTopics.map(topicRow)))
        && await db(supabase.from('prompts').upsert(newTopics.flatMap(t => t.tabs.map(p => promptRow(t.id, p)))))
        && await db(supabase.from('links').upsert(newLinks));
      if (!ok) { await loadAll(); return; }
      const keepTopics = new Set(newTopics.map(t => t.id)), keepPrompts = new Set(newTopics.flatMap(t => t.tabs.map(p => p.id))), keepLinks = new Set(newLinks.map(l => l.id));
      const oldPrompts = topics.flatMap(t => t.tabs.map(p => p.id)).filter(id => !keepPrompts.has(id));
      const oldTopics = topics.map(t => t.id).filter(id => !keepTopics.has(id)), oldLinks = links.map(l => l.id).filter(id => !keepLinks.has(id));
      if (oldPrompts.length) await db(supabase.from('prompts').delete().in('id', oldPrompts));
      if (oldTopics.length) await db(supabase.from('topics').delete().in('id', oldTopics));
      if (oldLinks.length) await db(supabase.from('links').delete().in('id', oldLinks));
      const keepDays = new Set(newDays.map(d => d.id)), oldDays = days.map(d => d.id).filter(id => !keepDays.has(id));
      if (daysTableReady && oldDays.length) await db(supabase.from('days').delete().in('id', oldDays));
      const activeTabs = Object.fromEntries(raw.topics.filter(t => t?.id && t.activeTab).map(t => [String(t.id), String(t.activeTab)]));
      updatePrefs({ selectedTopic: keepTopics.has(raw.selectedTopic) ? raw.selectedTopic : newTopics[0].id, activeTabs, chime: !!raw.chime });
      clearTopicEdit(); clearLinkEdit(); await loadAll(); notify('Backup restored.');
    } catch (err) { notify('Could not import: ' + err.message); } finally { e.target.value = ''; }
  }
  async function toggleFullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen(); else notify('Fullscreen is not supported here. Use F11 on your computer.'); }
    catch { notify('Browser blocked fullscreen. Try F11 instead.'); }
  }
  useEffect(() => { const f = () => setIsFullscreen(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const timeModalOpen = useRef(false), closeTimeModal = useRef(() => {});
  const topicEditorOpen = !!(topicForm.editingId || topicForm.adding);
  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape') return;
      if (linksOpen) setLinksOpen(false); else if (nameModal) setNameModal(null); else if (timeModalOpen.current) closeTimeModal.current(); else if (topicEditorOpen) clearTopicEdit(); else if (settingsOpen) closeSettings();
    };
    document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey);
  }, [linksOpen, nameModal, settingsOpen, topicEditorOpen]);

  const topicEditor = (
    <form className="topic-editor" onSubmit={submitTopic}>
      <label className="field-label" htmlFor="topicNameInput">{topicForm.editingId ? 'Topic name' : 'New topic name'}</label>
      <input ref={topicNameRef} autoFocus className="form-field" id="topicNameInput" type="text" maxLength={45} placeholder="e.g. Copilot Notebook" required value={topicForm.name} onChange={e => setTopicForm(f => ({ ...f, name: e.target.value }))} />
      <div className="field-pair">
        <div><label className="field-label" htmlFor="topicDaySelect">Title</label><select className="form-field" id="topicDaySelect" value={topicForm.day} onChange={e => setTopicForm(f => ({ ...f, day: e.target.value }))}>{days.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        <div><label className="field-label" htmlFor="topicIconSelect">Icon</label><IconSelect id="topicIconSelect" value={topicForm.icon} onChange={icon => setTopicForm(f => ({ ...f, icon }))} /></div>
      </div>
      <div className="topic-icon-tools">
        <div className="topic-icon-preview" aria-label="Icon preview">{showIcon(topicForm) && <AppIcon icon={topicForm.icon} iconData={topicForm.iconData} />}</div>
        <button className="btn small" type="button" onClick={() => iconFileRef.current.click()}>Upload own icon</button>
        {topicForm.iconData && <button className="btn small" type="button" onClick={() => { iconUploadVersion.current++; setTopicForm(f => ({ ...f, iconData: '' })); }}>Use built-in icon</button>}
      </div>
      <div className="form-row"><button className="btn" type="button" onClick={clearTopicEdit}>Cancel</button><button className="btn primary" type="submit">{topicForm.editingId ? 'Save topic' : 'Add topic'}</button></div>
    </form>
  );
  // Drag the prompt tab row sideways with the mouse; touch and trackpads scroll natively.
  const tabsDrag = useRef(null);
  function onTabsPointerDown(e) { tabsDrag.current = e.pointerType === 'mouse' && e.button === 0 ? { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false } : null; }
  function onTabsPointerMove(e) {
    const d = tabsDrag.current; if (!d) return;
    const dx = e.clientX - d.x;
    // Capture only once it is a real drag, so a plain click still reaches the tab.
    if (!d.moved && Math.abs(dx) > 5) { d.moved = true; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.classList.add('dragging'); }
    if (d.moved) e.currentTarget.scrollLeft = d.left - dx;
  }
  function onTabsPointerUp(e) { if (tabsDrag.current?.moved) { e.currentTarget.classList.remove('dragging'); tabsDrag.current = { justDragged: true }; } else tabsDrag.current = null; }
  function onTabsClickCapture(e) { if (tabsDrag.current?.justDragged) { e.stopPropagation(); e.preventDefault(); } tabsDrag.current = null; }
  const tabNameShown = currentTab?.name || '';
  const tabIndex = current && currentTab ? current.tabs.indexOf(currentTab) : -1;
  return (
    <>
      <header className="topbar">
        <div className="logo" aria-label="Ambot365"><img id="brandLogo" className="brand-logo-img" alt="Ambot365" src={logoSrc} onError={logoFallback} /></div>
        <div className="header-heading">{current ? <><span className="editor-module">{days.find(d => d.id === dayOf(current))?.name}</span><h1 className="topic-heading">{showIcon(current) && <AppIcon icon={current.icon} iconData={current.iconData} />}<span>{current.name}</span></h1></> : <h1>Microsoft 365 Copilot Prompt Workshop</h1>}</div>
        <div className="header-actions">
          <div className="links-holder" ref={linksHolderRef}>
            <button className="btn links-button" type="button" aria-haspopup="true" aria-expanded={linksOpen} aria-controls="linksMenu" onClick={() => setLinksOpen(o => !o)}>Links ▾</button>
            <div className="links-menu" id="linksMenu" role="menu" hidden={!linksOpen}>
              <div className="links-menu-heading">Open website</div>
              {!links.length && <div className="menu-empty">No links yet. Add one in Settings.</div>}
              {links.map(item => <a key={item.id} href={item.url} target="_blank" rel="noopener noreferrer" role="menuitem" onClick={() => setLinksOpen(false)}><span>{item.name}</span><span aria-hidden="true">↗</span></a>)}
            </div>
          </div>
          <Timer chime={prefs.chime} notify={notify} modalOpenRef={timeModalOpen} closeModalRef={closeTimeModal} />
          <span className="header-divider" aria-hidden="true" />
          <button className="btn icon-btn icon-only" type="button" title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleFullscreen}><svg className="svgicon" viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3M21 16v3a2 2 0 0 1-2 2h-3" /></svg><span>{isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span></button>
          <button className="btn icon-btn icon-only" type="button" title="Settings" aria-label="Open settings" onClick={openSettings}><svg className="svgicon" viewBox="0 0 24 24"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /><path d="M19.4 15.3c.1-.5.2-1 .2-1.5s-.1-1-.2-1.5l2-1.5-2-3.5-2.4.9a7.6 7.6 0 0 0-2.6-1.5L14 4h-4l-.4 2.7A7.6 7.6 0 0 0 7 8.2l-2.4-.9-2 3.5 2 1.5c-.1.5-.2 1-.2 1.5s.1 1 .2 1.5l-2 1.5 2 3.5 2.4-.9a7.6 7.6 0 0 0 2.6 1.5L10 22h4l.4-2.7a7.6 7.6 0 0 0 2.6-1.5l2.4.9 2-3.5-2-1.5Z" /></svg> Settings</button>
          <button className="btn icon-btn icon-only" type="button" title="Sign out" aria-label="Sign out" onClick={signOut}><svg className="svgicon" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg><span>Sign out</span></button>
        </div>
      </header>
      <main>
        <section className={'workspace' + (railMode ? ' has-rail' : '')} aria-label="Workshop exercises">
          <aside className={'sidebar' + (railMode ? ' is-rail' : '')} aria-label="Topics">
            <div className="side-top">
              {!railMode && (
                <div className="ds-segmented mode-switch" role="group" aria-label="Mode">
                  <button type="button" className={'ds-segment' + (!prefs.practiceMode ? ' active' : '')} aria-pressed={!prefs.practiceMode} onClick={() => updatePrefs({ practiceMode: false })}>{modeNames.workshop}</button>
                  <button type="button" className={'ds-segment' + (prefs.practiceMode ? ' active' : '')} aria-pressed={!!prefs.practiceMode} onClick={() => updatePrefs({ practiceMode: true })}>{modeNames.practice}</button>
                </div>
              )}
              <button type="button" className="side-toggle" onClick={() => updatePrefs({ sidebarCollapsed: !prefs.sidebarCollapsed })} aria-expanded={!railMode} aria-label={railMode ? 'Open topic list' : 'Close topic list'} title={railMode ? 'Open topic list' : 'Close topic list'}>{panelSVG}</button>
            </div>
            {railMode ? (
              <nav className="rail-topics" aria-label={(prefs.practiceMode ? modeNames.practice : modeNames.workshop) + ' topics'}>
                {days.map(day => {
                  const members = visibleTopics.filter(t => dayOf(t) === day.id);
                  if (!members.length) return null;
                  return (
                    <div key={day.id} className="rail-day" role="group" aria-label={day.name}>
                      {members.map(t => <button key={t.id} type="button" className={'rail-topic' + (t.id === current?.id ? ' active' : '')} aria-pressed={t.id === current?.id} title={day.name + ': ' + t.name} aria-label={t.name} onClick={() => selectTopic(t.id)}>{showIcon(t) ? <AppIcon icon={t.icon} iconData={t.iconData} /> : <span className="rail-letter" aria-hidden="true">{t.name.replace(/^practice\s+/i, '').charAt(0).toUpperCase()}</span>}</button>)}
                    </div>
                  );
                })}
              </nav>
            ) : (
              <>
              <div className="side-tools">
                <label className="side-search-wrap">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                  <input type="search" className="side-search" placeholder="Find a topic" aria-label="Find a topic" value={topicQuery} onChange={e => setTopicQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape' && topicQuery) { e.stopPropagation(); setTopicQuery(''); } }} />
                </label>
                {!searching && (
                  <button type="button" className="side-expand" title={allDaysOpen ? 'Collapse all titles' : 'Expand all titles'} aria-label={allDaysOpen ? 'Collapse all titles' : 'Expand all titles'} onClick={() => updatePrefs({ collapsedDays: Object.fromEntries(days.map(d => [d.id, allDaysOpen])) })}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={allDaysOpen ? 'm7 11 5-5 5 5M7 18l5-5 5 5' : 'm7 6 5 5 5-5M7 13l5 5 5-5'} /></svg>
                  </button>
                )}
              </div>
              <div className="topics" aria-label={(prefs.practiceMode ? modeNames.practice : modeNames.workshop) + ' topics by title'}>
                {days.map(day => {
                  const all = visibleTopics.filter(t => dayOf(t) === day.id);
                  const members = searching ? all.filter(t => t.name.toLowerCase().includes(query)) : all;
                  if (searching && !members.length) return null;
                  return (
                    // While searching every matching group is open; the saved open/closed state is left alone.
                    <details key={day.id} className="day-group" data-day={day.id} open={searching || !prefs.collapsedDays[day.id]} onToggle={e => { if (searching) return; const collapsed = !e.currentTarget.open; if (prefs.collapsedDays[day.id] !== collapsed) updatePrefs({ collapsedDays: { ...prefs.collapsedDays, [day.id]: collapsed } }); }}>
                      <summary title={day.name}><span className="day-chevron" aria-hidden="true" /><span className="day-name">{day.name}</span><span className="day-count" aria-label={all.length + ' topics'}>{all.length}</span></summary>
                      <div className="day-topics">
                        {members.map((t, index) => (
                          <span key={t.id} style={{ display: 'contents' }}>
                            <button type="button" className={'topic' + (t.id === current?.id ? ' active' : '')} aria-pressed={t.id === current?.id} onClick={() => selectTopic(t.id)}>{showIcon(t) && <AppIcon icon={t.icon} iconData={t.iconData} />}<span className="topic-name">{t.name}</span>{(n => <span className={'topic-prompts' + (n === t.tabs.length ? ' all-done' : '')} title={n + ' of ' + t.tabs.length + ' completed'} aria-label={n + ' of ' + t.tabs.length + ' prompts completed'}>{n === t.tabs.length ? '✓' : n ? n + '/' + t.tabs.length : t.tabs.length}</span>)(t.tabs.filter(x => doneTabs[x.id]).length)}</button>
                            {!searching && day.id === 'day1' && (t.id === 'excel' || normalizedName(t.name) === 'excel') && index < members.length - 1 && <hr className="topic-divider" />}
                          </span>
                        ))}
                        {!members.length && <div className="empty-day">{loading ? 'Loading…' : 'No topics yet'}</div>}
                      </div>
                    </details>
                  );
                })}
                {searching && !visibleTopics.some(t => t.name.toLowerCase().includes(query)) && <p className="side-empty">No topic matches “{topicQuery.trim()}”.</p>}
              </div>
              </>
            )}
            <button type="button" className="side-manage" onClick={() => { setSettingsTab('content'); openSettings(); }} title="Manage topics and titles" aria-label="Manage topics and titles">{gearSVG}{!railMode && <span>Manage topics</span>}</button>
          </aside>
          <article className="editor-card">
            {loadError ? (
              <div className="prompt-main"><h3 className="prompt-title">Could not load from Supabase</h3><p>{loadError}</p><p>Run <code>supabase/schema.sql</code> in the Supabase SQL Editor, then <code>npm run seed</code>.</p><button className="btn" type="button" onClick={loadAll}>Retry</button></div>
            ) : !current ? (
              <div className="prompt-main"><p>{loading ? 'Loading workshop…' : (prefs.practiceMode ? 'No ' + modeNames.practice + ' topics yet. Add one in Settings.' : 'No topics yet. Run npm run seed or add a topic in Settings.')}</p></div>
            ) : (
              <>
                <div className="editor-header">
                  <div className="tabs-shell" role="tablist" aria-label="Prompt tabs" onPointerDown={onTabsPointerDown} onPointerMove={onTabsPointerMove} onPointerUp={onTabsPointerUp} onPointerCancel={onTabsPointerUp} onClickCapture={onTabsClickCapture}>
                    {current.tabs.map(x => <button key={x.id} type="button" className={'prompt-tab' + (x.id === currentTab?.id ? ' active' : '') + (doneTabs[x.id] ? ' done' : '')} role="tab" aria-selected={x.id === currentTab?.id} title="Click to select; double-click to rename" onClick={() => selectTab(current.id, x.id)} onDoubleClick={() => openNameModal('rename')}>{doneTabs[x.id] && <span className="done-mark" aria-label="Completed">✓ </span>}{x.name}</button>)}
                    <button type="button" className="add-tab" aria-label="Add prompt" title="Add prompt" onClick={() => openNameModal('add')}>+</button>
                  </div>
                </div>
                <div className="prompt-main">
                                    <RichEditor key={currentTab?.id || 'none'} ref={editorRef} value={currentTab?.text || ''} onChange={onEditorChange} onBlur={() => currentTab && flushText(currentTab.id)} disabled={!currentTab} fontSize={prefs.editorSize || 18} onFontSize={size => updatePrefs({ editorSize: size })} actions={<div className="prompt-controls">
                    <button className="btn small tool-btn" type="button" title="Rename prompt" aria-label="Rename prompt" onClick={() => openNameModal('rename')} disabled={!currentTab}><svg className="svgicon" viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z" /><path d="m13 6 5 5" /></svg></button>
                    <button className="btn small tool-btn danger" type="button" title="Delete prompt" aria-label="Delete prompt" disabled={current.tabs.length <= 1} onClick={deleteTab}><svg className="svgicon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /></svg></button>
                    <button className="btn small tool-btn" type="button" title="Paste prompt" aria-label="Paste prompt" onClick={pastePrompt} disabled={!currentTab}><svg className="svgicon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H5v17h14V4h-4" /><rect x="9" y="2" width="6" height="4" rx="1" /><path d="M8 11h8M8 15h6" /></svg></button>
                    <button className={'btn small tool-btn done-btn' + (currentTab && doneTabs[currentTab.id] ? ' on' : '')} type="button" title={currentTab && doneTabs[currentTab.id] ? 'Completed — click to mark pending' : 'Mark as completed'} aria-label="Completed" aria-pressed={!!(currentTab && doneTabs[currentTab.id])} onClick={() => toggleDone(currentTab.id)} disabled={!currentTab}><svg className="svgicon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></svg></button>
                    <button className="btn primary copy-btn" type="button" onClick={copyPrompt} disabled={!currentTab}><svg className="svgicon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 8V3H3v13h5" /></svg>Copy prompt</button>
                  </div>} />
                  <div className="editor-foot">
                    <h3 className="prompt-title" title={tabNameShown}>{prefs.practiceMode ? modeNames.practice : modeNames.workshop} {tabIndex + 1} <span>of {current.tabs.length}</span></h3><span className="saved">Saved automatically</span><span className="word-count">{countWords(toPlainText(currentTab?.text || ''))} words</span>
                    <div className="step-nav">
                      <button className="btn small" type="button" disabled={tabIndex <= 0} onClick={() => selectTab(current.id, current.tabs[tabIndex - 1].id)}>‹ Previous</button>
                      <button className="btn small" type="button" disabled={tabIndex < 0 || tabIndex >= current.tabs.length - 1} onClick={() => selectTab(current.id, current.tabs[tabIndex + 1].id)}>Next prompt ›</button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </article>
        </section>
      </main>

      <div className={'backdrop' + (settingsOpen ? ' open' : '')} />
      <div className={'settings' + (settingsOpen ? ' open' : '')} aria-labelledby="settingsTitle" aria-modal="true" role="dialog" aria-hidden={!settingsOpen}>
        <header className="settings-head">
          <h2 id="settingsTitle">Settings</h2>
          <button ref={closeSettingsRef} className="icon-action close" type="button" aria-label="Close settings" title="Close (Esc)" onClick={closeSettings}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        </header>
        <div className="settings-main">
          <nav className="settings-nav" aria-label="Settings sections">
            {SETTINGS_TABS.map(([id, label, hint, icon]) => (
              <button key={id} type="button" aria-current={settingsTab === id ? 'page' : undefined} onClick={() => setSettingsTab(id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg><strong>{label}</strong><small>{hint}</small>
              </button>
            ))}
          </nav>

          <div className="settings-body">
            {settingsTab === 'content' && (
              <section aria-labelledby="setContentTitle">
                <header className="set-head">
                  <div><h3 id="setContentTitle">Course content</h3><p>Same order as the sidebar. Changes save right away.</p></div>
                  <div className="ds-segmented set-mode" role="group" aria-label="Edit topics for">
                    <button type="button" className={'ds-segment' + (!prefs.practiceMode ? ' active' : '')} aria-pressed={!prefs.practiceMode} onClick={() => { clearTopicEdit(); updatePrefs({ practiceMode: false }); }}>{modeNames.workshop}</button>
                    <button type="button" className={'ds-segment' + (prefs.practiceMode ? ' active' : '')} aria-pressed={!!prefs.practiceMode} onClick={() => { clearTopicEdit(); updatePrefs({ practiceMode: true }); }}>{modeNames.practice}</button>
                  </div>
                </header>
                {!daysTableReady && <p className="set-note">Run <code>supabase/schema.sql</code> in the Supabase SQL Editor to add, rename or reorder titles.</p>}
                <ol className="outline">
                  {days.map((day, di) => {
                    const members = visibleTopics.filter(t => dayOf(t) === day.id);
                    return (
                      <li key={day.id} className="outline-module">
                        {dayForm.editingId === day.id ? (
                          <form className="outline-module-head renaming" onSubmit={submitDay}>
                            <input className="form-field" autoFocus aria-label="Title name" type="text" maxLength={45} required value={dayForm.name} onChange={e => setDayForm(f => ({ ...f, name: e.target.value }))} />
                            <button className="btn primary small" type="submit">Save</button>
                            <button className="btn small" type="button" onClick={clearDayEdit}>Cancel</button>
                          </form>
                        ) : (
                          <div className="outline-module-head">
                            <span className="outline-module-name" title={day.name}>{day.name}</span>
                            <span className="outline-count">{members.length} {members.length === 1 ? 'topic' : 'topics'}</span>
                            <div className="row-actions">
                              <button type="button" className="icon-action" aria-label={'Move ' + day.name + ' up'} title="Move up" disabled={di === 0} onClick={() => moveDay(day.id, -1)}>{upSVG}</button>
                              <button type="button" className="icon-action" aria-label={'Move ' + day.name + ' down'} title="Move down" disabled={di === days.length - 1} onClick={() => moveDay(day.id, 1)}>{downSVG}</button>
                              <button type="button" className="icon-action" aria-label={'Rename ' + day.name} title="Rename" onClick={() => setDayForm({ editingId: day.id, name: day.name })}>{editSVG}</button>
                              <button type="button" className="icon-action danger" aria-label={'Delete ' + day.name} title="Delete" disabled={days.length <= 1} onClick={() => deleteDay(day.id)}>{trashSVG}</button>
                            </div>
                          </div>
                        )}
                        <ul className="outline-topics">
                          {members.map((t, index) => (
                            <li key={t.id} className={'outline-topic' + (topicForm.editingId === t.id ? ' editing' : '')}>
                              {showIcon(t) && <AppIcon icon={t.icon} iconData={t.iconData} />}<span className="outline-topic-name" title={t.name}>{t.name}</span>
                              <div className="row-actions">
                                <button type="button" className="icon-action" aria-label={'Move ' + t.name + ' up'} title="Move up" disabled={index === 0} onClick={() => moveTopic(t.id, -1)}>{upSVG}</button>
                                <button type="button" className="icon-action" aria-label={'Move ' + t.name + ' down'} title="Move down" disabled={index === members.length - 1} onClick={() => moveTopic(t.id, 1)}>{downSVG}</button>
                                <button type="button" className="icon-action" aria-label={'Edit ' + t.name} title="Edit name, title or icon" onClick={() => editTopic(t.id)}>{editSVG}</button>
                                <button type="button" className="icon-action danger" aria-label={'Delete ' + t.name} title="Delete" disabled={topics.length <= 1} onClick={() => deleteTopic(t.id)}>{trashSVG}</button>
                              </div>
                            </li>
                          ))}
                          <li><button type="button" className="outline-add" onClick={() => startAddTopic(day.id)}>+ Add topic</button></li>
                        </ul>
                      </li>
                    );
                  })}
                </ol>
                {!dayForm.editingId && (
                  <form className="outline-new" onSubmit={submitDay}>
                    <label className="field-label" htmlFor="dayNameInput">New title</label>
                    <div className="outline-new-row">
                      <input className="form-field" id="dayNameInput" type="text" maxLength={45} placeholder="e.g. 09 Copilot for Loop" required value={dayForm.name} onChange={e => setDayForm(f => ({ ...f, name: e.target.value }))} />
                      <button className="btn primary small" type="submit">Add title</button>
                    </div>
                  </form>
                )}
                <input ref={iconFileRef} className="hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={onTopicIconFile} />
              </section>
            )}

            {settingsTab === 'links' && (
              <section aria-labelledby="setLinksTitle">
                <header className="set-head"><div><h3 id="setLinksTitle">Quick links</h3><p>Websites listed under the Links button. They open in a new tab.</p></div></header>
                <ul className="set-list">
                  {!links.length && <li className="set-empty">No links yet. Add your first website below.</li>}
                  {links.map(item => (
                    <li key={item.id} className={'set-list-row' + (linkForm.editingId === item.id ? ' editing' : '')}>
                      <div className="set-list-text"><strong>{item.name}</strong><small>{item.url}</small></div>
                      <div className="row-actions">
                        <button type="button" className="icon-action" aria-label={'Edit ' + item.name} title="Edit" onClick={() => editLink(item.id)}>{editSVG}</button>
                        <button type="button" className="icon-action danger" aria-label={'Delete ' + item.name} title="Delete" onClick={() => deleteLink(item.id)}>{trashSVG}</button>
                      </div>
                    </li>
                  ))}
                </ul>
                <form className="set-card" onSubmit={submitLink}>
                  <h4>{linkForm.editingId ? 'Edit website' : 'Add a website'}</h4>
                  <div className="field-pair">
                    <div><label className="field-label" htmlFor="linkNameInput">Name</label><input ref={linkNameRef} className="form-field" id="linkNameInput" type="text" maxLength={65} placeholder="e.g. Microsoft Copilot" required value={linkForm.name} onChange={e => setLinkForm(f => ({ ...f, name: e.target.value }))} /></div>
                    <div><label className="field-label" htmlFor="linkUrlInput">Web address</label><input className="form-field" id="linkUrlInput" type="url" maxLength={1000} placeholder="https://example.com" required value={linkForm.url} onChange={e => setLinkForm(f => ({ ...f, url: e.target.value }))} /></div>
                  </div>
                  <div className="form-row"><button className="btn primary small" type="submit">{linkForm.editingId ? 'Save link' : 'Add link'}</button>{linkForm.editingId && <button className="btn small" type="button" onClick={clearLinkEdit}>Cancel</button>}</div>
                </form>
              </section>
            )}

            {settingsTab === 'appearance' && (
              <section aria-labelledby="setLookTitle">
                <header className="set-head"><div><h3 id="setLookTitle">Appearance</h3><p>Saved in this browser only.</p></div></header>
                <div className="set-card">
                  <h4>Logo</h4><p>Shown at the top left of the page. A PNG with a transparent background looks best.</p>
                  <div className="brand-preview"><img alt="Current workshop logo" src={logoSrc} onError={logoFallback} /></div>
                  <div className="form-row">
                    <button className="btn small" type="button" onClick={() => logoFileRef.current.click()}>Upload logo</button>
                    <button className="btn small" type="button" onClick={() => { updatePrefs({ logoMode: 'site' }); notify('Website logo selected. Internet may be required.'); }}>Use website logo</button>
                    <button className="btn small" type="button" onClick={() => { updatePrefs({ logoMode: 'included', logoData: '' }); notify('Original workshop logo restored.'); }}>Restore original</button>
                  </div>
                  <input ref={logoFileRef} className="hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={onLogoFile} />
                </div>
                <form className="set-card" onSubmit={submitModeNames}>
                  <h4>Mode names</h4><p>The two buttons at the top of the sidebar.</p>
                  <div className="field-pair">
                    <div><label className="field-label" htmlFor="modeWorkshopInput">First mode</label><input className="form-field" id="modeWorkshopInput" type="text" maxLength={30} required value={modeForm.workshop} onChange={e => setModeForm(f => ({ ...f, workshop: e.target.value }))} /></div>
                    <div><label className="field-label" htmlFor="modePracticeInput">Second mode</label><input className="form-field" id="modePracticeInput" type="text" maxLength={30} required value={modeForm.practice} onChange={e => setModeForm(f => ({ ...f, practice: e.target.value }))} /></div>
                  </div>
                  <div className="form-row"><button className="btn primary small" type="submit">Save names</button></div>
                </form>
              </section>
            )}

            {settingsTab === 'general' && (
              <section aria-labelledby="setGeneralTitle">
                <header className="set-head"><div><h3 id="setGeneralTitle">Timer &amp; backup</h3><p>Session sound and a copy of all your content.</p></div></header>
                <div className="set-card">
                  <h4>Timer</h4>
                  <label className="tick-row"><input type="checkbox" checked={!!prefs.chime} onChange={e => updatePrefs({ chime: e.target.checked })} /> Play a short chime when time ends</label>
                </div>
                <div className="set-card">
                  <h4>Backup</h4><p>Download every title, topic, prompt and link as one file, or restore from a file. Restoring replaces what is here now.</p>
                  <div className="form-row"><button className="btn small" type="button" onClick={exportBackup}>Download backup</button><button className="btn small" type="button" onClick={() => backupFileRef.current.click()}>Restore from file</button><input ref={backupFileRef} className="hidden" type="file" accept="application/json,.json" onChange={onBackupFile} /></div>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>

      <div className={'modal-backdrop' + (topicEditorOpen ? ' open' : '')} role="presentation">
        {topicEditorOpen && (
          <div className="modal-box topic-modal" role="dialog" aria-modal="true" aria-labelledby="topicModalTitle">
            <h2 id="topicModalTitle">{topicForm.editingId ? 'Edit topic' : 'Add a topic'}</h2>
            <p>{topicForm.editingId ? 'Change the name, title or icon. Prompts stay as they are.' : 'Adds the topic to ' + (prefs.practiceMode ? modeNames.practice : modeNames.workshop) + '.'}</p>
            {topicEditor}
          </div>
        )}
      </div>
      <div className={'modal-backdrop' + (nameModal ? ' open' : '')} role="presentation">
        <form className="modal-box" role="dialog" aria-modal="true" aria-labelledby="nameModalTitle" onSubmit={submitNameModal}>
          <h2 id="nameModalTitle">{nameModal === 'rename' ? 'Rename prompt tab' : 'Add prompt tab'}</h2>
          <p>{nameModal === 'rename' ? 'Update the tab name. Your prompt text will stay saved.' : 'Create another prompt under ' + (current?.name || '') + '.'}</p>
          <input ref={nameInputRef} type="text" className="form-field" maxLength={65} required value={nameInput} onChange={e => setNameInput(e.target.value)} />
          <div className="modal-actions"><button className="btn" type="button" onClick={() => setNameModal(null)}>Cancel</button><button className="btn primary" type="submit">Save</button></div>
        </form>
      </div>
      <div className={'toast' + (toast.show ? ' show' : '')} role="status" aria-live="polite">{toast.msg}</div>
    </>
  );
}
