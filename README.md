# Compose Preview for Orca

Browse and render Jetpack Compose `@Preview` functions in a local Android workspace using the Android CLI. Rendering runs on the host without an emulator.

[View Compose Preview on the Orca plugin directory](https://orca.dev/plugins/agimaulana/orca-compose-preview)

![Compose Preview showing Kotlin source and rendered previews in Orca](docs/screenshot/compose-preview.jpeg)

## Requirements

- Orca 1.4.291 or newer.
- The [Android CLI](https://developer.android.com/tools/agents/android-cli) **1.1.16717390 or newer**, installed separately. This version introduced `android preview list` and `android preview render` ([release notes](https://developer.android.com/tools/agents/android-cli/release-notes)).
- A working Android SDK and JDK for the project. The local Gradle workspace must build successfully.

## Install Android CLI

Follow the [official Android CLI download guide](https://developer.android.com/tools/agents/android-cli/download) for your platform. For example, on macOS with Homebrew

```bash
brew tap android/tap
brew install android-cli
```

On Linux x86-64, install for the current user with

```bash
curl -fsSL https://dl.google.com/android/cli/latest/linux_x86_64/install.sh | bash
```

On Windows, use

```powershell
winget install --id Google.AndroidCLI
```

If you already have Android CLI, run `android update` to update it. Verify the version and preview commands

```bash
android --version
android preview list --help
android preview render --help
```

## Install the plugin

Open the [Compose Preview plugin listing](https://orca.dev/plugins/agimaulana/orca-compose-preview) to install it in Orca. Open your local Android workspace and select **Compose Preview** in the right sidebar.

For local development, run `orca plugin validate .` from this directory. In Orca, open **Settings → Plugins → ⋯ → Development folders…** and add this directory. Review and approve the trusted worker permissions.

If Orca cannot find `android`, set **Android CLI executable** in the plugin settings to its absolute path. The worker checks common Android SDK locations and then the system `PATH`. Orca must be able to run the project's Gradle build.

## JDK and build configuration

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

## Contributing

See the [publishing and release guide](docs/releasing.md) for maintainer instructions.
