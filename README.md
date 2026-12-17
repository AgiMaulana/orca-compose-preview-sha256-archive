# Compose Preview for Orca

Browse and render Jetpack Compose `@Preview` functions in a local Android workspace using the Android CLI. Rendering runs on the host without an emulator.

## Install locally

Requirements: Orca 1.4.259 or newer, a working Android SDK and JDK for the project, and the `android` CLI with `preview list` and `preview render` support. The project must build from its Gradle workspace.

1. Run `orca plugin validate .` from this directory.
2. In Orca, open **Settings → Plugins → ⋯ → Development folders…** and add this directory. Review and approve the trusted worker permissions.
3. Open your Android workspace and select **Compose Preview** in the right sidebar.

If Orca cannot find `android`, set **Android CLI executable** in the plugin settings to its absolute path. The worker also checks the usual Android SDK locations. Orca must be able to run the project's Gradle build.

The worker selects a JDK using the optional **Android Preview JDK home** setting, then project Gradle or Android Studio settings and version files. Without a project selection it looks for an installed JDK 21 and other compatible JDKs. The selected `JAVA_HOME` and `PATH` are passed to Android CLI and its Gradle subprocesses.

For projects with product flavors, the worker retries with `devDebug` or the first available debug variant when `debug` is missing. Set **Android build variant** to choose a specific variant, such as `stagingDebug`.

## Use

- Expand a file in the Compose Preview sidebar by clicking or right-clicking it. Select **Start** next to a function to build and display its PNG. **Open** opens the file in Orca.
- Open a Kotlin file to see **Start** beside each preview annotation in the Compose Preview editor. Edit directly in this view and save before rendering. The editor view toggle also provides Orca's **Source** view.
- **Refresh** rescans saved files. Rendering can take several minutes on the first build; **Cancel** stops the CLI process. Multiple generated PNGs are displayed when the renderer produces them.

The plugin recognizes `androidx.compose.ui.tooling.preview.Preview` imports, aliases and fully qualified annotations. It groups repeated annotations on the same function. It infers Gradle targets from `settings.gradle[.kts]` and `build.gradle[.kts]` directory locations. Custom Gradle project directory mappings and previews defined only through custom multipreview annotations may require additional support.

The plugin registers its editor as the default for `.kt` files. Orca's plugin API provides sidebar panels and custom editors, including a Source view toggle, but does not provide native file explorer context menus or Source editor decorations. The plugin sidebar and editor provide those interactions. The editor identifies saved files by content. If two files have identical content, select the file in the sidebar instead. Remote workspaces are not supported.

## Distribution

Commit the plugin files to a public GitHub repository with `orca-plugin.json` at its root. Follow the [Orca publishing guide](https://orca.dev/docs/plugins/publish) to validate, tag the release and add the `orca-plugin` topic, or generate a pinned entry for a private catalog with `orca plugin release-entry .`.
