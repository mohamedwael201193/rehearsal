// No build step, so this calls the bridge object that @forge/bridge wraps.
const out = document.getElementById('out');

async function invoke(functionKey, payload) {
  out.textContent = 'Working...';
  try {
    const result = await window.__bridge.callBridge('invoke', { functionKey, payload });
    out.textContent = JSON.stringify(result, null, 2);
  } catch (err) {
    out.textContent = `Call failed: ${err && err.message ? err.message : err}`;
  }
}

document.getElementById('context').addEventListener('click', () => invoke('getWorkspaceContext', {}));
document.getElementById('run').addEventListener('click', () => invoke('runRehearsal', {
  text: document.getElementById('policy').value,
  mode: document.getElementById('mode').value
}));
