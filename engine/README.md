# Bundled test-agent engine

`fallout2-ce.exe` is the Windows test-agent build used by this runner. The runner launches it directly and sets the selected Fallout game folder as its working directory, so the executable and game data stay separate.

Refresh the bundle after building the designated `jookoi-fallout2-ce-forked` test-agent fork:

```powershell
npm run engine:bundle
```

By default, the sync command reads `../jookoi-fallout2-ce-forked/out/build/windows-x64/RelWithDebInfo/fallout2-ce.exe`. Set `F2_ENGINE_BUNDLE_SOURCE` to use another build. The checked-in executable matches the RelWithDebInfo build from `jookoi-fallout2-ce-forked` revision `c02056b573260ff362be26f128a06ba8b73ea81f` (SHA-256 `F52307679EF3924D88FE5469FC27E1A5D3C7EDD8725E465C02DF5C421338FA25`). Rebuild and refresh it when that fork changes.
