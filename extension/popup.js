// popup.js - UI + start/stop via background messages + receive audio
const IMG_IDLE = chrome.runtime.getURL("assets/WiseShrekBase.png");
const IMG_LISTEN = chrome.runtime.getURL("assets/wiseShrekInput.png");
const IMG_THINK = chrome.runtime.getURL("assets/WiseShrekThink.png");
const IMG_OUTPUT = chrome.runtime.getURL("assets/WiseShrekOutput.png");

const characterImage = document.getElementById("characterImage");
const stateText = document.getElementById("stateText");
const uiArea = document.getElementById("uiArea");
const settingsBtn = document.getElementById("settingsBtn");

let currentState = "loading";

/* ---------- init ---------- */
document.addEventListener("DOMContentLoaded", () => {
  chrome.storage.local.get(["llmKey"], ({ llmKey }) => {
    if (llmKey) setState("idle"); 
    else setState("onboarding");
  });

  settingsBtn.addEventListener("click", toggleSettingsMenu);
});

/* ---------- state manager ---------- */
function setState(state, data = null) {
  currentState = state;
  uiArea.innerHTML = "";

  switch (state) {
    case "onboarding":
      characterImage.src = IMG_OUTPUT;
      stateText.innerText = "I need your LLM key to work my magic.";
      uiArea.innerHTML = `
        <textarea id="llmKey" class="textbox" placeholder="LLM API Key (Groq/OpenAI)…"></textarea>
        <button id="saveKeysBtn" class="btn">Save Key</button>
      `;
      document.getElementById("saveKeysBtn").onclick = saveKey;
      break;

    case "idle":
      characterImage.src = IMG_IDLE;
      stateText.innerText = "I await your command…";
      uiArea.innerHTML = `<button id="startBtn" class="btn">Start Recording</button>`;
      document.getElementById("startBtn").onclick = startRecording;
      break;

    case "listening":
      characterImage.src = IMG_LISTEN;
      stateText.innerText = "Listening closely…";
      uiArea.innerHTML = `<button id="stopBtn" class="btn">Stop</button>`;
      document.getElementById("stopBtn").onclick = stopRecording;
      break;

    case "processing":
      characterImage.src = IMG_THINK;
      stateText.innerText = "Thinking deeply…";
      uiArea.innerHTML = `<p style="color:white">Processing your request…</p>`;
      break;

    case "output":
  characterImage.src = IMG_OUTPUT;
  stateText.innerText = "Here is your prompt:";

  // If `data` is empty or null, don't render an empty textarea.
  if (data && data.trim().length > 0) {
    uiArea.innerHTML = `
      <textarea id="outBox" class="textbox" readonly>${data}</textarea>
      <div style="display:flex;gap:8px;margin-top:8px;">
        <button id="copyBtn" class="btn">Copy</button>
        <button id="againBtn" class="btn">Record Again</button>
      </div>
    `;
    document.getElementById("copyBtn").onclick = () => {
      navigator.clipboard.writeText(document.getElementById("outBox").value);
      showToast("Copied ✓");
    };
    document.getElementById("againBtn").onclick = () => setState("idle");
  } else {
    // Fallback — show a small message and a button to retry
    uiArea.innerHTML = `
      <div style="color:#ddd; text-align:center; padding:6px;">
        No prompt to display.
      </div>
      <div style="display:flex;gap:8px;margin-top:8px;justify-content:center;">
        <button id="againBtn" class="btn">Record Again</button>
      </div>
    `;
    document.getElementById("againBtn").onclick = () => setState("idle");
  }
  break;


    default:
      characterImage.src = IMG_IDLE;
      stateText.innerText = "Loading…";
      uiArea.innerHTML = "";
      break;
  }
}

/* ---------- settings menu ---------- */
function toggleSettingsMenu() {
  const existing = document.querySelector(".settings-menu");
  if (existing) { existing.remove(); return; }

  const menu = document.createElement("div");
  menu.className = "settings-menu";
  menu.innerHTML = `
    <button id="changeKeyBtn" class="menu-btn">Change Key</button>
    <button id="clearKeyBtn" class="menu-btn">Clear Key</button>
  `;
  document.getElementById("overlayUI").appendChild(menu);

  document.getElementById("changeKeyBtn").onclick = async () => {
    const { llmKey } = await chrome.storage.local.get(["llmKey"], ()=>{});
    const newKey = await showPrompt("Enter new LLM API key:", llmKey || "");
    if (!newKey) { menu.remove(); return; }
    chrome.storage.local.set({ llmKey: newKey }, ()=> showAlert("Key updated"));
    menu.remove();
  };

  document.getElementById("clearKeyBtn").onclick = async () => {
    const yes = await showConfirm("Remove stored key?");
    if (yes) {
      chrome.storage.local.remove(["llmKey"], ()=>{
        showToast("Key removed");
        setState("onboarding");
      });
    }
    menu.remove();
  };
}

