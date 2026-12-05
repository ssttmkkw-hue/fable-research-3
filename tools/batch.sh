#!/bin/bash
# 批量跑策略对比：tools/batch.sh <outDir> <char> <seeds...>；环境变量 POLS="afk kite active skilled"
out=$1; ch=$2; shift 2
for seed in "$@"; do for pol in ${POLS:-afk kite active skilled}; do node tools/sim.js $pol ${STAGE:-meadow} $ch $out $seed 1280x720 & done; done; wait
