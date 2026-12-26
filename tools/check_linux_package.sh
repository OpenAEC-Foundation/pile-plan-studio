#!/usr/bin/env bash
set -euo pipefail
deb="${1:?}"; version="${2:?}"; output="${3:?}"
mkdir -p "$output"
test "$(dpkg-deb -f "$deb" Version)" = "$version"
test "$(dpkg-deb -f "$deb" Architecture)" = amd64
dpkg-deb -I "$deb" > "$output/package.txt"
sudo apt-get install -y "$deb"
desktop='/usr/share/applications/Open Pile Plan Studio.desktop'
desktop-file-validate "$desktop"
grep -Fxq 'Exec=pile-plan-studio %F' "$desktop"
grep -Fxq 'MimeType=application/x-ifcx;application/x-ifcpp;' "$desktop"
cp "$desktop" "$output/installed.desktop"
cp /usr/share/mime/packages/pile-plan-studio.xml "$output/installed-mime.xml"
gio info -a standard::content-type sample_project/sample_project.ifcx | grep -q 'standard::content-type: application/x-ifcx'
cp sample_project/sample_project.ifcx "$output/Proef met spaties é.ifcpp"
gio info -a standard::content-type "$output/Proef met spaties é.ifcpp" > "$output/association-file-info.txt"
filetype=$(awk '$1=="standard::content-type:" {print $2}' "$output/association-file-info.txt")
handler=$(xdg-mime query default application/x-ifcpp)
printf 'type=%s\nhandler=%s\n' "$filetype" "$handler" | tee "$output/association.txt"
# Headless xdg-mime reported generic JSON while GIO recognized the installed
# IFCPP extension. Use the same API as the graphical file opener under test.
xdg-mime query filetype "$output/Proef met spaties é.ifcpp" > "$output/headless-xdg-type.txt"
test "$filetype" = application/x-ifcpp
test "$handler" = 'Open Pile Plan Studio.desktop'
binary=/usr/bin/pile-plan-studio
test -x "$binary"
ldd "$binary" > "$output/dependencies.txt"
! grep -q 'not found' "$output/dependencies.txt"
readelf --version-info "$binary" > "$output/elf-versions.txt"
"$binary" > "$output/launch.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT
sleep 10
kill -0 "$pid"
test "$(readlink -f "/proc/$pid/exe")" = "$binary"
ps -p "$pid" -o pid=,args= > "$output/process.txt"
printf 'GUI/dialog/MCP acceptance: NOT RUN\n' > "$output/interactive-acceptance.txt"
