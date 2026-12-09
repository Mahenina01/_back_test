#!/bin/sh
# Compile et execute les tests hote du coeur firmware (src/core), avec les
# sanitizers d'adresse et de comportement indefini.
set -e
cd "$(dirname "$0")/.."
OUT="${TMPDIR:-/tmp}/couveuse_core_tests"
g++ -std=c++17 -O1 -g -Wall -Wextra -Wpedantic -Werror \
  -fsanitize=address,undefined -fno-sanitize-recover=undefined \
  host_tests/test_core.cpp src/core/sha256.cpp src/core/mesh_protocol.cpp \
  src/core/record_ring.cpp src/core/mesh_nodes.cpp src/core/sync_json.cpp -o "$OUT"
mkdir -p ../software/server/fixtures
FIXTURE_DIR=../software/server/fixtures "$OUT"
