// options.js - persistent recorder page logic
let mediaRecorder = null;
let chunks = [];

const port = chrome.runtime.connect({ name: "recorder" });
console.log("[options] connected to background as recorder");

port.onMessage.addListener(async (msg) => {
  try {
    if (msg && msg.action === "START") {
      console.log("[options] START requested");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream);
      chunks = [];
      mediaRecorder.ondataavailable = (e) => chunks.push(e.data);
      mediaRecorder.onstop = async () => {
        const blob = new Blob(chunks, { type: "audio/webm" });
        const arrayBuffer = await blob.arrayBuffer();
        port.postMessage({ audio: arrayBuffer });
        stream.getTracks().forEach(t => t.stop());
      };
      mediaRecorder.start();
    }

    if (msg && msg.action === "STOP") {
      console.log("[options] STOP requested");
      if (mediaRecorder && mediaRecorder.state === "recording") mediaRecorder.stop();
    }
  } catch (err) {
    console.error("[options] recorder error", err);
    port.postMessage({ error: String(err) });
  }
});