/* ---------- save key ---------- */
function saveKey(){
  const llmKey = document.getElementById("llmKey").value.trim();
  if (!llmKey) return showAlert("Please enter your LLM API key.");
  chrome.storage.local.set({ llmKey }, ()=> {
    showToast("Key saved");
    setState("idle");
  });
}

/* ---------- start / stop ---------- */
function startRecording(){
  setState("listening");
  chrome.runtime.sendMessage({ action:"START_RECORDING" }, (resp)=>{
    if (chrome.runtime.lastError){ 
      showAlert("Start failed: " + chrome.runtime.lastError.message);
      setState("idle");
      return;
    }
    if (!resp?.ok){
      showAlert("Recorder unavailable. Open Options and allow microphone.");
      setState("idle");
    }
  });
}

function stopRecording(){
  chrome.runtime.sendMessage({ action:"STOP_RECORDING" }, (resp)=>{
    if (chrome.runtime.lastError){
      showAlert("Stop failed: " + chrome.runtime.lastError.message);
      return;
    }
    if (!resp?.ok) showAlert("Stop failed: " + (resp?.reason || "unknown"));
  });
}

/* ---------- receive audio from background ---------- */

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.audio) {
    // Enter processing (thinking) state and keep it until upload completes
    setState("processing");

    const blob = new Blob([msg.audio], { type: "audio/webm" });

    // Keep the thinking UI visible until the upload finishes.
    // We await uploadAudioBlob and then decide the next state.
    uploadAudioBlob(blob)
      .then(text => {
        // If the backend returned non-empty text, show it.
        if (text && text.trim().length > 0) {
          setState("output", text.trim());
        } else {
          // No prompt generated — show a brief friendly message then return to idle
          // We display a short message inside the dialogue box (not the textarea)
          stateText.innerText = "I couldn't generate a prompt from that audio.";
          // Keep that message visible for 1.6s then go to idle
          setTimeout(() => setState("idle"), 1600);
        }
      })
      .catch(err => {
        console.error("Upload / processing error:", err);
        showAlert("Error processing audio. Try again.");
        setState("idle");
      });
  }
});


/* ---------- CLEAN upload function  ---------- */
async function uploadAudioBlob(blob) {
  // DEV helper: simulate network + processing latency (remove or shorten in production)
  await new Promise(r => setTimeout(r, 700)); // 700ms delay so "thinking" is visible

  // TODO: implement real backend call. For now return empty string (no placeholder)
  return "";
}


/* ---------- modal utilities ---------- */
function showAlert(message){ return new Promise(resolve=>{
  const overlay=document.getElementById("modalOverlay");
  const msg=document.getElementById("modalMessage");
  const input=document.getElementById("modalInput");
  const buttons=document.getElementById("modalButtons");

  msg.innerText=message;
  input.style.display="none";
  buttons.innerHTML=`<button class="modal-btn">OK</button>`;
  overlay.style.display="flex";

  buttons.querySelector("button").onclick=()=>{ overlay.style.display="none"; resolve(true); };
});}

function showConfirm(message){ return new Promise(resolve=>{
  const overlay=document.getElementById("modalOverlay");
  const msg=document.getElementById("modalMessage");
  const input=document.getElementById("modalInput");
  const buttons=document.getElementById("modalButtons");

  msg.innerText=message;
  input.style.display="none";
  buttons.innerHTML=`
    <button class="modal-btn cancel-btn">Cancel</button>
    <button class="modal-btn">Confirm</button>
  `;
  overlay.style.display="flex";

  const [c,y]=buttons.querySelectorAll("button");
  c.onclick=()=>{ overlay.style.display="none"; resolve(false); };
  y.onclick=()=>{ overlay.style.display="none"; resolve(true); };
});}

function showPrompt(message, defaultVal=""){ return new Promise(resolve=>{
  const overlay=document.getElementById("modalOverlay");
  const msg=document.getElementById("modalMessage");
  const input=document.getElementById("modalInput");
  const buttons=document.getElementById("modalButtons");

  msg.innerText=message;
  input.style.display="block";
  input.value=defaultVal;

  buttons.innerHTML=`
    <button class="modal-btn cancel-btn">Cancel</button>
    <button class="modal-btn">Save</button>
  `;
  overlay.style.display="flex";

  const [c,s]=buttons.querySelectorAll("button");
  c.onclick=()=>{ overlay.style.display="none"; resolve(null); };
  s.onclick=()=>{ overlay.style.display="none"; resolve(input.value.trim()); };
});}

/* ---------- toast ---------- */
function showToast(message, ms=1600){
  let toast=document.getElementById("toast_box");
  if(!toast){
    toast=document.createElement("div");
    toast.id="toast_box";
    document.body.appendChild(toast);
  }
  toast.innerText=message;
  toast.style.display="block";
  setTimeout(()=> toast.style.display="none", ms);
}
