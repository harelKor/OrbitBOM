// Calls OrbitParts for ui.js: a page script may not, and a key kept here is out of Onshape's reach.
const SITE = "https://orbitparts.duckdns.org";
chrome.runtime.onMessage.addListener((message, sender, answer) => {
  if (sender.id !== chrome.runtime.id || message?.type !== "ready") return;
  fetch(`${SITE}/api/ready`).then((r) => answer({ status: r.status }), (e) => answer({ error: String(e) }));
  return true;
});
