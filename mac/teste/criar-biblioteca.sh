#!/bin/bash
# Cria uma biblioteca de ensaio: filme mkv (H.264 + DTS 5.1 + legenda), filme HEVC + AC3, série com 2 episódios, 2 mp3 com etiquetas.
# Uso: bash criar-biblioteca.sh <pasta>
set -e
B="$1"; [ -n "$B" ] || { echo "uso: $0 <pasta>"; exit 1; }
rm -rf "$B"; mkdir -p "$B/Filmes/Big Buck Bunny (2008)" "$B/Series/Twin Peaks/Season 1" "$B/Musica/Ensaio" "$B/.tmp"
cd "$B"
q=(-hide_banner -loglevel error -y)
printf '1\n00:00:01,000 --> 00:00:05,000\nOlá, isto é uma <i>legenda</i> de teste.\n\n2\n00:00:06,000 --> 00:00:12,000\nSegunda linha da legenda.\n' > .tmp/leg.srt
ffmpeg "${q[@]}" -f lavfi -i testsrc2=size=1280x720:rate=25 -f lavfi -i "sine=frequency=440:sample_rate=48000" -i .tmp/leg.srt -t 40 \
  -filter_complex "[1:a]pan=5.1|c0=c0|c1=c0|c2=c0|c3=c0|c4=c0|c5=c0[a]" -map 0:v -map "[a]" -map 2 -c:v libx264 -preset veryfast -pix_fmt yuv420p \
  -c:a dca -strict -2 -c:s srt -metadata:s:a:0 language=eng -metadata:s:s:0 language=por "Filmes/Big Buck Bunny (2008)/Big Buck Bunny (2008).mkv"
ffmpeg "${q[@]}" -f lavfi -i testsrc=size=1920x1080:rate=24 -f lavfi -i "sine=frequency=330" -t 30 -c:v hevc_videotoolbox -b:v 3M -c:a ac3 "Filmes/Sintel (2010).mkv"
ffmpeg "${q[@]}" -f lavfi -i smptebars=size=1280x720:rate=25 -f lavfi -i "sine=frequency=550" -t 20 -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac "Series/Twin Peaks/Season 1/Twin Peaks S01E01.mkv"
ffmpeg "${q[@]}" -f lavfi -i "testsrc2=size=1280x720:rate=25,hue=h=120" -f lavfi -i "sine=frequency=660" -t 20 -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac "Series/Twin Peaks/Season 1/Twin Peaks S01E02.mp4"
ffmpeg "${q[@]}" -f lavfi -i "color=c=0xE8735A:size=600x600" -frames:v 1 .tmp/capa.jpg
ffmpeg "${q[@]}" -f lavfi -i "sine=frequency=261:duration=25" -i .tmp/capa.jpg -map 0 -map 1 -c:a libmp3lame -b:a 192k -c:v mjpeg -id3v2_version 3 \
  -metadata title="Primeira Luz" -metadata artist="Banda de Ensaio" -metadata album="Ensaio" -metadata track=1 -disposition:v attached_pic "Musica/Ensaio/01 Primeira Luz.mp3"
ffmpeg "${q[@]}" -f lavfi -i "sine=frequency=392:duration=25" -c:a libmp3lame -b:a 192k -id3v2_version 3 \
  -metadata title="Maré Baixa" -metadata artist="Banda de Ensaio" -metadata album="Ensaio" -metadata track=2 "Musica/Ensaio/02 Mare Baixa.mp3"
rm -rf .tmp
find . -type f | sort
