#!/bin/bash
# Tira o Media Hub deste Mac. Os teus filmes e a tua música nunca são apagados.
MH="$HOME/Library/Application Support/MediaHub"
echo
echo "  Isto pára o Media Hub e tira o arranque automático."
echo "  Os teus filmes, séries e música ficam onde estão."
read -r -p "  Continuar? (s/n) " r; [ "$r" = "s" ] || exit 0
for n in pt.mediahub.app pt.mediahub.jellyfin pt.mediahub.acordado; do
  launchctl bootout "gui/$(id -u)/$n" 2>/dev/null
  rm -f "$HOME/Library/LaunchAgents/$n.plist"
done
rm -rf "$MH" "$HOME/Library/Logs/MediaHub" "$HOME/Desktop/Media Hub.url"
echo "  ✓ A app saiu e o Mac já pode adormecer como antes."
read -r -p "  Apagar também o Jellyfin e a lista dele (contas, capas, onde paraste)? (s/n) " r
if [ "$r" = "s" ]; then
  rm -rf "/Applications/Jellyfin.app" "$HOME/Library/Application Support/jellyfin" "$HOME/Library/Caches/jellyfin"
  echo "  ✓ Jellyfin apagado."
fi
read -r -p "  Feito. Carrega em Enter para fechar." _
