#!/bin/zsh
# Monta o pacote para enviar a um amigo: dist/Media Hub.zip
set -e
cd "${0:A:h}/.."
D="dist/Media Hub"
rm -rf dist && mkdir -p "$D/ficheiros"
cp -R server.mjs passkeys.mjs package.json public "$D/ficheiros/"
cp instalador/configurar.mjs "$D/ficheiros/"
cp "instalador/Instalar Media Hub.command" "instalador/Desinstalar Media Hub.command" "$D/"
chmod +x "$D/"*.command
[ -f instalador/guia/Guia.pdf ] && cp instalador/guia/Guia.pdf "$D/Guia Media Hub.pdf"
find "$D" -name .DS_Store -delete
(cd dist && ditto -c -k --norsrc --noextattr --keepParent "Media Hub" "Media Hub.zip")
ls -la dist/"Media Hub.zip"
