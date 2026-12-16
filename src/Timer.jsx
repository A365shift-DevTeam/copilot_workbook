import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const fmt = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const PRESETS = [1, 3, 5, 10, 15];
const WARN_MS = 30000;

function playChime() {
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const ctx = new C(); ctx.resume();
    [660, 880].forEach((freq, i) => { const o = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + i * 0.22; o.type = 'sine'; o.frequency.value = freq; gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(0.13, t + 0.025); gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18); o.connect(gain).connect(ctx.destination); o.start(t); o.stop(t + 0.2); });
    setTimeout(() => ctx.close().catch(() => {}), 1300);
  } catch { /* audio unavailable */ }
}

const clockSVG = <svg className="svgicon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5" /><path d="M12 9.5v4l2.5 2M9.5 2.5h5M12 2.5V6M18.5 6.5l1.5-1.5" /></svg>;

// Header button → set-time dialog → full-screen countdown. Timing uses wall-clock time, not tick counts.
export default function Timer({ chime, notify, modalOpenRef, closeModalRef }) {
  const [durationSec, setDurationSec] = useState(180);
  const [remainingMs, setRemainingMs] = useState(180000);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [stageOpen, setStageOpen] = useState(false);
  const [mins, setMins] = useState('3');
  const [secs, setSecs] = useState('0');
  const endTime = useRef(0), minsRef = useRef(), stageRef = useRef(), weEnteredFullscreen = useRef(false);
  const chimeRef = useRef(chime), notifyRef = useRef(notify);
  chimeRef.current = chime; notifyRef.current = notify;
  modalOpenRef.current = dialogOpen || stageOpen;
  closeModalRef.current = () => { if (dialogOpen) setDialogOpen(false); else minimize(); };

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const left = Math.max(0, endTime.current - Date.now()); setRemainingMs(left);
      if (left === 0) { setRunning(false); setFinished(true); if (chimeRef.current) playChime(); notifyRef.current("Time's up! Move to the next exercise."); }
    };
    const id = setInterval(tick, 100);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [running]);

  useEffect(() => { if (stageOpen) stageRef.current?.focus(); }, [stageOpen]);

  const active = running || finished || remainingMs < durationSec * 1000;
  function openFromHeader() { if (active) { setStageOpen(true); return; } setMins(String(Math.floor(durationSec / 60))); setSecs(String(durationSec % 60)); setDialogOpen(true); setTimeout(() => minsRef.current?.select(), 30); }

  async function enterFullscreen() {
    if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    try { await document.documentElement.requestFullscreen(); weEnteredFullscreen.current = true; } catch { /* browser refused: the overlay still fills the window */ }
  }
  function leaveFullscreen() { if (weEnteredFullscreen.current && document.fullscreenElement) document.exitFullscreen().catch(() => {}); weEnteredFullscreen.current = false; }

  function start(sec) {
    setDurationSec(sec); setRemainingMs(sec * 1000); setFinished(false);
    endTime.current = Date.now() + sec * 1000; setRunning(true);
    setDialogOpen(false); setStageOpen(true); enterFullscreen();
  }
  function submitCustom(e) {
    e.preventDefault(); const m = Number(mins || 0), s = Number(secs || 0);
    if (!Number.isInteger(m) || !Number.isInteger(s) || m < 0 || m > 180 || s < 0 || s > 59 || (m === 0 && s === 0)) { notify('Enter a time between 1 second and 180 minutes.'); return; }
    start(m * 60 + s);
  }
  function pauseResume() {
    if (running) { setRemainingMs(Math.max(0, endTime.current - Date.now())); setRunning(false); return; }
    if (finished) { start(durationSec); return; }
    endTime.current = Date.now() + remainingMs; setRunning(true);
  }
  function addMinute() {
    setFinished(false); setDurationSec(d => d + 60);
    if (running) { endTime.current += 60000; setRemainingMs(endTime.current - Date.now()); }
    else { const next = (finished ? 0 : remainingMs) + 60000; setRemainingMs(next); endTime.current = Date.now() + next; setRunning(true); }
  }
  function minimize() { setStageOpen(false); leaveFullscreen(); }
  function stop() { setRunning(false); setFinished(false); setRemainingMs(durationSec * 1000); minimize(); }

  const warn = running && remainingMs <= WARN_MS;
  const stageState = finished ? 'ended' : warn ? 'warn' : running ? 'running' : 'paused';
  const share = Math.max(0, Math.min(1, remainingMs / (durationSec * 1000)));
  const label = finished ? "Time's up" : running ? '' : 'Paused';

  return (
    <>
      <button className={'btn icon-btn timer-trigger' + (active ? ' live ' + stageState : '')} type="button" onClick={openFromHeader} title={active ? 'Show the timer full screen' : 'Set a timer'} aria-label={active ? 'Timer ' + fmt(remainingMs) + ', show full screen' : 'Set a timer'}>
        {clockSVG}<span className="timer-trigger-text">{active ? fmt(remainingMs) : 'Timer'}</span>
      </button>

      {/* Portaled: the header's backdrop-filter would otherwise trap position:fixed overlays inside it. */}
      {createPortal(<>
      <div className={'modal-backdrop' + (dialogOpen ? ' open' : '')} role="presentation" onClick={e => { if (e.target === e.currentTarget) setDialogOpen(false); }}>
        <form className="modal-box timer-dialog" role="dialog" aria-modal="true" aria-labelledby="timeModalTitle" onSubmit={submitCustom}>
          <h2 id="timeModalTitle">Set a timer</h2>
          <p>The countdown opens full screen so everyone can see it.</p>
          <div className="timer-quick" role="group" aria-label="Quick picks">
            {PRESETS.map(m => <button key={m} type="button" className="timer-chip" onClick={() => start(m * 60)}><span className="timer-chip-num">{m}</span> min</button>)}
          </div>
          <div className="timer-custom">
            <div><label className="field-label" htmlFor="timeMinutes">Minutes</label><input ref={minsRef} className="form-field" id="timeMinutes" type="number" inputMode="numeric" min="0" max="180" value={mins} onChange={e => setMins(e.target.value)} /></div>
            <span className="timer-colon" aria-hidden="true">:</span>
            <div><label className="field-label" htmlFor="timeSeconds">Seconds</label><input className="form-field" id="timeSeconds" type="number" inputMode="numeric" min="0" max="59" value={secs} onChange={e => setSecs(e.target.value)} /></div>
          </div>
          <div className="modal-actions"><button className="btn" type="button" onClick={() => setDialogOpen(false)}>Cancel</button><button className="btn primary" type="submit">Start timer</button></div>
        </form>
      </div>

      {stageOpen && (
        <div ref={stageRef} tabIndex={-1} className={'timer-stage ' + stageState} role="dialog" aria-modal="true" aria-label="Countdown timer">
          <div className="timer-stage-label" aria-live="polite">{label || ' '}</div>
          <div className="timer-stage-digits" aria-hidden={running}>{fmt(remainingMs)}</div>
          <div className="timer-stage-controls">
            <button className="btn primary" type="button" onClick={pauseResume}>{running ? 'Pause' : finished ? 'Restart' : 'Resume'}</button>
            <button className="btn" type="button" onClick={addMinute}>+1 min</button>
            <button className="btn" type="button" onClick={stop}>Stop</button>
            <button className="btn" type="button" onClick={minimize} title="Back to the workshop; the timer keeps running">Minimize</button>
          </div>
          <div className="timer-stage-track" aria-hidden="true"><div className="timer-stage-bar" style={{ transform: `scaleX(${share})` }} /></div>
        </div>
      )}
      </>, document.body)}
    </>
  );
}
