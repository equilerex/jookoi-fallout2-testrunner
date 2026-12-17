# Prepare a Fallout 2 modding workspace

Use this guide once to prepare a legal game copy, a safe development workspace, and only the tools needed for the work. It covers Fallout 2 on Windows first, with notes for Community Edition on other platforms.

## 1. Get a legal copy of Fallout 2

You need to own Fallout 2. Current official options listed by Community Edition include GOG, Steam, and Epic Games. Availability and store packaging can change. Use the store account or installer for a copy you own.

Install the game and launch it once. Find the folder containing `fallout2.exe`. A typical Windows installation also contains files such as `master.dat`, `critter.dat`, `patch000.dat`, a `data/` directory, and `fallout2.cfg`. Exact contents, capitalization, and folder layout depend on the release. Preserve the layout from your installation and follow the selected engine's instructions if its configuration points to differently named files.

Do not download or redistribute the game's data files from unofficial sources. Keep the original store installation intact. Mod and engine licenses differ, so check them before redistributing any tool or runtime files.

## 2. Make a separate working copy

Create a development copy outside the store-managed installation. Copy the full installed game folder first, including its configuration and data, rather than trying to guess a minimal set of required files. Keep this copy as a clean base.

A practical workspace keeps these roles separate:

```text
Fallout2-base/          clean copy of the installed game
Fallout2-sfall-test/    disposable runtime copy for testing with sfall
Fallout2-ce-test/       separate runtime copy for testing with Community Edition
MyMod-source/           editable source and project data
MyMod-build/            compiled or packaged output
Fallout-tools/           optional editors and utilities
```

These are example names, not required paths. A single target engine may need only one test copy. Keep source and build output separate so an experimental compile cannot silently replace the working source or clean base. Back up saves before testing unfamiliar mods or engine builds.

Keep licensed game data and installed runtime files out of public repositories unless you have permission to distribute them. Share your mod's original source and the minimum project files needed to build it, not a copied game installation.

## 3. Choose and install a test engine

Use the engine your players target. sfall and Community Edition are both valid choices. Their scripting and configuration support overlap but are not identical; dual support needs checks and testing on both.

### Classic Fallout 2 with sfall

On Windows, download a release from the official sfall file archive. The upstream installation guide says to extract `ddraw.dll`, `ddraw.ini`, `sfall.dat`, and the `mods/` folder beside `fallout2.exe`.

Install sfall in a disposable copy, not the clean base. If the copy already contains an extender or mod-provided configuration, do not overwrite its `ddraw.ini` with the generic file. Upstream warns this can break the existing setup. Keep the supplied file or merge settings deliberately. Test that the expected runtime starts before layering your mod onto it.

### Community Edition

Download a release from Fallout 2 Community Edition. On Windows, its upstream README describes `fallout2-ce.exe` as a drop-in replacement for `fallout2.exe`. Keep it in its own test copy so you can select the intended executable and configuration explicitly.

Community Edition also has native releases for other platforms. Its README says these use an owned Windows installation as the source of game assets on Linux and macOS. Follow the current platform-specific release instructions. Do not assume a Windows-only extender such as sfall can be installed the same way on those platforms.

### Do not mix test environments accidentally

Keep one test folder for each engine you need to support. Run the intended executable from the intended folder and preserve separate configuration and saves. Do not place both engine setups into one folder and assume the result identifies which engine or settings were used.

## 4. Extract game resources only when a task needs them

Many original resources are stored in DAT archives. If a task needs to inspect or edit an archived asset, extract it into the modding workspace, not into the clean base or store installation. Keep a note of the archive and relative path so the asset can be traced back.

Common options include:

- DAT Explorer II for GUI browsing, searching, extraction, and packing.
- dat-unpacker for command-line extraction of DAT1 and DAT2 archives.

Use the tool's own instructions for its format options. Extraction does not grant permission to redistribute copyrighted game resources. Do not unpack the whole game preemptively if the current change needs only a script or text file.

## 5. Install only task-specific tools

You do not need to assemble a full traditional modding toolkit before asking for help. The skill can inspect project files, draft and edit source, and use its bundled checks where available. Start with the requested change. Add software only when the task or the mod's own build process requires it.

The current bundled checks cover SSL compilation and selected static checks, decompilation, `.msg` linting, and translation comparison. They do not yet cover every cross-file domain needed for a complete full-mod review. The skill can still review connected files and explain what its checks do not establish.

Some tasks need external programs or project assets:

| Need | Add only when |
|---|---|
| SSLC compiler | You need to compile SSL source or run the skill's SSL checks. Configure the version, headers, and flags expected by the target project. |
| `int2ssl` | You need to inspect compiled `.int` files and no source is available. Decompiled output is approximate. |
| DAT browser/extractor such as DAT Explorer II or dat-unpacker | A needed asset is inside an archive and is not already available as a loose project file. |
| Prototype editor, map editor, or graphics/audio tool | The requested change directly edits that format and the skill cannot safely handle the binary format by itself. |
| Optional code editor integration such as sfall Script Editor or BGforge MLS | You prefer local editing assistance. These are conveniences, not prerequisites for asking the skill to write or review code. |

Use the tool's current upstream instructions and check its license before installing or redistributing it. The Fallout 1 & 2 tools directory is a starting point for specialized formats, not a required shopping list.

## 6. Keep the development loop safe

1. Keep the clean game copy and original mod files intact.
2. Let the skill inspect and edit the relevant project source. Keep generated output in a separate build or test copy.
3. Run the relevant bundled checks and review their findings in context. The skill can then connect related findings and explain consequences.
4. Put the result in an engine-specific test copy and test it in game when runtime behavior matters.
5. After fixing reported problems, rerun the affected checks over the full relevant scope.

The current whole-mod validator scans compiled `.int` scripts, available `scripts.lst`, and one language's `.msg` files. It does not compile source or check every cross-file game-data relationship. Combine it with individual source/message checks and AI review of connected files. A compile or static report does not prove that a feature works in game or behaves the same in sfall and Community Edition.

## Sources and limits

- The Community Edition README lists owned-game storefronts, installation approaches by platform, and core data file/configuration considerations. Follow its current release instructions for platform details.
- The sfall README lists its Windows installation files and warns about replacing a mod's customized `ddraw.ini`.
- Tool descriptions and links are drawn from the Fallout 1 & 2 tools directory. That directory notes that its tool coverage is not exhaustive and does not hands-on test every executable.

This guide prepares a workspace. It does not claim that every mod supports every engine or that every binary asset can be safely edited by the skill. Recheck current upstream instructions when installing a release or working with a specific project.
