#!/bin/sh
# The stand-ins the dark-screen rehearsal plays instead of the archive's sound and video. Needs ffmpeg with libopus and libx264.
set -e
d="$(dirname "$0")/fx"; mkdir -p "$d"; cd "$d"
q="-hide_banner -loglevel error -y"
ffmpeg $q -f lavfi -i "sine=frequency=330:sample_rate=48000:duration=600" -c:a libopus -b:a 12k -ac 1 tone.webm
ffmpeg $q -f lavfi -i "testsrc2=size=160x90:rate=5:duration=1500" -f lavfi -i "sine=frequency=440:sample_rate=44100:duration=1500" -c:v libx264 -preset ultrafast -crf 40 -g 10 -pix_fmt yuv420p -c:a aac -b:a 24k -ac 1 -movflags +faststart call.mp4
ffmpeg $q -f lavfi -i "testsrc2=size=160x284:rate=10:duration=20" -f lavfi -i "sine=frequency=550:sample_rate=44100:duration=20" -c:v libx264 -preset ultrafast -crf 36 -g 10 -pix_fmt yuv420p -c:a aac -b:a 24k -ac 1 -movflags +faststart clip.mp4
ffmpeg $q -f lavfi -i "testsrc2=size=160x284:rate=10:duration=20" -c:v libx264 -preset ultrafast -crf 36 -g 10 -pix_fmt yuv420p -an -movflags +faststart clipmute.mp4
ffmpeg $q -f lavfi -i "testsrc2=size=320x180:rate=1:duration=1" -frames:v 1 ph.webp
ffmpeg $q -f lavfi -i "testsrc2=size=320x180:rate=1:duration=1" -frames:v 1 ph.png
echo "stand-ins in $d"
