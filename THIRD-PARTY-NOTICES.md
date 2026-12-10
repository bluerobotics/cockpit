# Third-party software

Cockpit includes software developed by third parties. The following notices apply to components
distributed with Cockpit. They are not relicensed under either arm of Cockpit's dual-license offer (see
[LICENSE.md](LICENSE.md)); each one stays under the license named below.

"Standalone" is the Electron desktop application. "Lite" is the browser build, also shipped as the BlueOS
extension. The hosted web demo is the Lite build deployed from `master`, plus an ArduSub simulator served
under `/sitl` that neither release carries. Components that only run on a developer machine (build tooling,
test runners, linters) are not listed here, since neither build distributes them, though the policy gate
described under [The rest of the npm tree](#the-rest-of-the-npm-tree) still checks their licenses.

This file is distributed with both builds and readable inside the running application, under
"Third-party software" in the About dialog. Standalone additionally carries it as a file in the
application's resources.

## Contents

- [Overview](#overview)
- [Bundled binaries](#bundled-binaries) — FFmpeg, Piper, go2rtc, SDL
- [Source code for the GPL components](#source-code-for-the-gpl-components)
- [Application runtime](#application-runtime) — Electron, native modules, WebAssembly
- [Fonts and icons](#fonts-and-icons)
- [Libraries with additional terms](#libraries-with-additional-terms)
- [Permissive npm libraries](#permissive-npm-libraries)
- [Map tile services](#map-tile-services) — and terrain, bathymetry and tide data
- [The rest of the npm tree](#the-rest-of-the-npm-tree)

---

## Overview

| Component | Version | License | Distributed with Cockpit | Source |
| --- | --- | --- | --- | --- |
| FFmpeg (Windows, Linux) | 7.1 (`n7.1-214-g71889a8437`, `gpl` variant) | GPL-3.0-or-later | Standalone | [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) |
| FFmpeg (macOS) | 7.1.5, compiled by `scripts/build-ffmpeg-macos.js` without `--enable-gpl` | LGPL-2.1-or-later | Standalone | [FFmpeg](https://ffmpeg.org/releases/ffmpeg-7.1.5.tar.xz) |
| Piper runtime (Windows, Linux, macOS x64) | 2023.11.14-2 | MIT, distributed as a GPL-3.0-or-later binary because it links espeak-ng | Standalone | [rhasspy/piper](https://github.com/rhasspy/piper) |
| Piper runtime (macOS arm64) | v1.6.0, compiled by `yarn build:piper` | GPL-3.0 | Standalone | [OHF-Voice/piper1-gpl](https://github.com/OHF-Voice/piper1-gpl) |
| espeak-ng (inside the Piper runtime, with `espeak-ng-data`) | as shipped/built with Piper above | GPL-3.0-or-later | Standalone | [espeak-ng/espeak-ng](https://github.com/espeak-ng/espeak-ng) |
| ONNX Runtime (inside the Piper runtime) | as shipped/built with Piper above | MIT | Standalone | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) |
| Piper voice model `en_US-amy-low` | from `main` of the voices repository | MIT, as declared by the voices repository | Standalone | [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) |
| go2rtc | 1.9.14 | MIT | Standalone | [AlexxIT/go2rtc](https://github.com/AlexxIT/go2rtc) |
| SDL2 (native library loaded by the joystick bindings) | 2.32.8 | Zlib | Standalone | [libsdl-org/SDL](https://github.com/libsdl-org/SDL), built by [kmamal/build-sdl](https://github.com/kmamal/build-sdl) |
| `@kmamal/sdl` (Blue Robotics fork of node-sdl) | 0.11.13-rawaxis.1 | MIT (upstream notice preserved) | Standalone | [rafaellehmkuhl/node-sdl](https://github.com/rafaellehmkuhl/node-sdl), forked from [kmamal/node-sdl](https://github.com/kmamal/node-sdl) |
| ArduSub SITL, compiled to WebAssembly | the ArduPilot commit pinned as `ARDUPILOT_SHA` in `.github/workflows/ci.yml` | GPL-3.0-or-later | Hosted web demo only, under `/sitl` | [ArduPilot/ardupilot](https://github.com/ArduPilot/ardupilot) |
| Electron (with Chromium, Node.js and V8) | 44.11.6 | MIT, plus the licenses in `LICENSES.chromium.html` | Standalone | [electron/electron](https://github.com/electron/electron) |
| `serialport`, `@serialport/bindings-cpp` | 13.x, 13.0.0 | MIT | Standalone | [serialport/node-serialport](https://github.com/serialport/node-serialport) |
| Font Awesome Free icons | 6.7.2 | CC-BY-4.0 (icon artwork) AND MIT (code) | Standalone, Lite | [FortAwesome/Font-Awesome](https://github.com/FortAwesome/Font-Awesome) |
| Material Design Icons webfont | 7.4.47 | Apache-2.0 (icons, fonts) AND MIT (code) | Standalone, Lite | [Templarian/MaterialDesign-Webfont](https://github.com/Templarian/MaterialDesign-Webfont) |
| gpu-icons-search (word-suggestion model for the icon search, weights included) | 0.2.0 | MIT | Standalone, Lite | [antfu/gpu-icons-search](https://github.com/antfu/gpu-icons-search) |
| Leaflet | 1.9.3 | BSD-2-Clause | Standalone, Lite | [Leaflet/Leaflet](https://github.com/Leaflet/Leaflet) |
| leaflet-edgebuffer | 1.0.7 | MIT | Standalone, Lite | [TolonUK/Leaflet.EdgeBuffer](https://github.com/TolonUK/Leaflet.EdgeBuffer) |
| MarchingSquaresJS (via `@turf/turf`) | 1.3.3 | AGPL-3.0, with an additional permission for unmodified versions | Neither build; tree-shaken out of the bundle | [RaumZeit/MarchingSquares.js](https://github.com/RaumZeit/MarchingSquares.js) |
| `jsts`, `@turf/jsts` (via `@turf/turf`) | 2.7.1, 2.7.2 | EDL-1.0 OR EPL-1.0 | Standalone, Lite | [bjornharrtell/jsts](https://github.com/bjornharrtell/jsts) |
| Monaco Editor | 0.52.2 | MIT | Standalone, Lite | [microsoft/monaco-editor](https://github.com/microsoft/monaco-editor) |
| `posthog-js` | 1.253.4 | Apache-2.0 | Standalone, Lite | [PostHog/posthog-js](https://github.com/PostHog/posthog-js) |
| Roboto (self-hosted webfont, via `roboto-fontface`) | 0.10.0 | Apache-2.0 | Standalone, Lite | [googlefonts/roboto](https://github.com/googlefonts/roboto) |

Every other bundled npm package is under a permissive license; see
[Permissive npm libraries](#permissive-npm-libraries) and
[The rest of the npm tree](#the-rest-of-the-npm-tree).

Cockpit also loads map tiles from third-party services at runtime (OpenStreetMap, Esri World Imagery,
OpenSeaMap and GEBCO). No tile imagery is redistributed with Cockpit, and each layer carries its
provider's attribution on the map. See [Map tile services](#map-tile-services). The same holds for the
elevation, bathymetry and tide data mission planning reads; see
[Terrain, bathymetry and tide data](#terrain-bathymetry-and-tide-data).

---

## Bundled binaries

These are not npm packages. They are fetched or, for the macOS FFmpeg, compiled by `yarn postinstall`
(`scripts/download-ffmpeg.js`, `scripts/download-go2rtc.js`, `scripts/download-piper.js`), or compiled by
`yarn build:piper`, into
`binaries/`, and copied into the Standalone application by the `extraResources` entries in
`package.json`. They are spawned as separate processes; Cockpit does not link against them.

### FFmpeg

Cockpit ships a different FFmpeg build per platform, under different licenses because they are configured
differently.

| Platform | Build | Configuration | License |
| --- | --- | --- | --- |
| Windows, Linux | `ffmpeg-n7.1-214-g71889a8437-*-gpl-7.1` from [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) | `--enable-gpl --enable-version3` | GPL-3.0-or-later |
| macOS | 7.1.5, compiled from the release tarball by `scripts/build-ffmpeg-macos.js` | no `--enable-gpl`, no external library but zlib and Apple's frameworks | LGPL-2.1-or-later |

- Source: <https://git.ffmpeg.org/ffmpeg.git>
- Notice: FFmpeg is copyright of the FFmpeg developers. Neither build enables `--enable-nonfree`. The
  Windows and Linux builds include GPL-only components (`libx264`, `libx265`, `postproc`).

The macOS build carries its license (`COPYING.LGPLv2.1`) and a `FFMPEG-SOURCE.txt` naming the source
tarball, its checksum and the exact configure flags, both beside the binary in the application's
`ffmpeg` resources. The tarball itself, <https://ffmpeg.org/releases/ffmpeg-7.1.5.tar.xz>, is also
published next to the macOS installers on every Cockpit release.

Run `ffmpeg -version` against the copy inside a Cockpit installation to read the exact configuration of the
build you have.

### Piper

Piper is the offline speech synthesizer behind Cockpit's voice alerts. The runtime is prebuilt upstream on
every platform except macOS on Apple Silicon, which has no usable prebuilt release and compiles its own
from a different, GPL-3.0 upstream.

| Platform | Origin | License |
| --- | --- | --- |
| Windows, Linux, macOS x64 | [rhasspy/piper](https://github.com/rhasspy/piper) release `2023.11.14-2` | MIT for Piper's own code; the shipped binary links espeak-ng, so the binary as distributed is GPL-3.0-or-later |
| macOS arm64 | [OHF-Voice/piper1-gpl](https://github.com/OHF-Voice/piper1-gpl) `v1.6.0`, compiled by `yarn build:piper` | GPL-3.0 |

Notice for `rhasspy/piper`:

```
MIT License

Copyright (c) 2022 Michael Hansen
```

The runtime directory also carries these components, shipped inside or beside the Piper binary:

| Component | License | Source |
| --- | --- | --- |
| espeak-ng, with its `espeak-ng-data` phoneme data | GPL-3.0-or-later | [espeak-ng/espeak-ng](https://github.com/espeak-ng/espeak-ng) |
| piper-phonemize | MIT | [rhasspy/piper-phonemize](https://github.com/rhasspy/piper-phonemize) |
| ONNX Runtime | MIT | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) |

espeak-ng is the reason the distributed Piper binary is GPL-3.0-or-later on every platform, including the
ones where Piper's own source is MIT.

### Piper voice model `en_US-amy-low`

- Version: fetched from `main` of the voices repository.
- License: MIT, as declared by the voices repository.
- Source: <https://huggingface.co/rhasspy/piper-voices>, path `en/en_US/amy/low/`.

### go2rtc

- Version: 1.9.14
- License: MIT
- Source: <https://github.com/AlexxIT/go2rtc>
- Notice:

```
MIT License

Copyright (c) 2022 Alexey Khit
```

### SDL2

SDL2 is a native shared library, distributed alongside the `sdl.node` addon inside the `@kmamal/sdl`
package (see [Application runtime](#application-runtime)). It is a separate work from the Node.js
bindings that load it, and has its own license.

- Version: 2.32.8
- License: Zlib
- Source: <https://github.com/libsdl-org/SDL>. The binaries are produced by
  [kmamal/build-sdl](https://github.com/kmamal/build-sdl) (build scripts, MIT) and published as release
  assets there.
- Notice:

```
Copyright (C) 1997-2025 Sam Lantinga <slouken@libsdl.org>

This software is provided 'as-is', without any express or implied
warranty. In no event will the authors be held liable for any damages
arising from the use of this software.

Permission is granted to anyone to use this software for any purpose,
including commercial applications, and to alter it and redistribute it
freely, subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not
   claim that you wrote the original software. If you use this software
   in a product, an acknowledgment in the product documentation would be
   appreciated but is not required.
2. Altered source versions must be plainly marked as such, and must not be
   misrepresented as being the original software.
3. This notice may not be removed or altered from any source distribution.
```

---

## Source code for the GPL components

The Standalone application distributes binaries under the GPL, which obliges Blue Robotics to convey their
corresponding source or to give directions to it. This section gives those directions. It covers FFmpeg on Windows and
Linux, the Piper runtime, and the espeak-ng inside Piper, plus the ArduSub SITL that only the hosted web demo
serves; go2rtc (MIT) and SDL2 (Zlib) carry no such obligation. The LGPL FFmpeg on macOS carries its own
source directions, described under [FFmpeg](#ffmpeg).

Blue Robotics distributes all of these unmodified, so the corresponding source is the pristine upstream
release in each case:

| Binary | License | Corresponding source |
| --- | --- | --- |
| FFmpeg (Windows, Linux) | GPL-3.0-or-later | Commit `71889a8437` of <https://git.ffmpeg.org/ffmpeg.git>, tagged `n7.1-214-g71889a8437`, with the build recipe at [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) |
| Piper runtime (Windows, Linux, macOS x64) | GPL-3.0-or-later as distributed | Release `2023.11.14-2` of <https://github.com/rhasspy/piper> |
| Piper runtime (macOS arm64) | GPL-3.0 | Tag `v1.6.0` of <https://github.com/OHF-Voice/piper1-gpl>, built by `scripts/build-piper-macos-arm64.js` in this repository |
| ArduSub SITL (hosted web demo) | GPL-3.0-or-later | The <https://github.com/ArduPilot/ardupilot> commit named in `/sitl/NOTICE.txt` beside the binary, which the `build-ardusub-wasm` job in `.github/workflows/ci.yml` writes from `ARDUPILOT_SHA` |
| espeak-ng (inside every Piper runtime) | GPL-3.0-or-later | <https://github.com/espeak-ng/espeak-ng>, at the revision the Piper release above vendors |

None of this changes the licensing of Cockpit itself. These binaries run as separate programs (spawned
processes, or a web worker for the ArduSub SITL) and Cockpit does not link against them, so they are
aggregated with Cockpit rather than combined into it.

---

## Application runtime

### Electron, with Chromium, Node.js and V8

- Version: 44.11.6
- License: MIT for Electron itself. Chromium, Node.js, V8 and their dependencies keep their own licenses,
  collected upstream in `LICENSES.chromium.html`.
- Source: <https://github.com/electron/electron>
- Notice:

```
Copyright (c) Electron contributors
Copyright (c) 2013-2020 GitHub Inc.
```

Both files travel with every Standalone build, in a place that depends on the platform. On Windows and Linux
electron-builder leaves them beside the executable, renaming Electron's `LICENSE` to `LICENSE.electron.txt`;
on macOS the packaged artifact is the `.app` alone, so the `build.mac.extraResources` entries in
`package.json` copy both into its resources instead.
`LICENSES.chromium.html` is Electron's own notice file for Chromium and its dependencies, and ships as-is;
Cockpit does not enumerate those dependencies here.

### `@kmamal/sdl` — Blue Robotics fork of node-sdl

Cockpit reads joysticks through a Blue Robotics fork of node-sdl, pinned to a commit rather than to a
registry version, because it adds raw-axis support that upstream does not have.

- Version: 0.11.13-rawaxis.1, from `github:rafaellehmkuhl/node-sdl#dd1b97aa75bb84a2c899be40b0c48fcb135a4f88`
- Upstream: [kmamal/node-sdl](https://github.com/kmamal/node-sdl), MIT
- License: MIT. The fork preserves upstream's `LICENSE` file and its copyright line verbatim, and keeps
  `"license": "MIT"` in `package.json`.
- Notice:

```
Copyright (c) 2021 Konstantin M
```

The package's `install` script downloads a prebuilt `sdl.node` plus the SDL2 shared library from the
fork's own GitHub releases. Both are distributed with the Standalone application. The SDL2 library itself
is covered under [Bundled binaries](#bundled-binaries).

### Rust crates inside `mavlink2rest-wasm`

`mavlink2rest-wasm` is developed by Blue Robotics and is not third-party software, but the WebAssembly
binary it ships statically links third-party Rust crates, which are. They are identified from the build
paths recorded in the blob:

| Crate | Version | License |
| --- | --- | --- |
| `mavlink` (rust-mavlink, `ardupilotmega` dialect) | 0.16.1 | MIT OR Apache-2.0 |
| `wasm-bindgen` | 0.2.100 | MIT OR Apache-2.0 |
| `js-sys` | 0.3.77 | MIT OR Apache-2.0 |
| `serde` | 1.0.219 | MIT OR Apache-2.0 |
| `serde_json` | 1.0.140 | MIT OR Apache-2.0 |
| `json5` | 0.4.1 | ISC |
| `pest` | 2.8.0 | MIT OR Apache-2.0 |
| `ucd-trie` | 0.1.7 | MIT OR Apache-2.0 |
| `bytes` | 1.10.1 | MIT |
| `once_cell` | 1.21.3 | MIT OR Apache-2.0 |
| `crc-any` | 2.5.0 | MIT |

### `serialport` and `@serialport/bindings-cpp`

- Versions: `serialport` 13.x, `@serialport/bindings-cpp` 13.0.0
- License: MIT
- Source: <https://github.com/serialport/node-serialport>
- Distributed with Standalone as a native addon, for serial GNSS receivers and serial MAVLink links.

---

## Fonts and icons

Icon and font licensing is deliberately split out from library licensing here, because for these packages
the artwork and the code that draws it are under different terms.

### Font Awesome Free 6.7.2

Cockpit imports the SVG icon packages (`@fortawesome/free-solid-svg-icons`,
`@fortawesome/free-regular-svg-icons`) and the Vue integration, so the icon artwork and the integration
code both ship. Cockpit does not use Font Awesome's webfonts.

- Icon artwork: **CC-BY-4.0**, which requires attribution to Font Awesome when the icons are redistributed.
- Code (`@fortawesome/fontawesome-svg-core`, `@fortawesome/vue-fontawesome`, and the JS in the icon
  packages): MIT.
- Webfont files: none ship. The `Fonts: SIL OFL 1.1` line in the notice below is Font Awesome's standard
  wording; the SVG icon packages Cockpit installs carry no font files at all.
- Source: <https://github.com/FortAwesome/Font-Awesome>
- Notice:

```
Font Awesome Free 6.7.2 by @fontawesome - https://fontawesome.com
Copyright 2024 Fonticons, Inc.
Icons: CC BY 4.0 License (https://creativecommons.org/licenses/by/4.0/)
Fonts: SIL OFL 1.1 License (https://scripts.sil.org/OFL)
Code: MIT License (https://opensource.org/licenses/MIT)
```

### Material Design Icons webfont 7.4.47

`@mdi/font` is Cockpit's primary icon set; its CSS and webfont files are bundled by
`src/plugins/vuetify.ts`. The package's `LICENSE` is the "Pictogrammers Free License", which resolves to
Apache-2.0 for the icons and the fonts, and MIT for everything else.

- License: Apache-2.0 (icons and fonts) AND MIT (code)
- Source: <https://github.com/Templarian/MaterialDesign-Webfont>, artwork from
  <https://pictogrammers.com/>

`src/assets/mdi-icon-aliases.json` holds the icon aliases (alternative names) from the `meta.json` of
`@mdi/svg` 7.4.47 (Apache-2.0), used by the icon search.

### Roboto

Roboto is bundled and self-hosted. `src/main.ts` imports the webfont CSS from the `roboto-fontface`
package (0.10.0), so the font files are served from the application itself and neither build contacts
`fonts.googleapis.com`.

- License: Apache-2.0
- Source: <https://github.com/googlefonts/roboto>, packaged by
  [choffmeister/roboto-fontface-bower](https://github.com/choffmeister/roboto-fontface-bower)
- Notice: the package's `LICENSE` is the Apache License 2.0, which asks that the notice travel with the
  redistributed files. This entry is that notice.

---

## Libraries with additional terms

These are npm packages, so the policy gate covers them too, but each one carries copyleft or
attribution terms worth naming explicitly.

### MarchingSquaresJS 1.3.3 — AGPL-3.0 with an additional permission

Reached indirectly: `@turf/turf` → `@turf/isobands` and `@turf/isolines` → `marchingsquares`. Cockpit does
not call the isoband or isoline functions, and the package is tree-shaken out of the renderer bundle, so
neither build distributes it. It is listed because the policy gate flags its license.

Its license grants an additional permission under AGPL-3.0 section 7 covering exactly this use: third
parties, commercial ones included, may distribute, include or link against **unmodified** versions without
that alone bringing the third-party project under the AGPL. Modifications to MarchingSquaresJS itself must
be published. Cockpit uses it unmodified and does not modify it.

- Source: <https://github.com/RaumZeit/MarchingSquares.js>
- Notice:

```
MarchingSquaresJS
Copyright (c) 2015, 2015 Ronny Lorenz <ronny@tbi.univie.ac.at>

As additional permission under GNU Affero General Public License version 3
section 7, third-party projects (personal or commercial) may distribute,
include, or link against UNMODIFIED VERSIONS of MarchingSquaresJS without the
requirement that said third-party project for that reason alone becomes
subject to any requirement of the GNU Affero General Public License version 3.
Any modifications to MarchingSquaresJS, however, must be shared with the public
and made available.
```

### `jsts` 2.7.1 and `@turf/jsts` 2.7.2 — EDL-1.0 OR EPL-1.0

Reached through `@turf/turf`. The dual offer includes EDL-1.0, the Eclipse Distribution License, which is
a BSD-3-Clause-equivalent permissive license.

- Source: <https://github.com/bjornharrtell/jsts>

### `posthog-js` — Apache-2.0

The npm `license` field reads `SEE LICENSE IN LICENSE`; the package's `LICENSE` file is the Apache
License 2.0.

- Notice: `Copyright 2020 Posthog / Hiberly, Inc.` and `Copyright 2015 Mixpanel, Inc.`
- Source: <https://github.com/PostHog/posthog-js>

### `splaytree-ts` 1.0.2 — BSD-3-Clause

The npm `license` field reads `BDS-3-Clause`, which is not a valid SPDX identifier. The package's
`LICENSE` file is the BSD 3-Clause License, `Copyright (c) 2022, Luiz Felipe Machado Barboza`.

---

## Permissive npm libraries

The remaining bundled npm packages are under MIT, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD, Apache-2.0,
CC0-1.0, Unlicense or BlueOak-1.0.0. Their notices are the license files inside each package. Standalone
carries those of the few packages its main process loads from `node_modules`, such as `serialport` and
`@kmamal/sdl`; everything else reaches both builds compiled into the interface bundle, which carries only
the notices reproduced in this file. The larger ones worth naming:

| Component | Version | License | Notice |
| --- | --- | --- | --- |
| Vue | 3.x | MIT | Copyright (c) 2018-present, Yuxi (Evan) You |
| Vuetify | 3.7.0 | MIT | Copyright (c) 2016-present Vuetify LLC |
| Leaflet | 1.9.3 | BSD-2-Clause | Copyright (c) 2010-2022, Vladimir Agafonkin; Copyright (c) 2010-2011, CloudMade |
| leaflet-edgebuffer | 1.0.7 | MIT | Copyright (c) 2015-2017, 2025 Alex Paterson |
| Monaco Editor | 0.52.2 | MIT | Copyright (c) 2016 - present Microsoft Corporation |
| three.js | 0.187.0 | MIT | Copyright © 2010-2026 three.js authors |
| Turf.js | 7.2.0 | MIT | Copyright (c) TurfJS |
| Pinia | 2.x | MIT | Copyright (c) 2019-present Eduardo San Martin Morote |
| math.js | 13.x | Apache-2.0 | Copyright (C) 2013-2024 Jos de Jong |
| Sentry SDK (`@sentry/vue`) | 8.x | MIT | Copyright (c) 2019 Sentry |
| Workbox (service worker generated by `vite-plugin-pwa`) | 7.3.0 | MIT | Copyright 2018 Google LLC |

---

## Map tile services

Cockpit fetches map tiles from third-party services at runtime and does not redistribute any imagery. Tile
URLs and attributions are defined in `src/composables/map/useMapTileLayers.ts`.

| Service | Attribution shown on the map | Terms |
| --- | --- | --- |
| OpenStreetMap | © OpenStreetMap | Map data under ODbL; tile usage under the [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/) |
| Esri World Imagery | © Esri World Imagery | Esri's terms of use for ArcGIS Online basemaps |
| OpenSeaMap seamarks | © OpenSeaMap contributors | ODbL |
| GEBCO, via the OpenSeaMap GeoServer | © GEBCO, OpenSeaMap | GEBCO's terms for its bathymetric grid |

### Terrain, bathymetry and tide data

Mission planning reads elevation, bathymetry and tide predictions from third-party services at runtime
(Tilezen Terrain Tiles, Copernicus DEM, GEBCO, NOAA NCEI, EMODnet, AusSeaBed, GMRT, CHS NONNA and
openwaters.io) and mapped water from OpenStreetMap through Overpass. None of this data is redistributed
with Cockpit. The credit each source's license requires is shown with the data, under "Terrain data
credits" in the terrain panel and "Tide data credit" in the tide panel, and is defined in `src/libs/terrain/sources.ts`,
`src/libs/terrain/bathymetry.ts` and `src/libs/terrain/water-level.ts`.

---

## The rest of the npm tree

The tables above name the components whose terms go beyond a permissive notice. The rest of the resolved
dependency tree is machine-checked rather than maintained by hand:

```bash
yarn licenses:check    # policy gate, also run in CI
```

It compares the tree yarn resolves from `yarn.lock` against the policy in `scripts/license-policy.json`
and flags every package whose license is neither on the allowlist nor already recorded. Any flagged
package fails the check, build tooling included, because Vite bundles the interface's packages out of
`devDependencies` and so the production tree says nothing about what reaches a user. Adding a dependency
under a copyleft, custom or unrecognized license therefore fails CI until the decision is recorded, with
the reason it is acceptable. Where a recorded decision rests on the package's own license file — correcting the npm metadata,
or relying on a permission written into the license text — it is pinned to the version that file was read
at, so upgrading the package re-asks the question. See
[`scripts/license-policy.json`](scripts/license-policy.json) for the current policy.
