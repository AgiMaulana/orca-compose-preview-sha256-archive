# Publishing and releases

## Distribution

Commit the plugin files to a public GitHub repository with `orca-plugin.json` at its root. Follow the [Orca publishing guide](https://orca.dev/docs/plugins/publish) to validate, tag the release and add the `orca-plugin` topic, or generate a pinned entry for a private catalog with `orca plugin release-entry .`.

## Automated releases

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
