# Bundled test-agent engine

`fallout2-ce.exe` is the Windows test-agent build used by this runner. The runner launches it directly and sets the selected Fallout game folder as its working directory, so the executable and game data stay separate.

Refresh the bundle after building the designated `jookoi-fallout2-ce-forked` test-agent fork:

```powershell
npm run engine:bundle
```

Set `F2_ENGINE_BUNDLE_SOURCE` to the executable you built before running the sync command. The checked-in executable has SHA-256 `2319BD95248254B9FA55A5343D24DACB5A79EB96892B128C3AF66BB9359C15AB`. Rebuild and refresh it when that fork changes.
