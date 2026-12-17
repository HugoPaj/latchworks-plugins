# Latchworks plug-ins

The official marketplace of [Latchworks](https://github.com/HugoPaj/latchworks). Latchworks
adds it by default: Help → Plug-ins in the app, `latchworks cli plugins list` on the command
line, and the `plugins` tool of its MCP server all list it. Its plug-ins are reviewed by the
Latchworks maintainers. Any other marketplace is said to be unreviewed when it is added.

| Plug-in | What it brings | Source |
|---|---|---|
| `sky130` | SkyWater SKY130: models, devices, layout rules, sign-off decks | `pdks/sky130` of Latchworks |
| `gf180mcu` | GlobalFoundries GF180MCU | `pdks/gf180mcu` of Latchworks |
| `ihp-sg13g2` | IHP SG13G2 (SiGe BiCMOS) | `pdks/ihp-sg13g2` of Latchworks |
| `xyce` | Sandia's Xyce, serial: harmonic balance and `.LIN` | `plugins/xyce` here, the program from Latchworks' `addons-v1` release |

The three PDKs ship with Latchworks too, as bundled plug-ins. Installing one from here
replaces the bundled copy, which is how a PDK is updated between Latchworks releases.

## Files

- `marketplace.json`: what Latchworks reads (`latchworks.marketplace/0`). It is generated:
  never edit it by hand.
- `sources.json`: where each plug-in comes from. This is the file you edit.
  - A Latchworks PDK is a folder of the Latchworks repository at a commit.
  - Any other plug-in is a folder under `plugins/`.
- `plugins/<id>/latchworks-plugin.json`: a plug-in kept in this repository. Its binaries are
  release archives pinned by SHA-256 and size (`archives`).
- `scripts/pin.mjs` writes `marketplace.json` from `sources.json`.
  - It fetches each plug-in at its pin and reads its manifest.
  - It takes the content hash Latchworks checks on install. That hash is the one
    `latchworks cli plugin check <dir>` prints.
- `.github/workflows/check.yml` runs on every pull request:
  - `pin.mjs --check`;
  - `plugin check` and `plugin test` on every plug-in;
  - an install of every plug-in from this marketplace, as a user would install it.

## Pinning the PDKs

The PDK entries are left out of `marketplace.json` until they are pinned at a commit. To pin
them:

1. Commit `pdks/*/latchworks-plugin.json` in Latchworks and push it.
2. Run:

   ```
   node scripts/pin.mjs --commit <that commit's full hash>
   ```

   This sets the commit of every Latchworks entry in `sources.json` and rewrites
   `marketplace.json`.
3. Open a pull request with both files.

Do the same to release a PDK update: bump the package's version, and its manifest's to match.
Then pin the commit that has them.

## Adding a plug-in

1. Put its folder under `plugins/<id>/`, or give a git repository and commit in
   `sources.json`.
2. Run `node scripts/pin.mjs`.
3. Open a pull request.

The plug-in format, what each kind provides and API 1 are in Latchworks'
[docs/plugins.md](https://github.com/HugoPaj/latchworks/blob/master/docs/plugins.md).

Check a plug-in before you send it:

```
latchworks cli plugin check <dir>
latchworks cli plugin test <dir>        # a PDK's devices laid out, checked and simulated
```

`plugin test` skips what needs a missing program or missing data, and says so. In this
repository's CI it lays out every device and runs the built-in DRC and LVS. It does not
simulate there, because the runner has neither ngspice nor the foundry models.

## Your own marketplace

A marketplace is any git repository, or folder, holding a `marketplace.json`. Copy this
repository's layout.

```
latchworks cli plugins add-marketplace https://github.com/<you>/<repo>
latchworks cli plugins install <id> --marketplace <its name>
```

Latchworks says such a marketplace is not reviewed by its maintainers.
