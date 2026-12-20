# Shield Remote for Pebble Time 2

Control an Nvidia Shield TV Pro from your Pebble. Play or pause the foreground Android TV app, adjust volume, mute, navigate, and launch your favorite apps. Requires the [TV Remote Android TV APK](https://github.com/Legvan/tv-remote#readme) running on the Shield and the official Pebble companion on your Android phone.

## Install and pair

1. Start TV Remote on the Shield and note the private IPv4 address and **HTTP port** displayed in the TV Remote app. The default is 8080. If Kodi already uses that port, enter TV Remote's configured alternative.
2. On the paired Android phone, open `shield-remote-pebble.pbw` with Pebble and install it. Alternatively, enable the [Pebble Developer Connection](https://developer.repebble.com/guides/tools-and-resources/developer-connection/) and run `pebble install --phone PHONE_IP` from the build directory's parent.
3. Grant **Local Network** when prompted. Open **Shield Remote**’s settings from the Pebble app, enter the Shield address and port, then save. In those phone-side settings, select and reorder shortcuts, edit package IDs, or add/edit/delete custom apps. The selected shortcuts appear on the watch under **More → Apps**. New installs show Kodi, Netflix, YouTube, and SmartTube by default.
4. Open **Shield Remote** on the watch. **TV Remote ready** indicates that the watch queried the Shield successfully. Select **More → Refresh status** for a fresh reading.

The phone and Shield need to be on the same trusted LAN or on trusted LAN segments allowed to reach each other. The IP field accepts literal private IPv4 addresses in the RFC 1918 ranges. A DHCP reservation on your router keeps the address stable. The settings page is bundled, and the watchapp uses no cloud relay or separate account.

## Controls

| Screen | Watch buttons | Touch |
| --- | --- | --- |
| Media | SELECT plays/pauses. UP/DOWN change volume. Hold DOWN to mute/unmute. Hold SELECT for More. BACK leaves the watchapp. | Tap any labeled control. |
| More / Apps | UP/DOWN move through the list. SELECT activates the highlighted item. BACK returns to the previous screen. | Tap a visible row. Use the buttons to reach rows beyond the visible list. |
| TV navigation | UP/DOWN send D-pad Up/Down. Hold UP/DOWN for Left/Right. SELECT sends OK. Hold SELECT for TV Back/Home, then select an action. Watch BACK returns to More. | Tap a direction, OK, TV Back, or TV Home. |

A hold lasts about half a second. Each tap or hold requests one command. **Command sent** means TV Remote acknowledged the request. **Result unknown** means the command could already have reached the Shield, so check the TV before pressing a toggle again. Rewind and fast forward send Android keycodes that individual apps can interpret differently. The watchapp has no power shortcut.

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

The build produces `build/shield-remote-pebble.pbw`. The app has no npm runtime dependencies. The pinned versions reproduce the build procedure. The SDK embeds timestamps, so package hashes can vary across builds.

## How it works

The C watchapp sends fixed action IDs over Bluetooth AppMessage. PebbleKit JS stores the full shortcut configuration on the phone and maps each stable shortcut ID to a TV Remote package-launch request. The watch receives only up to eight bounded `ID:label` entries; it never receives package identifiers. TV Remote runs the existing loopback ADB controller on the Shield. The companion requests only Pebble's `LocalNetwork` permission. On modern Android it rejects redirects and omits credentials. The SDK emulator uses its XMLHttpRequest implementation.

### App shortcuts

The settings page includes eight built-ins (including SmartTube) and up to four custom apps, with no more than eight enabled at once. Each custom app needs a display name (maximum 20 UTF-8 bytes) and an Android package identifier. Identifiers are strictly limited to dotted ASCII Android-style segments; this prevents punctuation or shell syntax from reaching TV Remote's package launch route. Names are HTML-escaped before the page is rendered. Existing `shield-remote-settings-v1` settings migrate to v2 while preserving their enabled shortcuts and order; SmartTube is added only for new configurations.

SmartTube's source base ID is `app.smarttube`, but its distributed stable flavor uses `org.smarttube.stable`, which is the built-in default. The beta and F-Droid flavors use `org.smarttube.beta` and `app.smarttube.fdroid`; edit the built-in package field when using either variant.

Inspected [TV Remote master at `6749fa3`](https://github.com/Legvan/tv-remote/tree/6749fa34837685c062153a4fcbd83c2c17fe7722). The checkout was clean after verification. The watchapp integrates with the existing APK and requires no server changes.

| APK route | Contract | Client use |
| --- | --- | --- |
| `GET /api/state` | `{ok, screen, app}` with screen `ON` or `OFF`. Failure returns HTTP 500 and `{ok:false,error}`. | Startup/reconnect, manual refresh, and after Home or app launches. |
| `GET /api/config` | `{name, host, port}`. Its `port` is the ADB port. | Read the HTTP port from the Shield app instead. |
| `GET /api/adb` | `{connected}` for the current ADB session. The server can reconnect during subsequent actions. | Available for diagnostics. |
| `POST /api/key/{code}` and `POST /api/launch/{package}` | Bodyless commands. Success returns `{ok:true}`. An invalid key code returns 400. A thrown ADB error returns 500 with `{ok:false,error}`. | Media, navigation, and strictly validated Android package launches. |
| `POST /api/text` and `POST /api/assistant` | Text takes `{"text":"…"}` and returns 400 on empty or invalid input. Assistant takes no body. ADB outcomes use the same result shape. | Outside this app's control set. |

The companion times out HTTP operations after 2.6 seconds. The watch gives the companion up to six seconds to reply and drops queued actions on transport failure. There is no periodic poll. Recent request IDs suppress duplicate AppMessages and the Pebble client never retries a POST. TV Remote can independently retry its ADB shell command while reconnecting, and its success response does not establish that the foreground app acted on a key or that a launch activity actually started. Known Android package names appear as app names when TV Remote reports them.

### Android LAN compatibility

The [official Pebble Android source at `9a1c137`](https://github.com/coredevices/mobileapp/tree/9a1c1374e5f565277da4ce2bc25550b96c10acb4) runs PebbleKit JS in a WebView with file-origin network access and a per-request permission gate. Its [network security configuration](https://github.com/coredevices/mobileapp/blob/9a1c1374e5f565277da4ce2bc25550b96c10acb4/androidApp/src/main/res/xml/network_security_config.xml) permits cleartext. Pebble's [permission documentation](https://developer.repebble.com/guides/plugins/preview/#permissions) covers watchapp PKJS. This is source-level evidence. A successful test in an Android browser or the SDK emulator does not verify the installed Android companion.

Use the current official Pebble Android app. Android versions that gate local networking may also require the OS-level LAN permission for Pebble if offered by that build. A GrapheneOS install also needs Android network access enabled for Pebble. Actual GrapheneOS behavior has not been tested. If the companion reports a permission or cleartext block despite valid settings, confirm the companion version and test with Developer Connection logs. Use a companion release that supports LAN HTTP, or consider a trusted LAN-only HTTPS endpoint with a certificate the companion accepts if deployment needs it. Keep Android's security protections enabled.

TV Remote's HTTP port accepts unauthenticated control requests. Keep it on your trusted LAN and avoid router port forwards, public ingress, or unrestricted proxies. TV Remote authentication is a worthwhile **separate upstream enhancement** for shared networks. A per-install token can reduce casual misuse, but over HTTP it remains visible to anyone able to observe the connection. Upstream would need to consider HTTPS or network isolation and the impact on existing web clients.

## Testing

### Emulator

Run the bundled fixture on a private IPv4 address of your development machine, using a free port.

```sh
python3 tests/mock_tv_remote.py --bind YOUR_PRIVATE_IPV4 --port 18081
pebble install --emulator emery
pebble emu-app-config --emulator emery
```

Enter the fixture address and port in the settings window. Use the emulator's buttons or run `pebble emu-button --emulator emery click select`. For a long press, add `--duration 650`. In the fixture output check each HTTP request and confirm there is exactly one POST per accepted action, including long presses. Try fixture modes `--mode adb`, `asleep`, `invalid`, and `slow`. Stop the fixture to test an unreachable server. Override the fixture port and change the watchapp settings to match. Use `pebble emu-bt-connection --emulator emery --connected no` and then `yes` to simulate reattachment.

### Physical acceptance on Pebble Time 2

| Test | Expected outcome |
| --- | --- |
| Kodi, Netflix, and YouTube, each with a video playing | Tap SELECT twice with a pause between presses. Playback pauses and resumes on the Shield. Confirm audio output and phone playback are unaffected except for the intended Shield controls. |
| Volume and mute with the normal TV/soundbar setup | UP/DOWN change volume as routed by Shield. Holding DOWN toggles mute once. HDMI-CEC and passthrough can change which device handles volume. |
| Android TV Home and Settings | Navigate vertically and horizontally, press OK, then test TV Back/Home. Repeat using touch, then with touch disabled. |
| Shortcuts | Hide and reorder a shortcut, reopen the list, and launch Kodi, Netflix and YouTube. Check the reported foreground app where available. |
| Shield asleep, TV Remote stopped, or Wi-Fi unavailable | Expect display-off or a clear reachability/error state. Repeat after restoring access. |
| Bluetooth disconnected and reconnected | Expect phone-disconnected feedback. Reconnect and verify that a new press works without replaying older presses. |
| Alternative TV Remote port | Point settings at the configured HTTP port and confirm the startup probe and a media command. |

### Results and release

See [TESTING.md](TESTING.md) for what was verified with the SDK emulator and what requires the physical Shield, watch, and phone. For Appstore submission, use the compiled PBW, the existing UUID in `package.json`, and this description: “Control playback, volume, navigation and apps on an Nvidia Shield running TV Remote. Requires Android and a trusted home network.” Include an Emery screen capture and set the listing category appropriate to remote controls. [Pebble Appstore publishing guide](https://developer.repebble.com/guides/appstore-publishing/)

Roadmap: record real-device compatibility across players and audio paths, validate the official companion on GrapheneOS, and evaluate TV Remote’s optional upstream authentication. Consider a sleep control only if testing shows a reliable command with a deliberate confirmation.

Nvidia Shield and Pebble are named for compatibility. This project is independent of Nvidia, Core Devices, and TV Remote.

## License

The original code in this revision is licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).

**Earlier versions:** The initial commit (`bd96120`) used MIT. Tags `v0.1.0` and `v0.1.1` contain a GPLv3 license file but name MIT in the README and package metadata. In `v0.2.0` the license file and package metadata agree on GPLv3 only. The [original MIT notice](docs/historical-MIT.txt) is preserved for those earlier copies. Rights already granted under MIT remain in effect.

The Pebble SDK JavaScript module `_pkjs_shared_additions.js` bundled in the watch package (Copyright 2024 Google LLC) is licensed separately under [Apache-2.0](docs/Apache-2.0.txt). Keep this notice and the Apache license with the package.
