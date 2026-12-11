# Gray Dither

A tiny macOS menu bar app that draws a very fine, barely-visible grey noise
layer over the whole screen to hide **colour banding** on 6-bit panels.

Built for a MacBook with a panel whose EDID reports 6 bits per channel while
macOS drives it at 8 bits, which makes gradients, shadows, blur and video show
visible steps. The overlay breaks those steps up with ordered dithering.

It is a *software* workaround. It does not touch the display driver.

![Gradient comparison](docs/gradient-comparison.png)

## Features

- Covers **everything**: desktop, Dock, menu bar, Launchpad, Stage Manager,
  menus, System Settings and full-screen apps. Sits above them, below the cursor.
- **Click-through** — mouse and keyboard work normally.
- One overlay window per display, joins all Spaces, stays put when switching.
- Live controls in the menu bar (◐): dither strength, grain size, on/off.
- Settings are remembered in `NSUserDefaults`.
- Menu bar only — no Dock icon (`LSUIElement`).
- Universal binary, works on Intel and Apple Silicon, macOS 11 → Tahoe.

## Requirements

- macOS 11 or newer
- No developer tools needed to run it
- Python/Xcode **not** required — the app is plain JXA (JavaScript for Automation)

## Install

1. Download `dist/Gray Dither.app.zip` (or copy `app/Gray Dither.app`) and unzip
   it, ideally into `/Applications`.
2. First launch: **right-click → Open** (the app is ad-hoc signed, not notarised).
3. If macOS still refuses, clear the quarantine flag once:

   ```bash
   xattr -dr com.apple.quarantine "/Applications/Gray Dither.app"
   open "/Applications/Gray Dither.app"
   ```

4. To start it at login: System Settings → General → Login Items → **+** →
   `Gray Dither.app`.

Click the ◐ icon in the menu bar to open the controls panel.

## Controls

| Control | Range | Default | What it does |
|---|---|---|---|
| **Dither strength** | 0 – 12 | 3 | Noise amplitude. `0` = off, `3` = fine, higher masks more banding but gets grainier. |
| **Grain size** | 0.5x – 2.0x | 1.00x | Dither cell size. `1.00x` = one device pixel; lower = finer, higher = softer. |
| **Enable dithering** | on/off | on | Turns the overlay off without quitting. |
| **Quit** | — | — | Removes the overlay and the menu bar icon. |

Changes apply live while dragging. Screenshots (⌘⇧3) include the noise.

## Command line / scripting

The same settings are plain preferences, so a terminal can change them and a
running app picks them up within a second:

```bash
defaults write com.thriller.GrayDither ditherAlpha 4   # strength (0–12)
defaults write com.thriller.GrayDither grain 1.2       # grain size (0.5–2.0)
defaults write com.thriller.GrayDither enabled 0       # 0 off, 1 on
```

Reset everything:

```bash
defaults delete com.thriller.GrayDither
```

Quit from the shell:

```bash
pkill -f "Gray Dither.app/Contents/MacOS/applet"
```

Logs (startup and errors) go to `~/Library/Logs/GrayDither.log`.

## Build from source

The whole app is one file: [`GrayDither.js`](GrayDither.js) (JXA / AppKit).
Rebuild it locally on any Mac — no developer tools, no compiler:

```bash
osacompile -s -l JavaScript -o "Gray Dither.app" GrayDither.js
plutil -insert CFBundleIdentifier -string com.thriller.GrayDither "Gray Dither.app/Contents/Info.plist"
plutil -insert LSUIElement -bool true "Gray Dither.app/Contents/Info.plist"
codesign --force --deep --sign - "Gray Dither.app"
open "Gray Dither.app"
```

## How it works

- Each screen gets a borderless `NSWindow` sized to the full frame, with
  `ignoresMouseEvents = true` (click-through) and a patterned background colour.
- The pattern is a 64×64 tile of 2×2 cells. Every cell randomly picks one of
  four 2×2 arrangements of the grey levels `0 / 85 / 170 / 255`, which yields
  ordered-ish dithering without obvious tiling.
- The pattern is drawn at `alpha = strength / 255`, then scaled so one dither
  cell lands on one device pixel at grain `1.0x`.
- Window level is `2147483629`: above Launchpad, Dock, the menu bar and
  full-screen windows, but below the cursor.
- `setCollectionBehavior` adds `CanJoinAllSpaces | Stationary | IgnoresCycle |
  FullScreenAuxiliary`, so the overlay follows Spaces and doesn't appear in
  ⌘-Tab.

## Limitations

- It does **not** fix the underlying driver. Hardware dithering would need an
  EFI edit (e.g. `AAPL00,Dither`) plus a reboot.
- The lock/login screen is a separate session and is normally not covered.
- Screenshots and screen recordings include the noise — expected.
- It's an AppleScript-applet overlay, so it uses a little CPU while visible
  (the idle loop runs every 0.12 s with the panel open, 0.7 s otherwise).

## Repository layout

| Path | What |
|---|---|
| `GrayDither.js` | Full source (JXA, AppKit via Objective-C bridge) |
| `app/Gray Dither.app` | Built app bundle |
| `dist/Gray Dither.app.zip` | Zipped app, for copying to other Macs |
| `docs/` | Screenshots |
