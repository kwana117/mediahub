# Third-party pieces

- **Jellyfin** (GPL-2.0): not included. The installer downloads the official release from repo.jellyfin.org and checks its sha256.
- **Node.js** (MIT): not included. The installer downloads the official release from nodejs.org and checks its sha256.
- **Electron** (MIT): installed by `npm install` in `mac/`; copied into the Mac app when you build it.
- **FFmpeg** (LGPL/GPL, depending on how it was built): not included. `mac/construir.sh` copies the `ffmpeg` from the building Mac into the app. If you share a built app, follow FFmpeg's licence.
- **Fonts** in `mac/web/fontes/` (Geologica, Albert Sans, Gabarito, Plus Jakarta Sans, Onest, Fragment Mono): SIL Open Font License 1.1, from Google Fonts. The web app loads the same fonts from Google Fonts.
- **Film and series details** shown by the Mac app's disk mode come from Wikipedia at run time; nothing is stored in this repository.
