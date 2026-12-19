# Bundled test-agent engine

`fallout2-ce.exe` is the Windows test-agent build used by this runner. The runner launches it directly and sets the selected Fallout game folder as its working directory, so the executable and game data stay separate.

Refresh the bundle after building the designated `jookoi-fallout2-ce-forked` test-agent fork:

```powershell
npm run engine:bundle
```

By default, the sync command reads `../jookoi-fallout2-ce-forked/out/build/windows-x64/RelWithDebInfo/fallout2-ce.exe`. Set `F2_ENGINE_BUNDLE_SOURCE` to use another build. The checked-in executable matches the RelWithDebInfo build from `jookoi-fallout2-ce-forked` revision `6234ff915a6deaf6ddcd6fd5a8d0cbac84434c47` (SHA-256 `4F9426868172AB4ABABEE4163EE1F21DDE57B7FDAB2A9166F92C56CCECA1B9FA`). Rebuild and refresh it when that fork changes.