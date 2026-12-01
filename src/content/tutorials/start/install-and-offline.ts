import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/shell/InstallApp.tsx (Install app button, its ×, the Install OrbitParts
// window's iPhone / Android / PC steps), OfflineSupport.tsx (the bottom bar, "You're offline: that
// wasn't saved."), public/sw.js (saved pages, 8 s, offline page, /login clears saved pages).
export default tutorial({
  slug: "install-and-offline",
  category: "start",
  title: "Install the app on your phone, and use it offline",
  summary:
    "Put OrbitParts on your phone's home screen (or in its own window on a PC) so it opens like an app, and know what still works when the shop's Wi-Fi drops.",
  who: ["everyone"],
  minutes: 2,
  keywords: [
    "install",
    "install app",
    "home screen",
    "add to home screen",
    "iphone",
    "android",
    "phone app",
    "app icon",
    "pwa",
    "shortcut",
    "offline",
    "no internet",
    "no wifi",
    "wifi",
    "no connection",
    "saved copy",
    "slow",
    "not saved",
  ],
  steps: [
    {
      title: "Press Install app",
      body: `Open the left panel (☰). Above **Tutorials** there's a blue **Install app** button.

- **Android phones, PCs with Chrome or Edge**: the browser asks *Install OrbitParts?*. Press **Install**.
- **iPhone**: a window shows the steps instead (the next step here).

Not wanted? The **×** on the button hides it on this device.`,
      video: "install-and-offline/1",
      shot: "Phone (Android Chrome). Open ☰, tap Install app; Chrome's install prompt shows; tap Install; the OrbitParts icon appears on the home screen.",
      phone: true,
    },
    {
      title: "On an iPhone",
      body: `1. Open the site in **Safari** (or Chrome).
2. Tap **Share** (the box with an arrow up) at the bottom of the screen; in Chrome it's at the top.
3. Scroll down, tap **Add to Home Screen**, then **Add**.

The first time you open it from the icon, sign in once more: the home screen app keeps its own sign-in.`,
      video: "install-and-offline/2",
      shot: "Phone (iPhone size). Open ☰, tap Install app; the Install OrbitParts window shows the three iPhone steps; tap Got it.",
      phone: true,
    },
    {
      title: "Open it from its icon",
      body: `OrbitParts now opens full screen from its own icon (on a PC, in its own window), and the Install app button disappears. It's the same site: same account, same data, always up to date.`,
      video: "install-and-offline/3",
      shot: "Phone. From the home screen, tap the OrbitParts icon; the app opens full screen on Home with no browser bar.",
      phone: true,
    },
    {
      title: "When the Wi-Fi drops",
      body: `Every page you've opened on this device is kept. If the connection is gone (or the server takes longer than 8 seconds), you see the kept copy, and an orange bar at the bottom says **Offline · showing this page as it was at** a time.

You can read parts, places and tutorials you've opened before. A page you've never opened on this device shows *You're offline* instead.`,
      video: "install-and-offline/4",
      shot: "Phone (production build). Open Inventory, turn on airplane mode, reload; the orange bar shows “Offline · showing this page as it was at …”. Open a never-visited page; the You're offline page shows.",
      phone: true,
    },
    {
      title: "Changes need a connection",
      body: `Nothing saves while you're offline: a change shows **You're offline: that wasn't saved.** Wait until the orange bar goes away, or says **Back online** with a **Reload** button (press it), then make the change again.`,
      video: "install-and-offline/5",
      shot: "Phone (production build). Offline on a system page: tap + on a card; the toast “You're offline: that wasn't saved.” shows. Turn airplane mode off; the orange bar goes away; tap + again and it saves.",
      phone: true,
    },
  ],
  tips: [
    "Signing out clears the pages kept on the device, so a shared phone doesn't keep showing your team's data.",
    "On a PC the installed app opens in its own window, handy to keep Shop Fab or the Order List next to Onshape.",
  ],
  troubleshoot: [
    {
      problem: "There's no Install app button",
      fix: "It's hidden once the app is installed, or after someone pressed its ×. You can still install from the browser's menu: **⋮** → **Install app** or **Add to Home screen** (Chrome), **Share → Add to Home Screen** (iPhone).",
    },
    {
      problem: "The page looks old",
      fix: "If the orange bar shows a time, you're looking at a kept copy. Get back on the Wi-Fi and press **Reload**.",
    },
    {
      problem: "The iPhone app asks me to sign in again",
      fix: "That's normal the first time: the home screen app keeps its own sign-in, apart from Safari's.",
    },
  ],
  related: ["app-tour", "get-help"],
});
