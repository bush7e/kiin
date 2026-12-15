# ไอคอนบนมือถือ (PWA, 10 ธ.ค. 2569)

[← index](../index.md)

`web/app/manifest.ts` + `public/icons/icon-192|512.png` + `appleWebApp` in layout.tsx (added by another session) make the site installable; `components/InstallApp.tsx` is the "ติดตั้งแอปบนมือถือ" button in the phone drawer (AppShell): Android Chrome = one tap via `beforeinstallprompt`, iPhone Safari = 3-step help dialog; hidden once running standalone. No service worker (not needed for install, avoids stale caches). Real install needs HTTPS the phone trusts — the self-signed dev cert only gives a plain shortcut.
