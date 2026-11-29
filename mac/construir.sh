#!/bin/zsh
# Constrói "Media Hub.app" (só Apple Silicon) a partir do Electron instalado em node_modules.
# Leva dentro: a app web (../public), o código da app de Mac, e o ffmpeg com as bibliotecas de que precisa,
# para tocar mkv, DTS e afins num Mac que não tem nada instalado.
# Uso: zsh construir.sh            -> dist/Media Hub.app
set -euo pipefail
cd "${0:A:h}"
AQUI=$PWD
SAIDA="$AQUI/dist/Media Hub.app"
ELECTRON="$AQUI/node_modules/electron/dist/Electron.app"
[ -d "$ELECTRON" ] || { echo "Falta o Electron: corre npm install nesta pasta."; exit 1; }
[ "$(uname -m)" = "arm64" ] || { echo "Só se constrói em Apple Silicon."; exit 1; }

rm -rf "$SAIDA"; mkdir -p "$AQUI/dist"
cp -R "$ELECTRON" "$SAIDA"
C="$SAIDA/Contents"; R="$C/Resources"
rm -f "$R/default_app.asar"

# Código da app (sem node_modules: o Electron já traz o Node dentro).
A="$R/app"; mkdir -p "$A"
cp package.json main.mjs preload.cjs servidor.mjs disco.mjs metadados.mjs "$A/"
cp -R web assistente "$A/"
cp -R ../public "$A/public"
find "$A" -name .DS_Store -delete

# Nome, identificador e ícone.
P="$C/Info.plist"
plutil -replace CFBundleName -string "Media Hub" "$P"
plutil -replace CFBundleDisplayName -string "Media Hub" "$P"
plutil -replace CFBundleIdentifier -string "pt.mediahub.app" "$P"
VERSAO=$(node -p "require('./package.json').version")
plutil -replace CFBundleShortVersionString -string "$VERSAO" "$P"
plutil -replace CFBundleVersion -string "$VERSAO" "$P"
plutil -replace LSMinimumSystemVersion -string "13.0" "$P"
plutil -replace NSHumanReadableCopyright -string "Media Hub" "$P"
# Texto que o macOS mostra quando pede para ler pastas da rede ou de um disco externo.
plutil -replace NSNetworkVolumesUsageDescription -string "O Media Hub lê os filmes, séries e música das pastas que escolheste no disco do router." "$P"
plutil -replace NSRemovableVolumesUsageDescription -string "O Media Hub lê os filmes, séries e música das pastas que escolheste no disco externo." "$P"
plutil -replace NSDocumentsFolderUsageDescription -string "O Media Hub lê os filmes, séries e música das pastas que escolheste." "$P"
plutil -replace NSDownloadsFolderUsageDescription -string "O Media Hub lê os filmes, séries e música das pastas que escolheste." "$P"
ICONES=$(mktemp -d)/icone.iconset; mkdir -p "$ICONES"
for t in 16 32 64 128 256 512; do
  sips -z $t $t ../public/img/icone-512.png --out "$ICONES/icon_${t}x${t}.png" >/dev/null
  t2=$((t * 2)); [ $t2 -le 512 ] && sips -z $t2 $t2 ../public/img/icone-512.png --out "$ICONES/icon_${t}x${t}@2x.png" >/dev/null
done
cp ../public/img/icone-512.png "$ICONES/icon_256x256@2x.png"
iconutil -c icns "$ICONES" -o "$R/electron.icns"

# ffmpeg e ffprobe com todas as bibliotecas ao lado, apontadas para dentro da app.
FF=${FFMPEG_BIN:-$(command -v ffmpeg)}; FP=${FFPROBE_BIN:-$(command -v ffprobe)}
mkdir -p "$R/bin/lib"
python3 - "$FF" "$FP" "$R/bin" <<'PY'
import os, shutil, subprocess, sys
exes, destino = sys.argv[1:3], sys.argv[3]
lib = os.path.join(destino, "lib")
def deps(f):
    out = subprocess.run(["otool", "-L", f], capture_output=True, text=True).stdout.splitlines()[1:]
    return [l.strip().split(" (")[0] for l in out]
def resolver(d, origem):
    if d.startswith("/System") or d.startswith("/usr/lib"): return None
    if d.startswith("@rpath/") or d.startswith("@loader_path/"):
        nome = d.split("/", 1)[1]
        for base in [os.path.dirname(os.path.realpath(origem)), "/opt/homebrew/lib"]:
            p = os.path.join(base, nome)
            if os.path.exists(p): return os.path.realpath(p)
        raise SystemExit(f"não encontro {d} (de {origem})")
    return os.path.realpath(d)
copiadas, fila = {}, []
for e in exes:
    alvo = os.path.join(destino, os.path.basename(e))
    shutil.copy2(os.path.realpath(e), alvo); os.chmod(alvo, 0o755)
    fila.append((alvo, e))
while fila:
    f, origem = fila.pop()
    for d in deps(f):
        real = resolver(d, origem)
        if not real: continue
        nome = os.path.basename(real)
        if nome not in copiadas:
            alvo = os.path.join(lib, nome)
            shutil.copy2(real, alvo); os.chmod(alvo, 0o755)
            subprocess.run(["install_name_tool", "-id", f"@loader_path/{nome}", alvo], check=True, capture_output=True)
            copiadas[nome] = alvo
            fila.append((alvo, real))
        novo = f"@loader_path/lib/{nome}" if os.path.dirname(f) == destino else f"@loader_path/{nome}"
        subprocess.run(["install_name_tool", "-change", d, novo, f], check=True, capture_output=True)
print(f"ffmpeg levado com {len(copiadas)} bibliotecas")
PY
for f in "$R/bin/lib/"*.dylib "$R/bin/ffmpeg" "$R/bin/ffprobe"; do codesign --force -s - "$f" 2>/dev/null; done
if otool -L "$R/bin/ffmpeg" "$R/bin/lib/"*.dylib | grep -q "/opt/homebrew"; then echo "Ainda há caminhos para o Homebrew"; exit 1; fi

# Assinatura local (sem conta de programador). Para mandar a amigos sem avisos: assinar e notarizar com a conta da Apple.
codesign --force --deep -s - "$SAIDA" 2>/dev/null
xattr -cr "$SAIDA"
du -sh "$SAIDA"
echo "Pronto: $SAIDA"
