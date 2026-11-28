# 05 · Serving it to a phone and the first test

## Why HTTPS matters

`getUserMedia` (camera) only works in a **secure context**: `https://…` or `http://localhost`.
A phone opening `http://192.168.1.20:5173` gets no camera. So every phone test needs HTTPS.

## Three ways to get it on a phone

### Option A · Tunnel from the dev machine (best for live iteration)

```bash
npm run dev                                   # vite on :5173
npx cloudflared tunnel --url http://localhost:5173   # prints https://<random>.trycloudflare.com
```
- Real trusted certificate, works on any phone on any network, hot reload keeps working.
- Add the tunnel host to Vite: `server: { allowedHosts: [".trycloudflare.com"] }`.
- Alternatives: `ngrok http 5173`, VS Code port forwarding (set to public), Tailscale Funnel.
- Downside: URL changes each run (fine for testing).

### Option B · Local HTTPS on the LAN (no internet needed)

```ts
// vite.config.ts
import basicSsl from "@vitejs/plugin-basic-ssl";
export default { plugins: [basicSsl()], server: { host: true } };
```
- Open `https://<laptop-LAN-IP>:5173` on the phone, same Wi-Fi.
- The certificate is self-signed: accept the warning (iOS: "Show Details → visit this website";
  Android Chrome: "Advanced → Proceed"). If iOS refuses the camera anyway, use `mkcert` and
  install its root CA on the phone (Settings → General → About → Certificate Trust Settings).
- Firewall on the laptop may need to allow port 5173.

### Option C · Deploy the static build (best for repeat tests and sharing)

```bash
npm run build      # → dist/
```
Push `dist/` to any static host with HTTPS: Netlify, Vercel, Cloudflare Pages or GitHub Pages.
With a GitHub repo, a Pages/Netlify/Vercel integration gives a fresh HTTPS URL per branch or
PR, which is ideal: Channing opens the link on the phone, no laptop needed.
- Set Vite `base` correctly for GitHub Pages sub-paths (`base: "/street-runner/"`).
- Serve `.task` and `.wasm` files with correct MIME types (`application/wasm`); all the hosts
  above do this by default.

**Recommendation:** C for the first test (a stable link we can both use), A while tuning
thresholds live.

## Remote debugging

- **iPhone/iPad**: Settings → Apps → Safari → Advanced → Web Inspector ON, connect by cable
  to a Mac, Safari → Develop → [device]. Only option for iOS console logs.
- **Android**: enable USB debugging, then `chrome://inspect` on a desktop Chrome.
- **No cable**: the in-app debug overlay (`?debug`) shows FPS, inference ms, delegate,
  detector values and errors. Optionally load Eruda (on-page console) when `?eruda` is set.

## Phone-browser gotchas checklist

- [ ] `<video playsinline muted autoplay>`; camera started from a tap.
- [ ] iOS Safari asks for camera permission each session unless the site is added to the home
      screen; this is expected for v1.
- [ ] Landscape lock: browsers cannot force it outside fullscreen → show a "rotate" screen.
- [ ] Fullscreen API: not available for iPhone Safari on non-video elements; fine on iPad and
      Android. Treat as optional.
- [ ] Screen wake lock during play (Safari 16.4+, Chrome 84+); ignore failure.
- [ ] `visibilitychange` → pause and stop the camera.
- [ ] Prevent pull-to-refresh / zoom: `touch-action: none`, `overscroll-behavior: none`,
      viewport `user-scalable=no`.
- [ ] Model + wasm (~10 MB total) cached after first load (HTTP caching; service worker later).

## First phone test script (iteration 1)

**Setup:** one phone and, if available, one tablet. Prop in landscape on a table at waist
height, ~2.5 m clear space, normal room lighting.

| # | Step | Pass if |
|---|---|---|
| 1 | Open the URL, tap "Start camera", allow | Preview skeleton appears within 5 s |
| 2 | Open `?debug` | Render FPS ≥ 50, pose ≥ 20 Hz, inference ≤ 40 ms; note GPU/CPU |
| 3 | Fit check | "Step back" hint shows when too close; clears at ~2–3 m |
| 4 | Calibrate (stand still 3 s) | Completes on first try |
| 5 | Step left / centre / right ×10 | Lane dot matches every time, no flicker standing still |
| 6 | Jump ×10 (normal hop) | ≥ 9 detected, 0 double-fires |
| 7 | Duck ×10 | ≥ 9 detected, no false ducks after jumps |
| 8 | Stand still 30 s | 0 false events |
| 9 | Hands up 1 s | Ring fills, game starts |
| 10 | Play 3 runs | Note: deaths that felt unfair, perceived delay (good / ok / laggy) |
| 11 | Play 5 min straight | Note FPS drop and how warm the device gets |
| 12 | Repeat 5–8 in dim light and with a window behind you | Note failures |

Record per device: model, OS + browser version, FPS, inference ms, any failed step, and one
landmark recording (debug → Record 30 s) of a jump/duck/step routine for test fixtures.
