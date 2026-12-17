# Compose Preview for Orca

Browse and render Jetpack Compose `@Preview` functions in a local Android workspace using the Android CLI. Rendering runs on the host without an emulator.

## Install locally

Requirements: Orca 1.4.291 or newer, a working Android SDK and JDK for the project, and the `android` CLI with `preview list` and `preview render` support. The project must build from its Gradle workspace.

1. Run `orca plugin validate .` from this directory.
2. In Orca, open **Settings → Plugins → ⋯ → Development folders…** and add this directory. Review and approve the trusted worker permissions.
3. Open your Android workspace and select **Compose Preview** in the right sidebar.

If Orca cannot find `android`, set **Android CLI executable** in the plugin settings to its absolute path. The worker also checks the usual Android SDK locations. Orca must be able to run the project's Gradle build.

The worker selects a JDK using the optional **Android Preview JDK home** setting, then project Gradle or Android Studio settings and version files. Without a project selection it looks for an installed JDK 21 and other compatible JDKs. The selected `JAVA_HOME` and `PATH` are passed to Android CLI and its Gradle subprocesses.

For projects with product flavors, the worker retries with `devDebug` or the first available debug variant when `debug` is missing. Set **Android build variant** to choose a specific variant, such as `stagingDebug`.

## Use

- Expand a file in the Compose Preview sidebar by clicking or right-clicking it. Use the green Run icon to build a preview or **View** to open its cached PNG. **Open** opens the file in Orca.
- Open a Kotlin file and select the ▶ icon beside a preview function. It opens the cached preview when available and renders otherwise. **Preview Pane** toggles the gallery and keeps it available across file navigation. Expand a file in the sidebar to open its gallery. Run individual previews in place or use **Run all**. The upper-left × closes the pane. Edit directly in this view and save before rendering. The editor view toggle also provides Orca's **Source** view.
- **Refresh** rescans saved files. Rendering can take several minutes on the first build; **Cancel** stops the CLI process. Multiple generated PNGs are displayed when the renderer produces them.

The preview pane offers **Rerender** to rebuild even when a cached image exists. **Clear cache** in the sidebar removes cached previews for the focused workspace. Cached PNGs live in the operating system's user cache directory, outside the project. Set `ORCA_COMPOSE_PREVIEW_CACHE_DIR` to use a different directory. The cache is limited to 512 MiB and evicts entries unused for 30 days.

The cache key includes the workspace, preview, build variant, JDK and CLI settings. Source, resource and build configuration file paths, sizes and modification/change times invalidate entries when inputs change. Generated build directories and Git metadata are excluded. Changes outside the workspace, such as a replaced dependency or an updated external SDK, may require **Rerender** or **Clear cache**. **Run all** in the gallery reuses valid cached images and renders missing previews sequentially.

The plugin recognizes `androidx.compose.ui.tooling.preview.Preview` imports, aliases and fully qualified annotations. It groups repeated annotations on the same function. It infers Gradle targets from `settings.gradle[.kts]` and `build.gradle[.kts]` directory locations. Custom Gradle project directory mappings and previews defined only through custom multipreview annotations may require additional support.

The plugin registers its editor as the default for `.kt` files. Orca's plugin API provides sidebar panels and custom editors, including a Source view toggle, but does not provide native file explorer context menus or Source editor decorations. The plugin sidebar and editor provide those interactions. The editor identifies saved files by content. If two files have identical content, select the file in the sidebar instead. Remote workspaces are not supported.

## Distribution

Commit the plugin files to a public GitHub repository with `orca-plugin.json` at its root. Follow the [Orca publishing guide](https://orca.dev/docs/plugins/publish) to validate, tag the release and add the `orca-plugin` topic, or generate a pinned entry for a private catalog with `orca plugin release-entry .`.

### Automated releases

The **Release** GitHub Actions workflow runs when a `v*` tag is pushed. It checks the
tag against `orca-plugin.json`, verifies entry files and JavaScript syntax, and creates
a GitHub Release with git-cliff notes. Orca installs directly from the tagged Git
source. No compilation or uploaded binary is required.

1. Update the manifest version and commit your changes.
2. Push the commit, then create and push the matching tag.

```bash
git push origin main
git tag -a v0.1.0 -m "Compose Preview v0.1.0"
git push origin v0.1.0
```

Use the version from the manifest and your actual branch name. The workflow needs
repository permission to write releases. Add the `orca-plugin` GitHub repository
topic once for community discovery. Run `orca plugin validate .` locally for
Orca's full manifest validation before tagging.

The workflow also runs when you publish a release through the GitHub UI. It replaces
the release notes with the generated notes and attaches a full `CHANGELOG.md` as
a release asset. The repository working tree is left unchanged.

To preview notes locally, install git-cliff and run

```bash
git-cliff --current --strip header
git-cliff --output CHANGELOG.md
```

The `cliff.toml` configuration groups conventional commits and includes other
commit messages under **Other changes**.
