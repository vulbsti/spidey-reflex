#!/bin/sh
set -eu
"${ZIG:-zig}" c++ -target wasm32-freestanding -nostdlib -O3 -Wl,--no-entry -Wl,--export=jumpHeight -Wl,--export=swingHeight -Wl,--export=approach -Wl,--strip-all src/rush/flight.cpp -o public/flight.wasm
