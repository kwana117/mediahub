# Media Hub para Mac

App de Mac (Apple Silicon) com a app web dentro: mesmas skins, ecrãs, leitor de música e leitor de vídeo.
No primeiro arranque, um assistente pergunta "Tens um computador sempre ligado em casa?":

- **Sim, modo servidor:** liga ao Jellyfin (`nome-do-computador:8096`) ou ao hub (`:8097`), com nome e senha.
- **Não, modo disco:** lê pastas directamente (disco no router por SMB, disco externo, pasta do Mac, iCloud Drive).
  Reconhece filmes (`Nome (Ano)`), séries (pasta por série, `S01E02` ou `1x02`) e música (etiquetas).
  Capas e resumos vêm da Wikipédia (em português quando há). Onde paraste fica em `~/Library/Application Support/Media Hub/estado.json`.
  Toca qualquer formato: o ffmpeg muda o contentor no momento para mp4, copia a imagem (H.264, HEVC, AV1, VP9) e só converte o som que a janela não toca (DTS, AC3, TrueHD...).

Troca-se de modo, de pastas ou de servidor em Definições > Biblioteca neste Mac (ou menu Media Hub > Mudar de biblioteca).

## Sempre igual à versão web
- **Modo servidor:** a janela vai buscar a app web ao hub (a mesma máquina, porta 8097) sempre que ele responde, por isso fica igual ao que corre no Mini sem reconstruir a app. Sem hub, usa a cópia que vai dentro. Cada ficheiro diz de onde veio no cabeçalho `X-Media-Hub-Web` (`hub` ou `app`). Só se usa o hub numa rede de casa ou na Tailscale, e só se ele falar com o mesmo Jellyfin em que entraste. A página que vem do hub não chega às funções do Mac que lêem pastas, abrem endereços ou mudam o servidor: essas só respondem ao assistente, que tem endereço próprio (`localhost`, a biblioteca está em `127.0.0.1`), vem sempre de dentro da app e não pode ser inserido noutra página. Os service workers apagam-se a cada arranque.
- **Modo disco:** usa a cópia de dentro; para a pôr em dia, `zsh construir.sh` depois de cada mudança em `public/`.

## Peças
- `main.mjs`: janela, menus, configuração, pedidos da página (só aceita páginas da própria app).
- `servidor.mjs`: servidor só para a janela (127.0.0.1); serve `public/` e põe `/jf` a falar com o modo escolhido.
- `disco.mjs`: o modo disco, responde com o mesmo formato da API do Jellyfin que `public/js/api.js` usa.
- `metadados.mjs`: fichas da Wikipédia. `web/`: o que entra na app web sem mexer nos ficheiros dela (Face ID desligado, secção das Definições, letras dentro da app).
- `assistente/`: o assistente do primeiro arranque (direcção A, Sala escura; maquetes em `design/app-mac`).

## Construir e testar
```
npm install            # só o Electron
npm start              # em desenvolvimento
zsh construir.sh       # dist/Media Hub.app, com ffmpeg e bibliotecas dentro (~290 MB)
bash teste/criar-biblioteca.sh /tmp/bib && node teste/disco.mjs /tmp/bib   # 24 verificações do modo disco
```
Ensaios com outra pasta de dados: `MEDIAHUB_DADOS=/tmp/x MEDIAHUB_PORTA=38120`. Para comandar a janela: `--remote-debugging-port=9340` e `node teste/cdp.mjs 9340 eval "..."`.

## Por fazer
- Assinar e notarizar com a conta de programador (sem isso, a primeira abertura é com botão direito > Abrir).
- O ffmpeg vem do Homebrew deste Mac: só corre em macOS igual ou mais novo. Para Macs mais antigos, construir um ffmpeg próprio.
- Onde paraste em iCloud, app de iPhone (TestFlight), exportar `mac/` para o repositório dos amigos.
