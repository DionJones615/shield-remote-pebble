# Verification report

The custom shortcut integration was unit-tested and built on December 2, 2026 with Pebble Tool 5.3.0 and SDK 4.44. Except for the specifically recorded real-hardware result below, the integration corrections in this worktree have not been installed in an emulator or on physical hardware. Media/navigation, launcher, response-error, Bluetooth, proxy, and screenshot observations below are historical results from before this correction. The embedded manifest declares `LocalNetwork` as its sole Pebble permission.

| Check | Result |
| --- | --- |
| `node --test` | Release-preparation run: 24 passed, including generated editor inline validation and accessible markup. Covers v1→v2 shortcut migration and restart persistence, SmartTube stable defaults, strict package and Unicode-label validation, edited custom-app save/load/launch, generated settings-form submission, pending request/probe configuration races, duplicate AppMessage suppression, Fetch/XHR HTTP handling, and bounded watch protocol packing. |
| Launcher icon static validation | Historical: `node --test tests/launcher-icon.test.js` verifies the menu icon is a nonempty 24×24 indexed 1-bit mask with a transparent background and opaque black glyph for launcher inversion. Historical physical-watch result: the launcher icon fix works. |
| Build and package validation | Historical integration build: SDK 4.44 built `build/shield-remote-pebble.pbw`; `unzip -t` passed and its manifest contained the existing UUID and the `LocalNetwork` permission. This report does not claim a new package or physical test for the current worktree. |
| Emulator behavior | Historical result: the bundled settings page opened from the emulator. Submitting a private address, port 18081 and shortcut order YouTube → Kodi → Netflix produced the expected requests, status, and order. |
| Media and navigation buttons (historical emulator) | One POST per accepted press or hold for Play/Pause, Volume Up/Down, Mute, D-pad Up/Down/Left/Right, OK, TV Back, and TV Home. Long presses produced no corresponding short-press action. |
| Launcher (historical emulator) | The fixture received one POST each for YouTube, Kodi, and Netflix, in the configured order. |
| Server and response errors (historical emulator) | Verified display-off status, ADB disconnected, unreachable server, unexpected reply, and timeout feedback. The slow fixture saw exactly one POST, and the watch reported the result as unknown. |
| Bluetooth toggle (historical emulator) | Attempted. The SDK emulator kept its PebbleKit JS bridge attached and delivered a command during the simulated disconnect, so this check needs a real watch and phone. |
| Real hardware | The user physically installed `build/pebble-tv-remote-0.2.0-integrated.pbw` from candidate `9fa0130e12bccbf067ffd904d25b48603e3c684c5df2412f99e7630c092ee0a0` and confirmed the “no apps” case correctly. This is the only reported physical result for that candidate; it does not establish other control, connectivity, device, or compatibility behavior. The existing launcher-icon fix was also historically tested on a watch. The emulator fixture cannot verify Android WebView LAN access on a phone, actual media playback, CEC or soundbar volume, or Time 2 touchscreen behavior. Follow the [physical acceptance checklist](README.md#physical-acceptance-on-pebble-time-2). |

The emulator's companion reached the HTTP fixture through a loopback test proxy in the isolated test environment. The fixture recorded requests addressed to the configured private IPv4 and custom port. The proxy was test-only. Normal hardware use connects directly from the phone to TV Remote.

Emery captures use the mock TV Remote fixture's Kodi foreground state.

![Media screen](docs/screenshots/media.png)
![TV navigation screen](docs/screenshots/navigation.png)

## Multi-TV update (this fork), verified 2026-12-24

This fork adds a TV list, an active TV, and an on-watch TV picker (v0.3.0). Verified with Pebble Tool 5.3.0 and SDK 4.44 in the `pebble` dev-env box.

| Check | Result |
| --- | --- |
| `node --test` | 33 passed. Covers legacy single-TV v1/v2 → v3 TV-list migration and idempotence, multi-TV validation (count, ids, names, hosts, ports, active membership), bounded `Tvs`/`Shortcuts` packing, active-TV request routing, selection-action mapping, unknown-target rejection, stale probe/reply suppression after a TV switch or config change, generated editor inline validation and multi-TV save, restart persistence, and the launcher icon. |
| Build | `pebble build` produced `build/shield-remote-pebble.pbw` (v0.3.0) with the existing UUID, `LocalNetwork` as the only Pebble permission, and roughly 9.6 KB RAM footprint; the build had no compiler warnings in the watchapp source. |
| Emulator | Headless `emery` emulator with two mock TV Remote fixtures on the host's private IPv4: `10.10.137.15:18081` (Living room) and `10.10.137.15:18082` (Master bedroom). With both configured and Living room active: the startup probe reached only 18081; the media screen showed title **Living room**, **TV Remote ready**, and `Kodi`; SELECT sent `POST /api/key/85` to 18081 only. |
| TV picker | **More → TVs** showed ` * Living room` and `Master bedroom`; selecting Master bedroom sent `GET /api/state` to 18082 (nothing to 18081), marked ` * Master bedroom`, and showed **TV selected**. BACK to the media screen showed title **Master bedroom**; SELECT then sent `POST /api/key/85` to 18082 only. |
| Persistence | Exiting the app to the launcher and relaunching it probed 18082 (the active TV saved in `shield-remote-settings-v3`), not 18081. |

The emulator's `pebble emu-app-config` command timed out in this environment, so the settings JSON was delivered to the emulator's phone simulation through its config callback (the same `webviewclosed` path the settings page uses). The generated settings page itself was exercised by the unit tests, not by a browser click-through in the emulator.

Not yet verified: physical Pebble Time 2 with the real phone and three Android TVs, Android WebView Local Network permission, touchscreen taps on the TV picker, picker scrolling with more than four TVs on a device, and real app launches/ADB behavior on each TV. Follow the [physical acceptance checklist](README.md#physical-acceptance-on-pebble-time-2).

![Media screen](docs/screenshots/media.png)
![TV picker](docs/screenshots/tvs.png)

## Two remote screens (v0.3.1), verified 2026-12-24

The remote UI was reworked at the request of the watch owner: **Navigation** is now the default screen (Up/Left/OK/Right/Down, Mute, TV Back) and **Video** carries playback and volume (Play/Pause, Rewind, Forward, Volume −/+, Mute, TV Back). The header has tappable **Navigation** and **Video** labels, with horizontal swipe between them. More now lists TVs, Apps and Refresh status.

| Check | Result |
| --- | --- |
| `node --test` | 34 passed, including a static check of both screens, their actions, the header tabs and swipe handling. |
| Build | `pebble build` produced `build/shield-remote-pebble.pbw` (v0.3.1) with Pebble Tool 5.3.0 / SDK 4.44. |
| Navigation screen (emulator) | App opens on **Navigation**: title **Master bedroom**, **TV Remote ready**, tabs **Navigation** (active) / **Video**, Up/Left/OK/Right/Down, Mute, Back. Physical SELECT sent `POST /api/key/23`; UP sent 19, DOWN sent 20, hold UP sent 21 (Left), hold DOWN sent 22 (Right) to the active TV only. |
| More (emulator) | Hold SELECT opened **More controls** with TVs, Apps and Refresh status; BACK returned to Navigation. |
| Video screen (emulator) | Layout checked with a temporary build that opened on Video (the emulator has no touch injection, so the tab/swipe path itself is not reachable headlessly): Play/Pause, Rewind, Forward, Volume −, Volume +, Mute, Back, with the Video tab active. Physical SELECT sent 85, UP 24, DOWN 25, hold DOWN 164 to the active TV. The temporary start-on-Video change was reverted; the final build starts on Navigation. |
| Touch | Tappable buttons, header tabs and swipes were unit-tested at source level only; the emulator cannot inject Time 2 touch events. Verify on the physical watch. |

![Navigation screen](docs/screenshots/media.png)
![Video screen](docs/screenshots/video.png)
![TV picker](docs/screenshots/tvs.png)

## Single two-stop icon remote (v0.4.0), verified 2026-12-24

The UI was consolidated into one icon-only remote with exactly two scroll stops. The top stop holds Back (top-left), Home (top-right), Mute (bottom-right of the top stop) and the donut wheel (four arrow segments around an OK centre). The bottom stop holds Play/Pause, the vertical volume rocker, the Rewind/Forward rocker and a wide More button. The OK centre was reduced from radius 34 to 29 (~15%); the corner buttons from 48 to 40 px (~17%).

| Check | Result |
| --- | --- |
| `node --test` | 34 passed, including the geometry check that every top-stop control fits inside the first 156 px viewport, every bottom-stop control fits inside the second stop, the remote content is exactly two viewports tall, and no UP/DOWN long-click or repeating-click handler remains. |
| Build | `pebble build` produced `build/shield-remote-pebble.pbw` (v0.4.0) with Pebble Tool 5.3.0 / SDK 4.44 and no watchapp source warnings. |
| Top stop (emulator) | Back icon top-left, Home icon top-right, Mute icon bottom-right, donut with four arrow segments and a smaller grey **OK** centre; nothing from the bottom stop visible. |
| Bottom stop (emulator) | One down press replaced the top stop with Play/Pause, the Rewind/Forward horizontal rocker, the full-height vertical volume rocker and the More button; all controls fitted without clipping and no top-stop content remained. |
| Scrolling | UP/DOWN switch directly between the two stops; the mock TV logs showed no HTTP requests from switching. |
| Commands/menus | Physical SELECT sent `POST /api/key/23` (TV OK) to the active TV; hold SELECT opened More with TVs, Apps and Refresh rows (with icons); the header menu-back icon was present and BACK returned to the remote. |
| Touch | Taps, the donut quadrants, vertical drag with snap-to-stop and the menu-back icon remain unit-verified at source level only; the emulator cannot inject Time 2 touch events. Verify on the physical watch. |

![Top stop](docs/screenshots/media.png)
![Bottom stop](docs/screenshots/video.png)
![TV picker](docs/screenshots/tvs.png)

## Full-bleed two-stop remote with Power and popover (v0.5.0), verified 2026-12-24

The remote is now full-bleed with a fixed 48 px header: Back at top-left, the active TV's name centred between the top buttons (tapping it opens the TV picker), and Power at top-right. The top stop is the donut wheel plus Mute bottom-left and Home bottom-right. The bottom stop is Play/Pause, Rewind/Forward, More and a full-height vertical volume rocker. There is no footer or permanent status line: errors and status changes use a temporary non-blocking popover (184×44, about 2.2 s, tap to dismiss). Successful commands pulse once (`vibes_short_pulse()`) and show no success toast. The whole remote page is mapped to zone actions with no dead tap areas; menu rows grew to 56 px to fill the former footer space.

| Check | Result |
| --- | --- |
| `node --test` | 36 passed. Static checks cover the fixed header/zone geometry, full-bleed rect tiling (no gaps), TV-name zone → `OPEN_TVS`, Power zone → `TV_POWER`, popover helpers, absence of footer/status chrome, and a single `vibes_short_pulse()` in the command-success branch. JS tests cover action 14 → `POST /api/key/26`, unchanged keys 1–13, and the companion's 650 ms state probe after power. |
| Build | `pebble build` produced `build/shield-remote-pebble.pbw` (v0.5.0) with Pebble Tool 5.3.0 / SDK 4.44 and no watchapp source warnings. |
| Top stop (emulator) | Fixed header: Back, `Master bedroom` (adaptive 14 px font fits the 104 px name zone), Power. Full-bleed donut band; Mute bottom-left and Home bottom-right with full-width hit zones. No footer or status line. |
| Bottom stop (emulator) | Header stayed fixed while scrolling. Full-bleed Play/Pause, Rewind/Forward, More and right-hand volume ±; all controls reach the screen edges with no clipping. |
| Success/no-toast and popover (emulator) | With mock fixtures, a successful SELECT sent `POST /api/key/23` and showed no success toast (before/after screenshots identical); stopping the active mock and pressing SELECT produced the temporary `Result unknown` popover, which auto-dismissed. Startup/status changes use the same notice path (`sync_status_notice`). |
| Watch rollout | Installed the v0.5.0 PBW on the Pebble Time 2 over the LAN Developer Connection; the watch screenshot shows `Living Room TV` in the fixed header with the full-bleed top stop, and the three-TV settings were preserved. |
| Haptics | Source/unit verified only: one `vibes_short_pulse()` call in the acknowledged-command success branch, none on failures. The emulator cannot exercise the vibration motor; physical watch check pending. |
| Touch and Power | Touch zone mapping and the Power key route are unit/source verified; the emulator cannot inject Time 2 touch events. Physical checks (tap every header/content zone, Power toggles the display, feel the success pulse, popover tap/auto-hide) are left for the physical watch. |

![Top stop](docs/screenshots/media.png)
![Bottom stop](docs/screenshots/video.png)
![TV picker](docs/screenshots/tvs.png)

## Hold physical UP/DOWN to repeat volume (v0.6.0), verified 2026-12-24

Holding physical UP or DOWN now starts Volume + (KEYCODE 24) or Volume − (KEYCODE 25) after a 500 ms long-press threshold and repeats every 300 ms while held. Release cancels the repeat timer. Short presses still switch remote stops or move menu selection. Repeat steps are only issued when no command is in flight or queued, so a held key does not pile up volume steps after release.

| Check | Result |
| --- | --- |
| `node --test` | 37 passed, including static checks for `VOLUME_HOLD_MS`, `VOLUME_REPEAT_MS`, the long-click subscriptions on UP/DOWN, the repeat timer/handler chain, the release cancel, and the unchanged short-click subscriptions. |
| Build | `pebble build` produced `build/shield-remote-pebble.pbw` (v0.6.0) with Pebble Tool 5.3.0 / SDK 4.44 and no watchapp source warnings. |
| Hold UP (emulator) | Holding UP for 1.6 s sent four `POST /api/key/24` requests to the active mock TV; the remote stayed on the same stop. |
| Hold DOWN (emulator) | Holding DOWN for 1.6 s sent four `POST /api/key/25` requests; release stopped further requests. |
| Short press (emulator) | A short DOWN press switched from the top to the bottom stop and sent no volume request; short-click handlers are unchanged. |
| Watch rollout | Installed the v0.6.0 PBW on the Pebble Time 2 over the LAN Developer Connection; screenshot shows the remote running with `Living Room TV` and the existing settings preserved. |
| Haptics/physical | Each acknowledged volume step goes through the existing success haptic path; the emulator cannot exercise the motor. Confirm continuous volume feel and pulse cadence on the physical watch. |
