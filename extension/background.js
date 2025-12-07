// background.js - ensures options recorder connected, forwards START/STOP and audio

let recorderPort = null;
const RECORDER_PORT_NAME = "recorder";
const WAIT_MS = 7000;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === RECORDER_PORT_NAME) {
    console.log("[background] recorder connected");
    recorderPort = port;

    port.onDisconnect.addListener(() => { console.log("[background] recorder disconnected"); recorderPort = null; });

    port.onMessage.addListener((msg) => {
      if (msg && msg.audio) {
        console.log("[background] forwarding audio to UI");
        chrome.runtime.sendMessage({ audio: msg.audio });
      } else if (msg && msg.error) {
        chrome.runtime.sendMessage({ recorderError: msg.error });
      }
    });
  }
});

async function ensureRecorderConnected(openIfMissing = true) {
  if (recorderPort) return true;
  if (!openIfMissing) return false;
  chrome.runtime.openOptionsPage();
  const start = Date.now();
  while (!recorderPort && (Date.now()-start) < WAIT_MS) {
    await new Promise(r => setTimeout(r, 250));
  }
  return !!recorderPort;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!msg || !msg.action) { sendResponse({ ok:false, reason:"no-action" }); return; }

    if (msg.action === "START_RECORDING") {
      const ok = await ensureRecorderConnected(true);
      if (!ok) { sendResponse({ ok:false, reason:"recorder-not-available" }); return; }
      try { recorderPort.postMessage({ action: "START" }); sendResponse({ ok:true }); } catch(e){ sendResponse({ ok:false, reason:String(e) }); }
      return;
    }

    if (msg.action === "STOP_RECORDING") {
      if (!recorderPort) { sendResponse({ ok:false, reason:"recorder-not-available" }); return; }
      try { recorderPort.postMessage({ action: "STOP" }); sendResponse({ ok:true }); } catch(e){ sendResponse({ ok:false, reason:String(e) }); }
      return;
    }

    sendResponse({ ok:false, reason:"unknown-action" });
  })();
  return true;
});
