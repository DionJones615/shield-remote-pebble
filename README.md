# Pebble TV Remote for Pebble Time 2

Control one or more Android TV devices from your Pebble. The watch has two remote screens: **Navigation** (four arrows, central OK, Mute, TV Back) and **Video** (Play/Pause, Rewind, Forward, Volume, Mute, TV Back). Launch your favorite apps and pick which TV you are controlling from the watch. Requires the [TV Remote Android TV APK](https://github.com/Legvan/tv-remote#readme) running on each Android TV device and the official Pebble companion on your Android phone. Compatibility beyond the tested configuration is not yet established. This fork adds multiple TVs with an on-watch TV picker.

## Install and pair

1. Install and start the TV Remote APK on each Android TV device and note its private IPv4 address and **HTTP port** (the default is 8080; if Kodi already uses that port, enter TV Remote's configured alternative). Each TV runs its own server.
2. On the paired Android phone, open `pebble-tv-remote.pbw` with Pebble and install it. Alternatively, enable the [Pebble Developer Connection](https://developer.repebble.com/guides/tools-and-resources/developer-connection/) and run `pebble install --phone PHONE_IP` from the build directory's parent.
3. Grant **Local Network** when prompted. Open **Pebble TV Remote**’s settings from the Pebble app. Under **Televisions**, add up to eight TVs (name, private IPv4 and HTTP port) and choose the **Active TV**, then save. App shortcuts are shared by every TV: select and reorder shortcuts, edit package IDs, or add, edit, and delete custom apps. The selected shortcuts appear on the watch under **More → Apps**. New installs show Kodi, Netflix, YouTube, and SmartTube by default.
4. Open **Pebble TV Remote** on the watch. The title shows the active TV's name and **TV Remote ready** indicates that the watch queried it successfully. Switch TVs on the watch with **More → TVs** (the active row is marked `*`; SELECT makes the highlighted TV active). Select **More → Refresh status** for a fresh reading.

The phone and Android TV devices need to be on the same trusted LAN or on trusted LAN segments allowed to reach each other. The IP fields accept literal private IPv4 addresses in the RFC 1918 ranges. DHCP reservations on your router keep the addresses stable. The settings page is bundled, and the watchapp uses no cloud relay or separate account.

## Controls

| Screen | Watch buttons | Touch |
| --- | --- | --- |
| Navigation | SELECT sends TV OK. UP/DOWN send TV Up/Down; hold UP/DOWN for Left/Right. Hold SELECT for More. BACK leaves the watchapp. | Tap Up, Down, Left, Right, OK, Mute or Back. |
| Video | SELECT plays/pauses. UP/DOWN change volume. Hold DOWN toggles mute. Hold SELECT for More. BACK leaves the watchapp. | Tap Play/Pause, Rewind, Forward, Volume −, Volume +, Mute or Back. |
| Screen tabs | Swipe: from Navigation swipe left for Video; from Video swipe right for Navigation. | Tap **Navigation** or **Video** in the header. |
| More / Apps / TVs | UP/DOWN move through the list. SELECT activates the highlighted item (on **TVs**, makes the highlighted TV active). BACK returns to the previous screen; More returns to the remote screen you left. | Tap a visible row. Use the buttons to reach rows beyond the visible list. |

A hold lasts about half a second. Each tap or hold requests one command. The on-screen **Back** buttons send TV Back; the watch's physical BACK button leaves the watchapp. **Command sent** means TV Remote acknowledged the request. **TV selected** means the newly active TV answered its status probe; if it cannot be reached the status line reports why and you can pick another TV. **Result unknown** means the command could already have reached the Android TV device, so check the TV before pressing a toggle again. Rewind and Forward send Android keycodes that individual apps can interpret differently. The watchapp has no power shortcut.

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

Add both fixture address/port pairs in the settings window and pick one as the active TV. Use the emulator's buttons or run `pebble emu-button --emulator emery click select`. For a long press, add `--duration 650`. In the fixture output check each HTTP request and confirm there is exactly one POST per accepted action, including long presses. Switch TVs with **More → TVs** and confirm the next request reaches the newly active fixture. Try fixture modes `--mode adb`, `asleep`, `invalid`, and `slow`. Stop one fixture to test an unreachable TV. Override fixture ports and change the watchapp settings to match. Use `pebble emu-bt-connection --emulator emery --connected no` and then `yes` to simulate reattachment.

### Physical acceptance on Pebble Time 2

| Test | Expected outcome |
| --- | --- |
| Kodi, Netflix, and YouTube, each with a video playing | Tap SELECT twice with a pause between presses. Playback pauses and resumes on the Android TV. Confirm audio output and phone playback are unaffected except for the intended controls. |
| Volume and mute with the normal TV/soundbar setup | UP/DOWN change volume as routed by Android TV. Holding DOWN toggles mute once. HDMI-CEC and passthrough can change which device handles volume. |
| Android TV Home and Settings | Navigate vertically and horizontally, press OK, then test TV Back/Home. Repeat using touch, then with touch disabled. |
| Shortcuts | Hide and reorder a shortcut, reopen the list, and launch configured apps. Check the reported foreground app where available. |
| Android TV asleep, TV Remote stopped, or Wi-Fi unavailable | Expect display-off or a clear reachability/error state. Repeat after restoring access. |
| Bluetooth disconnected and reconnected | Expect phone-disconnected feedback. Reconnect and verify that a new press works without replaying older presses. |
| Alternative TV Remote port | Point settings at the configured HTTP port and confirm the startup probe and a media command. |
| TVs | Add three TVs in settings and switch the active TV from More → TVs. Confirm each TV's name appears in the remote-screen header, that its state probe and a media command reach only that TV, and that the choice survives an app restart. |
| Remote screens | Confirm the Navigation screen sends the four arrows, OK, Mute and TV Back from the watch; confirm the Video screen sends Play/Pause, Rewind, Forward, Volume −/+, Mute and TV Back. Tap the Navigation and Video header labels and swipe between the two screens. |
| More | Hold SELECT from either remote screen; confirm TVs, Apps and Refresh status are listed and BACK returns to the screen you left. |
| TV names and more than four TVs | Add long names and more than four TVs; confirm the picker scrolls, long names truncate on the watch, and the active row is marked `*`. |

### Results and release

See [TESTING.md](TESTING.md) for recorded SDK/emulator evidence and the scope that still requires the physical Android TV, watch, and phone.

![Navigation screen](docs/screenshots/media.png)
![Video screen](docs/screenshots/video.png)
![TV picker](docs/screenshots/tvs.png)

For Appstore submission, use the compiled PBW, the existing UUID in `package.json`, and the conservative draft in [docs/store/listing.md](docs/store/listing.md). Include an Emery screen capture and set the listing category appropriate to remote controls. [Pebble Appstore publishing guide](https://developer.repebble.com/guides/appstore-publishing/)

Android TV and Pebble are named for compatibility. This project is independent of Google, Core Devices, and TV Remote.

## License

The original code in this revision is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).

**Earlier versions:** The initial commit (`bd96120`) used MIT. Tags `v0.1.0` and `v0.1.1` contain a GPLv3 license file but name MIT in the README and package metadata. In `v0.2.0` the license file and package metadata agree on GPLv3 only. The [original MIT notice](docs/historical-MIT.txt) is preserved for those earlier copies. Rights already granted under MIT remain in effect.

The Pebble SDK JavaScript module `_pkjs_shared_additions.js` bundled in the watch package (Copyright 2024 Google LLC) is licensed separately under [Apache-2.0](docs/Apache-2.0.txt). Keep this notice and the Apache license with the package.
