#!/bin/bash
# Instala o Media Hub neste Mac: o Jellyfin (que lê os filmes e a música) e a app por cima dele.
# Não pede a senha do Mac e não mexe em nada fora da tua pasta de utilizador e de /Applications.
set -euo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
MH="${MH_DIR:-$HOME/Library/Application Support/MediaHub}"
APPS="${MH_APPS:-/Applications}"
JF_DADOS="${MH_JF_DADOS:-$HOME/Library/Application Support/jellyfin}"
JF_CACHE="${MH_JF_CACHE:-$HOME/Library/Caches/jellyfin}"
LOGS="${MH_LOGS:-$HOME/Library/Logs/MediaHub}"
PORTA="${MH_PORTA:-8097}"
TESTE="${MH_TESTE:-0}"   # 1 = ensaio: não cria arranque automático (só para testar o instalador)
AGENTES="$HOME/Library/LaunchAgents"

JF_VERSAO="12.4"
JF_URL="https://repo.jellyfin.org/files/server/macos/stable/v${JF_VERSAO}/arm64/jellyfin_${JF_VERSAO}-arm64.dmg"
JF_SHA="504c0e201e4d9374403300622317b9a6b8b86f860a2a52eea5734f9abf70769d"
NODE_VERSAO="22.23.5"
NODE_URL="https://nodejs.org/dist/v${NODE_VERSAO}/node-v${NODE_VERSAO}-darwin-arm64.tar.gz"
NODE_SHA="e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d"

passo() { printf '\n\033[1m%s\033[0m\n' "$1"; }
ok() { printf '  ✓ %s\n' "$1"; }
falha() { printf '\n\033[31m  ✗ %s\033[0m\n\n' "$1"; [ "$TESTE" = 1 ] || read -r -p "  Carrega em Enter para fechar." _; exit 1; }
trap 'falha "Alguma coisa correu mal na linha $LINENO. Tira um print a esta janela e manda a quem te passou o Media Hub."' ERR

baixar() { # url destino sha
  curl -fL --progress-bar -o "$2" "$1" || falha "Não consegui descarregar $1. Confirma a internet e volta a abrir o instalador."
  [ "$(shasum -a 256 "$2" | cut -d' ' -f1)" = "$3" ] || { rm -f "$2"; falha "O ficheiro descarregado não é o esperado. Não instalei nada."; }
}

clear 2>/dev/null || true
cat <<'EOF'

  ┌──────────────────────────────────────────┐
  │   Media Hub · a tua Netflix cá de casa   │
  └──────────────────────────────────────────┘

  Este Mac vai passar a guardar e a servir os teus filmes, séries e música.
  Demora 3 a 5 minutos. Vou fazer-te 4 perguntas.
EOF

[ "$(uname -m)" = "arm64" ] || falha "Este instalador é para Macs com chip Apple (M1 ou mais recente)."
mkdir -p "$MH" "$LOGS" "$AGENTES"
TMP="$(mktemp -d)"

# 1. Jellyfin
passo "1/5  Jellyfin (o programa que lê os ficheiros)"
if [ -d "$APPS/Jellyfin.app" ]; then
  ok "Já estava instalado."
else
  baixar "$JF_URL" "$TMP/jellyfin.dmg" "$JF_SHA"
  MONTADO="$(hdiutil attach -nobrowse -noautoopen "$TMP/jellyfin.dmg" 2>/dev/null | awk -F'\t' '/\/Volumes\//{print $NF}' | tail -1)"
  cp -R "$MONTADO/Jellyfin.app" "$APPS/"
  hdiutil detach -quiet "$MONTADO"
  ok "Instalado em $APPS."
fi
JF_BIN="$APPS/Jellyfin.app/Contents/MacOS/jellyfin"

# 2. Node (o motor da app)
passo "2/5  Motor da app"
if [ -x "$MH/node/bin/node" ] && [ "$("$MH/node/bin/node" -v)" = "v$NODE_VERSAO" ]; then
  ok "Já estava instalado."
else
  baixar "$NODE_URL" "$TMP/node.tar.gz" "$NODE_SHA"
  rm -rf "$MH/node" && mkdir -p "$MH/node"
  tar -xzf "$TMP/node.tar.gz" -C "$MH/node" --strip-components 1
  ok "Pronto."
fi
NODE="$MH/node/bin/node"

# 3. A app
passo "3/5  A app Media Hub"
[ -f "$AQUI/ficheiros/server.mjs" ] || falha "Falta a pasta 'ficheiros' ao lado do instalador. Descompacta o zip inteiro."
rm -rf "$MH/app" && cp -R "$AQUI/ficheiros" "$MH/app"
ok "Copiada para a tua pasta de utilizador."

# 4. Arranque automático: Jellyfin, a app, e o Mac acordado enquanto está ligado à corrente
passo "4/5  Arranque automático"
agente() { # nome, programa e argumentos
  local nome="$1"; shift
  local args=""; for a in "$@"; do args+="    <string>${a}</string>"$'\n'; done
  cat > "$AGENTES/$nome.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$nome</string>
  <key>ProgramArguments</key><array>
$args  </array>
  <key>EnvironmentVariables</key><dict><key>PORT</key><string>$PORTA</string><key>JELLYFIN_URL</key><string>http://127.0.0.1:8096</string></dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$LOGS/$nome.log</string><key>StandardErrorPath</key><string>$LOGS/$nome.log</string>
</dict></plist>
PLIST
  launchctl bootout "gui/$(id -u)/$nome" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$AGENTES/$nome.plist"
}
JF_ARGS=("$JF_BIN" --service --datadir "$JF_DADOS" --cachedir "$JF_CACHE" --logdir "$LOGS/jellyfin" \
  --webdir "$APPS/Jellyfin.app/Contents/Resources/jellyfin-web" --ffmpeg "$APPS/Jellyfin.app/Contents/MacOS/ffmpeg")
