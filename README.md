# BitCraft Prospecting Overlay

An unofficial, read-only desktop companion for BitCraft Online. Display an
estimated prospecting search area or final target directly over your in-game
minimap using the public BitCraftSync relay.

## Download

[Download the latest release](../../releases/latest)

| Platform | Package | Status |
| --- | --- | --- |
| Windows x64 | Portable `.exe` | Primary target |
| macOS Intel / Apple Silicon | `.dmg` | Experimental |
| Linux x64 (X11) | `.AppImage` | Experimental |

Packaged apps include their own runtime: no separate Node.js, TypeScript or npm
installation is required. Initial releases are unsigned on Windows and ad-hoc
signed, not notarized, on macOS; OS warnings may appear. Verify the SHA-256
checksum and only run software you trust. Native Wayland does not support
reliable absolute overlay positioning; use an X11 session or XWayland
(`--ozone-platform=x11` with an X server available). Exclusive fullscreen and
some desktop compositors can prevent always-on-top overlays.

## Features

- Transparent, click-through minimap overlay; no game process integration.
- Live character and prospecting tracking via read-only, filtered public data.
- 10-small-hex-radius search circles; final-step crosshair and off-map arrows.
- Smooth movement interpolation, independent marker colors and six zoom presets.
- Mouse-based positioning and resizing while calibration guides are enabled.
- Local saved settings, offline demo mode and a visibility hotkey.

## Getting started

1. Start the app and run BitCraft in **windowed or borderless windowed mode**.
2. In the controller, click **Demo** to test the overlay. Use the arrow buttons
   and **Next step** to test movement and the final-step crosshair.
3. **Show calibration guides** is enabled on first launch. Drag the overlay over the minimap and
   drag any edge or corner to resize it; alternatively use the numeric bounds.
4. Under **Map calibration**, match **World units across minimap** to the
   game's minimap zoom. Hover over the label for the scroll mapping: 500 is
   fully zoomed in, and each scroll out adds 500 units (up to 3000). Keep the minimap
   north-up and fixed at the same zoom. Select colors and flip the vertical
   axis if required.
5. Enter your exact character name and press **Connect**. Leave the region
   blank for automatic lookup, or enter it to disambiguate matching names.
6. Perform a fresh prospecting action. The initial snapshot might be stale
   and intentionally doesn't display a target until a fresh clue arrives.
7. Validate the marker against the in-game clues. Turn off calibration guides
   to restore click-through behavior, then minimize the controller.

Press **Ctrl+Shift+O** (Command+Shift+O on macOS) to toggle visibility. The
hotkey controls the overlay only; it does not send game inputs.

The search circle is a circular approximation with a radius of about 57.735
world units (ten small-hex center spacings), not an exact hex-grid boundary.
Position reports are interpolated for 80–250 ms without extrapolation.
New clues appear immediately. Relay delays, moving when a reading is captured,
or incorrect minimap calibration can affect the estimate. Reconnect after
region changes or dropped connections.

## Privacy and game compatibility

The app is unaffiliated with Clockwork Labs and BitCraftSync. It queries the
public BitCraftSync service for the character name and region, and subscribes
only to matching public `prospecting_state` and `mobile_entity_state` rows.
No game credentials, game files, private tables, game memory, reducers or
automated gameplay inputs are used. Settings are stored in the app's local
user-data directory; no analytics are included. Confirm the game developer
permits this overlay before using it in-game.

## Development

Install Node.js 24 and Git. Clone the repository, then run:

```sh
npm ci
npm start
npm test
```

The start script bundles the TypeScript backend with esbuild. Electron's
utility process runs the bundled JavaScript using Electron's own Node runtime.
The original CLI is available for diagnostics:

```sh
npm run demo
npm run cli -- --character "Your Character"
npm run self-test
```

The last command tests the bundled backend with synthetic data and does not
contact the relay. The unit tests cover wire parsing, geometry, tracking,
interpolation, calibration, colors and drag calculations.

### Build executables

Build on the target operating system with Node.js 24 installed:

```sh
npm ci
npm test
npm run dist:win     # Windows x64 portable EXE
npm run dist:mac     # macOS Intel and Apple Silicon DMGs
npm run dist:linux   # Linux x64 AppImage
```

Run only the command matching your platform. Outputs are in `dist/`.
`npm run pack:dir` creates an unpacked app for testing. The packaged executable
also accepts `--backend-self-test` to validate its bundled runtime offline.

### Publish on GitHub

The repository contains source only; don't commit `node_modules`, `build` or
`dist`. Set the desired author/license attribution and verify all platform
builds before publishing. Pushing a tag matching the version in package.json
starts the release workflow:

```sh
git tag v0.1.6
git push origin v0.1.6
```

GitHub Actions builds all four platform/architecture combinations, runs tests
and creates a **draft** release with the binary assets and SHA-256 checksums.
Review and test the artifacts, then publish the draft from GitHub's Releases
page. GitHub also creates source archives automatically. Manual workflow
runs build artifacts without creating a release unless run against a version tag.

## Source layout

- `src/` — TypeScript relay client, protocol and geometry.
- `desktop/` — Electron main process, utility-process launcher and calibration.
- `ui/` — settings controller and overlay canvas.
- `assets/` — original app icon.
- `test/` — automated tests.
- `.github/workflows/release.yml` — native-platform build and release automation.

## References

- [BitCraftPublic](https://github.com/clockworklabs/BitCraftPublic)
- [BitCraftSync relay subscription documentation](https://relay.bitcraftsync.app/tutorial/subscribe.html)
- [Electron utility processes](https://www.electronjs.org/docs/latest/api/utility-process)

## License

MIT — see [LICENSE](LICENSE). The game, game trademarks and third-party
services remain the property of their respective owners. This project does not
include official game artwork or game client assets.
