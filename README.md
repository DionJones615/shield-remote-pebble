# Pebble TV Remote for Pebble Time 2

Control one or more Android TV devices from your Pebble. The watch has one full-bleed, icon-only remote with a fixed header: **Back** at top-left, the active TV's name centered (tap it to pick a TV), and **Power** at top-right. The **top** stop holds the donut control wheel (four arrows around an OK centre) with **Mute** bottom-left and **Home** bottom-right; the **bottom** stop holds Play/Pause, the Rewind/Forward rocker, More and the vertical volume rocker. Launch your favorite apps and pick which TV you are controlling from the watch. Requires the [TV Remote Android TV APK](https://github.com/Legvan/tv-remote#readme) running on each Android TV device and the official Pebble companion on your Android phone. Compatibility beyond the tested configuration is not yet established. This fork adds multiple TVs with an on-watch TV picker.

## Install and pair

1. Install and start the TV Remote APK on each Android TV device and note its private IPv4 address and **HTTP port** (the default is 8080; if Kodi already uses that port, enter TV Remote's configured alternative). Each TV runs its own server.
2. On the paired Android phone, open `pebble-tv-remote.pbw` with Pebble and install it. Alternatively, enable the [Pebble Developer Connection](https://developer.repebble.com/guides/tools-and-resources/developer-connection/) and run `pebble install --phone PHONE_IP` from the build directory's parent.
3. Grant **Local Network** when prompted. Open **Pebble TV Remote**’s settings from the Pebble app. Under **Televisions**, add up to eight TVs (name, private IPv4 and HTTP port) and choose the **Active TV**, then save. App shortcuts are shared by every TV: select and reorder shortcuts, edit package IDs, or add, edit, and delete custom apps. The selected shortcuts appear on the watch under **More → Apps**. New installs show Kodi, Netflix, YouTube, and SmartTube by default.
4. Open **Pebble TV Remote** on the watch. The fixed header shows the active TV's name; tap the name to open the TV picker, or hold SELECT and open **More → TVs** (the active row is marked `*`; SELECT makes the highlighted TV active). Use the physical UP/DOWN buttons (or drag vertically) to switch between the two remote stops. Successful commands acknowledge with a short vibration. Status changes and errors appear briefly in a popover; tap it to dismiss. Select **More → Refresh status** for a fresh reading.

The phone and Android TV devices need to be on the same trusted LAN or on trusted LAN segments allowed to reach each other. The IP fields accept literal private IPv4 addresses in the RFC 1918 ranges. DHCP reservations on your router keep the addresses stable. The settings page is bundled, and the watchapp uses no cloud relay or separate account.

## Controls

The remote fills the whole screen with a fixed 48 px header and two scroll stops. **Header:** Back (top-left), TV name (centre; tap to open the TV picker), Power (top-right; toggles the TV display). **Top stop:** the donut wheel (four arrow segments around an **OK** centre) with Mute (bottom-left) and Home (bottom-right). **Bottom stop:** Play/Pause, the Rewind/Forward rocker, More (bottom of the left column) and the vertical volume rocker (**+** over **−**, right column). All buttons use icons: Back is a return arrow, Power is the power symbol, Home is a house, Mute is a speaker with an X, Play/Pause is a play triangle with pause bars, Rewind/Forward are double triangles, volume uses +/− and More is a menu glyph.

| Area | Touch | Physical buttons |
| --- | --- | --- |
| Header | Tap Back, the TV name (opens the TV picker) or Power. | UP/DOWN switch between the top and bottom stops. SELECT sends TV OK. Hold SELECT opens More. BACK leaves the watchapp. |
| Top stop | Tap the donut arrows/OK, Mute or Home. | UP/DOWN switch stops. SELECT sends TV OK. Hold SELECT opens More. BACK leaves the watchapp. |
| Bottom stop | Tap Play/Pause, Rewind/Forward, More or Volume +/−. | UP/DOWN switch stops. SELECT sends TV OK. Hold SELECT opens More. BACK leaves the watchapp. |
| More / Apps / TVs | Tap a visible row, or the header back arrow to go up one level. | UP/DOWN move the selection; SELECT opens the highlighted row; BACK goes up (Apps/TVs → More, More → remote); hold SELECT opens More from the remote. |

The remote scrolls only between its two stops; a vertical drag snaps to the nearer stop and short UP/DOWN presses do the same, and the header stays fixed. Holding physical **UP** or **DOWN** adjusts volume (**UP** = Volume +, **DOWN** = Volume −) and repeats the step while held; releasing stops it. Every point in the header and both remote stops is a live button zone, with the TV-name area opening the TV picker. Successful commands give one short vibration instead of a success message. Errors (for example **Result unknown**, **Busy. Try again**, or **Phone did not reply**) and status changes (for example **TV Remote unreachable** or **TV display off**) appear in a temporary popover that auto-dismisses after about two seconds; tap it to dismiss. **Result unknown** means the command could already have reached the Android TV device, so check the TV before pressing a toggle again. Rewind and Forward send Android keycodes that individual apps can interpret differently. Power sends Android **KEYCODE_POWER**, which toggles the display. The watchapp has no dedicated power-on/power-off sequence beyond that toggle.

## Build on Fedora

Tested with Pebble Tool **5.3.0**, SDK **4.44** and the **Emery** target. Use an x86-64 Fedora system with Python 3.12 and Node.js 20 or newer. [Official SDK installation guide](https://developer.repebble.com/sdk/)

```sh
sudo dnf install uv nodejs npm python3.12 SDL2 glib2 pixman zlib sndio
uv tool install --python python3.12 'pebble-tool==5.3.0'
uv tool update-shell
# Open a new shell if ~/.local/bin is not on PATH.
pebble sdk install 4.44
pebble sdk activate 4.44
node --test
pebble build
```

The build produces `build/shield-remote-pebble.pbw`; release it as `pebble-tv-remote.pbw`. The app has no npm runtime dependencies. The pinned versions reproduce the build procedure. The SDK embeds timestamps, so package hashes can vary across builds.

## How it works

The C watchapp sends fixed action IDs over Bluetooth AppMessage. PebbleKit JS stores the TV list, the active TV and the shortcut configuration on the phone and maps each stable shortcut ID to a TV Remote package-launch request. The watch receives only up to eight bounded `ID:label` shortcut entries and up to eight bounded `ID:label` TV entries; it never receives package identifiers or TV addresses. Selecting a TV on the watch sends `TV_SELECT_FIRST + (TV id - 1)` as the action; the companion makes that TV active, probes its state and replies with the new active TV and status. Every other request goes to the active TV's HTTP endpoint. TV Remote runs its existing loopback ADB controller on the Android TV device. The companion requests only Pebble's `LocalNetwork` permission. On modern Android it rejects redirects and omits credentials. The SDK emulator uses its XMLHttpRequest implementation.

### App shortcuts

The settings page includes eight built-ins, including SmartTube, and up to four custom apps; no more than eight can be enabled at once. Each custom app needs a display name (maximum 20 UTF-8 bytes) and an Android package identifier. Identifiers are strictly limited to dotted ASCII Android-style segments; this prevents punctuation or shell syntax from reaching TV Remote's package launch route. Names are HTML-escaped before the page is rendered. The TV list accepts up to eight TVs; TV names follow the same 1–20 UTF-8-byte, `;`/`:`-free rule. TV ids are stable, so removing a TV does not renumber the others. Existing `shield-remote-settings-v1` settings migrate to v2 while preserving their enabled shortcuts and order; single-TV v1/v2 settings migrate to the v3 TV list as one TV named `TV 1`, which becomes the active TV. SmartTube is added only for new configurations.

SmartTube's distributed stable flavor uses `org.smarttube.stable`, which is the built-in default. The beta and F-Droid flavors use `org.smarttube.beta` and `app.smarttube.fdroid`; edit the built-in package field when using either variant.

The watchapp integrates with the existing [TV Remote Android TV APK](https://github.com/Legvan/tv-remote#readme) APK and requires no server changes.

| APK route | Contract | Client use |
| --- | --- | --- |
| `GET /api/state` | `{ok, screen, app}` with screen `ON` or `OFF`. Failure returns HTTP 500 and `{ok:false,error}`. | Startup/reconnect, manual refresh, and after Home or app launches. |
| `GET /api/config` | `{name, host, port}`. Its `port` is the ADB port. | Read the HTTP port from the TV app instead. |
| `GET /api/adb` | `{connected}` for the current ADB session. The server can reconnect during subsequent actions. | Available for diagnostics. |
| `POST /api/key/{code}` and `POST /api/launch/{package}` | Bodyless commands. Success returns `{ok:true}`. An invalid key code returns 400. A thrown ADB error returns 500 with `{ok:false,error}`. | Media, navigation, and strictly validated Android package launches. |
| `POST /api/text` and `POST /api/assistant` | Text takes `{"text":"…"}` and returns 400 on empty or invalid input. Assistant takes no body. ADB outcomes use the same result shape. | Outside this app's control set. |

The companion times out HTTP operations after 2.6 seconds. The watch gives the companion up to six seconds to reply and drops queued actions on transport failure. There is no periodic poll. Recent request IDs suppress duplicate AppMessages and the Pebble client never retries a POST. TV Remote can independently retry its ADB shell command while reconnecting, and its success response does not establish that the foreground app acted on a key or that a launch activity actually started. Known Android package names appear as app names when TV Remote reports them.



TV Remote's HTTP port accepts unauthenticated control requests. Keep it on your trusted LAN and avoid router port forwards, public ingress, or unrestricted proxies. TV Remote authentication is a worthwhile **separate upstream enhancement** for shared networks. A per-install token can reduce casual misuse, but over HTTP it remains visible to anyone able to observe the connection. Upstream would need to consider HTTPS or network isolation and the impact on existing web clients.

## Testing

### Emulator

Run one fixture per TV on a private IPv4 address of your development machine, on different ports.

```sh
python3 tests/mock_tv_remote.py --bind YOUR_PRIVATE_IPV4 --port 18081
python3 tests/mock_tv_remote.py --bind YOUR_PRIVATE_IPV4 --port 18082
pebble install --emulator emery
pebble emu-app-config --emulator emery
```

Add both fixture address/port pairs in the settings window and pick one as the active TV. Use the emulator's buttons or run `pebble emu-button --emulator emery click select`. For a long press, add `--duration 650`. In the fixture output check each HTTP request and confirm there is exactly one POST per accepted action, including long presses. Use UP/DOWN to switch between the top and bottom remote stops; confirm the fixture receives **no** requests from scrolling and that each stop's buttons fit without clipping. Switch TVs with More (or hold SELECT) → TVs and confirm the next request reaches the newly active fixture. Try fixture modes `--mode adb`, `asleep`, `invalid`, and `slow`. Stop one fixture to test an unreachable TV. Override fixture ports and change the watchapp settings to match. Use `pebble emu-bt-connection --emulator emery --connected no` and then `yes` to simulate reattachment.

### Physical acceptance on Pebble Time 2

| Test | Expected outcome |
| --- | --- |
| Kodi, Netflix, and YouTube, each with a video playing | Tap Play/Pause on the bottom stop twice with a pause between presses. Playback pauses and resumes on the Android TV. Confirm audio output and phone playback are unaffected except for the intended controls. |
| Volume and mute with the normal TV/soundbar setup | Use the vertical volume rocker (+ top, − bottom) on the bottom stop and the Mute button at the bottom-left of the top stop. HDMI-CEC and passthrough can change which device handles volume. |
| Android TV navigation | Tap the donut's arrow segments and OK. Confirm the top-left Back button sends TV Back and the bottom-right Home button on the top stop sends TV Home. |
| Two scroll stops | Short-press UP/DOWN from the top and bottom stops. Each press switches directly to the other stop; no button is half visible at either stop, the header stays fixed, and scrolling sends no TV commands. A vertical drag snaps to the nearer stop. |
| Physical volume hold | On any page, hold UP or DOWN for about a second. The first volume step starts at the long-press threshold and repeats while held, stopping on release. Short UP/DOWN presses still switch stops or move menu selection. |
| Shortcuts | Open More with the bottom-left icon or by holding SELECT, then Apps; hide and reorder a shortcut, reopen the list, and launch configured apps. Check the reported foreground app where available. |
| Android TV asleep, TV Remote stopped, or Wi-Fi unavailable | Expect display-off or a clear reachability/error state. Repeat after restoring access. |
| Bluetooth disconnected and reconnected | Expect phone-disconnected feedback. Reconnect and verify that a new press works without replaying older presses. |
| Alternative TV Remote port | Point settings at the configured HTTP port and confirm the startup probe and a media command. |
| TVs | Add three TVs in settings and switch the active TV from More → TVs or by tapping the name in the header. Confirm each TV's name appears in the header, that its state probe and a media command reach only that TV, and that the choice survives an app restart. |
| More and menu back | Open More from the remote; confirm TVs, Apps and Refresh status are listed with icons; the header back arrow and physical BACK return to the previous page. |
| TV names and more than three TVs | Add long names and more than three TVs; confirm the picker list window scrolls with UP/DOWN, long names shrink in the header and truncate in the picker, and the active row is marked `*`. |
| Power | Press Power at the top-right of the header. Confirm the display toggles; a successful command pulses once; a later status change can show a temporary popover. |
| Full-bleed zones | Tap each header corner, the TV-name area, the wheel band outside the visible ring, both bottom corners of the top stop, and the edge/divider areas of the bottom stop. Confirm every tap triggers its assigned action and there are no dead spots. |
| Success haptics and popover | Confirm a successful command vibrates once and shows no success toast; errors and status changes show a temporary popover that disappears on its own and when tapped. Confirm rapid presses do not queue a long vibration. |

### Results and release

See [TESTING.md](TESTING.md) for recorded SDK/emulator evidence and the scope that still requires the physical Android TV, watch, and phone.

![Top stop](docs/screenshots/media.png)
![Bottom stop](docs/screenshots/video.png)
![TV picker](docs/screenshots/tvs.png)

For Appstore submission, use the compiled PBW, the existing UUID in `package.json`, and the conservative draft in [docs/store/listing.md](docs/store/listing.md). Include an Emery screen capture and set the listing category appropriate to remote controls. [Pebble Appstore publishing guide](https://developer.repebble.com/guides/appstore-publishing/)

Android TV and Pebble are named for compatibility. This project is independent of Google, Core Devices, and TV Remote.

## License

The original code in this revision is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).

**Earlier versions:** The initial commit (`bd96120`) used MIT. Tags `v0.1.0` and `v0.1.1` contain a GPLv3 license file but name MIT in the README and package metadata. In `v0.2.0` the license file and package metadata agree on GPLv3 only. The [original MIT notice](docs/historical-MIT.txt) is preserved for those earlier copies. Rights already granted under MIT remain in effect.

The Pebble SDK JavaScript module `_pkjs_shared_additions.js` bundled in the watch package (Copyright 2024 Google LLC) is licensed separately under [Apache-2.0](docs/Apache-2.0.txt). Keep this notice and the Apache license with the package.