if [ "$TESTE" = 1 ]; then
  nohup "${JF_ARGS[@]}" > "$LOGS/jellyfin.log" 2>&1 & echo $! > "$MH/jellyfin.pid"
  PORT="$PORTA" JELLYFIN_URL=http://127.0.0.1:8096 nohup "$NODE" "$MH/app/server.mjs" > "$LOGS/app.log" 2>&1 & echo $! > "$MH/app.pid"
  ok "Ensaio: a correr sem arranque automático."
else
  agente pt.mediahub.jellyfin "${JF_ARGS[@]}"
  agente pt.mediahub.app "$NODE" "$MH/app/server.mjs"
  agente pt.mediahub.acordado /usr/bin/caffeinate -s -i
  ok "Arranca sozinho quando ligas o Mac. Enquanto estiver ligado à corrente, não adormece."
fi

printf '  … À espera do Jellyfin'
for i in $(seq 1 90); do
  curl -fs -o /dev/null http://127.0.0.1:8096/System/Info/Public && break
  printf '.'; sleep 2
  [ "$i" = 90 ] && falha "O Jellyfin não arrancou. Abre-o uma vez à mão (Aplicações, Jellyfin) e volta a correr o instalador."
done
echo; ok "Jellyfin a correr."

# 5. Conta e pastas
passo "5/5  A tua conta e as tuas pastas"
NOME="${MH_NOME:-}"; SENHA="${MH_SENHA:-}"
if [ -z "$NOME" ]; then read -r -p "  Nome para entrares na app (ex.: miguel): " NOME; fi
NOME="$(echo "$NOME" | tr -d '[:space:]')"
[ -n "$NOME" ] || falha "Falta o nome."
if [ -z "$SENHA" ]; then
  while true; do
    read -r -s -p "  Escolhe uma senha: " SENHA; echo
    read -r -s -p "  Repete a senha: " S2; echo
    [ "$SENHA" = "$S2" ] && [ ${#SENHA} -ge 6 ] && break
    echo "  As senhas não batem certo ou têm menos de 6 letras. Outra vez."
  done
fi
pasta() { # pergunta variável-de-teste
  local p="${!2:-}"
  if [ -z "$p" ] && [ "$TESTE" != 1 ]; then
    read -r -p "  $1 (arrasta a pasta para esta janela e carrega em Enter, ou só Enter para saltar): " p
  fi
  p="${p%"${p##*[![:space:]]}"}"; p="${p#\'}"; p="${p%\'}"; p="${p//\\ / }"
  [ -z "$p" ] || [ -d "$p" ] || { echo "  Não encontrei essa pasta, salto esta." >&2; p=""; }
  echo "$p"
}
FILMES="$(pasta "Pasta dos filmes" MH_FILMES)"
SERIES="$(pasta "Pasta das séries" MH_SERIES)"
MUSICA="$(pasta "Pasta da música" MH_MUSICA)"
JF_URL=http://127.0.0.1:8096 MH_NOME="$NOME" MH_SENHA="$SENHA" MH_FILMES="$FILMES" MH_SERIES="$SERIES" MH_MUSICA="$MUSICA" \
  "$NODE" "$MH/app/configurar.mjs" || falha "Não consegui configurar o Jellyfin. Se já tinhas uma conta, usa a mesma senha."
unset SENHA S2

curl -fs -o /dev/null "http://127.0.0.1:$PORTA/saude" || sleep 3
curl -fs -o /dev/null "http://127.0.0.1:$PORTA/saude" || falha "A app não respondeu."
rm -rf "$TMP"

NOME_MAC="$(scutil --get LocalHostName 2>/dev/null | tr '[:upper:]' '[:lower:]')"
TS="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
DNS=""
[ -x "$TS" ] && DNS="$("$TS" status --json 2>/dev/null | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).Self.DNSName.split(".")[0])}catch{}})' || true)"
[ -n "$DNS" ] && NOME_MAC="$DNS"

[ "$TESTE" = 1 ] || { printf '[InternetShortcut]\nURL=http://localhost:%s/\n' "$PORTA" > "$HOME/Desktop/Media Hub.url"; open "http://localhost:$PORTA/"; }

cat <<EOF

  ─────────────────────────────────────────────
  Pronto. O Media Hub está a correr.

  Neste Mac:            http://localhost:$PORTA
  No telemóvel e no outro Mac (com a Tailscale ligada):
                        http://$NOME_MAC:$PORTA

  Entra com o nome "$NOME" e a senha que escolheste.
  Deixa este Mac ligado à corrente e com a tampa aberta.
  ─────────────────────────────────────────────

EOF
[ -x "$TS" ] || echo "  Falta a Tailscale para veres fora deste Mac: https://tailscale.com/download (ver o guia, passo 5)."
[ "$TESTE" = 1 ] || read -r -p "  Carrega em Enter para fechar." _
