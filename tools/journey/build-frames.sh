#!/usr/bin/env bash
# Builds the homepage "Inside Nova" scroll sequence from the six generated clips.
#
#   tools/journey/build-frames.sh <clips-dir> <out-dir>
#
# <clips-dir> holds clip-1-enter-v2.mp4 … clip-6-lens.mp4 (kept outside git in
# animation/higgsfield-pack/results). Writes, under <out-dir>:
#   d/0001.webp …  desktop frames, 1280x720
#   m/0001.webp …  mobile frames, 4:3 centre crop, 720x540
#   stills/1.webp … 7.webp  the keyframe stills (reduced motion / poster)
# and prints the frame count and the frame index of each keyframe stop.
set -euo pipefail
SRC="${1:?clips dir}"; OUT="${2:?out dir}"
FPS="${FPS:-12}"            # frames kept per second of footage
XF="${XF:-0.25}"            # crossfade at each join, seconds
RESAMPLE="${RESAMPLE:-framerate=fps=$FPS}"  # blends neighbouring frames so motion per frame is even
CLIPS=(clip-1-enter-v2 clip-2-collection clip-3-corridor clip-4-lab-v2 clip-5-cabin clip-6-lens)
TMP="$(mktemp -d)"; trap 'rm -rf -- "$TMP"' EXIT
mkdir -p "$OUT/d" "$OUT/m" "$OUT/stills"

# 1. Drop the model's duplicated frames so motion is even, re-time to 24 fps.
durs=()
for i in "${!CLIPS[@]}"; do
  ffmpeg -v error -y -i "$SRC/${CLIPS[$i]}.mp4" -an \
    -vf "mpdecimate=hi=768:lo=320:frac=0.33,setpts=N/24/TB,fps=24,format=yuv420p" \
    -c:v ffv1 "$TMP/c$i.mkv"
  durs+=("$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$TMP/c$i.mkv")")
done

# 2. Join with short crossfades (hides the small framing shifts at each join).
inputs=(); for i in "${!CLIPS[@]}"; do inputs+=(-i "$TMP/c$i.mkv"); done
graph=""; prev="[0:v]"; offset=0; stops=(0)
for i in $(seq 1 $((${#CLIPS[@]} - 1))); do
  offset=$(python3 -c "print(round($offset + ${durs[$((i-1))]} - $XF, 4))")
  stops+=("$(python3 -c "print(round($offset + $XF / 2, 4))")")
  graph+="${prev}[$i:v]xfade=transition=fade:duration=$XF:offset=$offset[x$i];"
  prev="[x$i]"
done
total=$(python3 -c "print(round($offset + ${durs[$((${#durs[@]} - 1))]}, 4))")
stops+=("$total")
ffmpeg -v error -y "${inputs[@]}" -filter_complex "${graph%;}" -map "$prev" -c:v ffv1 "$TMP/master.mkv"

# 3. Frames: PNG from ffmpeg, then WebP with cwebp (brew install webp).
mkdir -p "$TMP/d" "$TMP/m"
ffmpeg -v error -y -i "$TMP/master.mkv" -vf "$RESAMPLE,scale=1280:720:flags=lanczos" "$TMP/d/%04d.png"
ffmpeg -v error -y -i "$TMP/master.mkv" -vf "$RESAMPLE,crop=960:720,scale=720:540:flags=lanczos" "$TMP/m/%04d.png"
webp() { # <png> <out.webp> <quality>
  cwebp -quiet -q "$3" -m 6 -sharp_yuv -metadata none "$1" -o "$2"
}
export -f webp
for set in d m; do
  q=$([ "$set" = d ] && echo 72 || echo 70)
  ls "$TMP/$set" | grep '\.png$' | xargs -P 8 -I{} bash -c 'webp "$0/$1" "$2/${1%.png}.webp" "$3"' "$TMP/$set" {} "$OUT/$set" "$q"
done
n=$(ls "$OUT/d" | grep -c '\.webp$')

# 4. Stills from the keyframes, for reduced motion and the first paint.
for k in 1 2 3 4 5 6 7; do
  f=$(ls "$SRC"/keyframe-$k-*.png | head -1)
  ffmpeg -v error -y -i "$f" -vf "scale=1280:-2:flags=lanczos" "$TMP/still$k.png"
  webp "$TMP/still$k.png" "$OUT/stills/$k.webp" 78
done

echo "frames=$n fps=$FPS total=${total}s"
printf 'stop frames:'; for s in "${stops[@]}"; do python3 -c "print(' ' + str(min($n - 1, round($s * $FPS))), end='')"; done; echo
