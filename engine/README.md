# Bundled test-agent engine

`fallout2-ce.exe` is the Windows test-agent build used by this runner. The runner launches it directly and sets the selected Fallout game folder as its working directory, so the executable and game data stay separate.

Refresh the bundle after building the designated `jookoi-fallout2-ce-forked` test-agent fork:

```powershell
npm run engine:bundle
```

By default, the sync command reads `../jookoi-fallout2-ce-forked/out/build/windows-x64/RelWithDebInfo/fallout2-ce.exe`. Set `F2_ENGINE_BUNDLE_SOURCE` to use another build. The checked-in executable has SHA-256 `52820B771C5CA117599A1BD23AD53C24CF73598509BFDCCDDBFFB1D47AAF6252`. Rebuild and refresh it when that fork changes.
