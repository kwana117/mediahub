# Media Hub

A home Netflix for your own films, series and music, on top of [Jellyfin](https://jellyfin.org).
Three looks to choose from (Sala escura, Estante, Rádio), music browsed like iTunes (albums, artists, songs),
and a Mac app that can read a disk on your router with no server at all.

The interface is in European Portuguese.

## Two ways to use it

**1. A Mac that stays at home (server).** Films, series and music on one Mac; any other Mac or iPhone watches them,
at home or away (with [Tailscale](https://tailscale.com)).

```bash
zsh instalador/montar.sh
```

This makes `dist/Media Hub.zip`. Double-click **Instalar Media Hub** inside it and answer 4 questions.
The installer downloads Jellyfin and Node (checked by sha256), needs no admin password, and only runs on Apple Silicon.
The full guide, in Portuguese, is `instalador/guia/Guia.pdf`.

**2. The Mac app (no server).** Reads folders directly: a disk on the router, an external disk, a Mac folder or iCloud Drive.
It can also connect to a Jellyfin server.

```bash
cd mac && npm install && zsh construir.sh
```

This makes `mac/dist/Media Hub.app`. It needs `ffmpeg` from Homebrew on the Mac that builds it (it is copied inside the app).
The app is not signed: the first time, open it with right-click > Open.

## Pieces

- `server.mjs`: serves the web app and bridges to Jellyfin under `/jf`. No dependencies, no build step.
- `public/`: the web app (plain JavaScript modules and CSS).
- `mac/`: the Mac app (Electron), with its own disk mode that answers like the Jellyfin API.
- `instalador/`: the installer and the guide.

## Licence

MIT, see `LICENSE`. Third-party pieces are listed in `NOTICE.md`.

---

# Media Hub (português)

A tua Netflix cá de casa: filmes, séries e música num só sítio, por cima do [Jellyfin](https://jellyfin.org).
Três aspectos à escolha (Sala escura, Estante, Rádio), a música arrumada como no iTunes (álbuns, artistas, músicas)
e uma app de Mac que lê o disco do router sem precisar de servidor.

**Com um Mac sempre ligado em casa:** `zsh instalador/montar.sh`, depois duplo clique em **Instalar Media Hub** dentro de
`dist/Media Hub.zip`. Guia completo em `instalador/guia/Guia.pdf`.

**Sem servidor, só a app de Mac:** `cd mac && npm install && zsh construir.sh` (precisa do `ffmpeg` do Homebrew).
A app fica em `mac/dist/Media Hub.app`; da primeira vez abre-se com botão direito > Abrir.
