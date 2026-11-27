#!/bin/zsh
# Costruisce src-tauri/libs/libmp3lame.dylib (encoder MP3 LAME 3.100) per macOS Apple Silicon, da macOS 13.4 in su.
# Senza il programma a riga di comando; il decoder e' quello interno di LAME (mpglib), non libmpg123, quindi la libreria
# dipende soltanto dalle librerie di sistema. SpinLab la carica a richiesta per registrare in MP3; l'installer la include.
#
# Uso (dalla cartella del progetto):   zsh tools/build_lame_mac.sh
# Servono gli strumenti di sviluppo di Xcode (clang, make). Il sorgente si scarica da SourceForge e si verifica con SHA-256.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
URL="https://downloads.sourceforge.net/project/lame/lame/3.100/lame-3.100.tar.gz"
SHA="ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e"
MINOS="13.4"
OUT="$ROOT/src-tauri/libs/libmp3lame.dylib"

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
curl -sSL -o "$WORK/lame.tar.gz" "$URL"
echo "$SHA  $WORK/lame.tar.gz" | shasum -a 256 -c -
tar -xzf "$WORK/lame.tar.gz" -C "$WORK"
cd "$WORK/lame-3.100"

# LAME 3.100 elenca fra le funzioni esportate lame_init_old, che non esiste piu': il linker di macOS si ferma. Si toglie solo
# quella riga dall'elenco delle esportazioni (il codice resta quello ufficiale).
sed -i '' '/^lame_init_old$/d' include/libmp3lame.sym

FLAGS="-O2 -arch arm64 -mmacosx-version-min=$MINOS"
./configure --host=aarch64-apple-darwin --disable-frontend --enable-shared --disable-static \
  --disable-gtktest CFLAGS="$FLAGS" LDFLAGS="-arch arm64 -mmacosx-version-min=$MINOS" >/dev/null
make -j"$(sysctl -n hw.ncpu)" >/dev/null

cp libmp3lame/.libs/libmp3lame.0.dylib "$OUT"
# il nome interno non punta a un percorso del computer che l'ha costruita; firma ad hoc (obbligatoria su Apple Silicon)
install_name_tool -id "@rpath/libmp3lame.dylib" "$OUT"
codesign -f -s - "$OUT" 2>/dev/null
echo "scritto $OUT"
otool -L "$OUT"
otool -l "$OUT" | grep -A3 LC_BUILD_VERSION | grep minos
