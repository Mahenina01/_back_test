"""Compresse le portail de secours (index.html) en tableau C : src/rescue_page.h.

Lance automatiquement avant chaque compilation PlatformIO (extra_scripts),
ou a la main : python3 firmware/esp32-rescue-web/embed.py
"""
import gzip
import os
import sys

try:
    Import("env")  # noqa: F821  (PlatformIO)
    ROOT = env["PROJECT_DIR"]  # noqa: F821
except NameError:
    ROOT = os.path.abspath(os.path.join(os.path.dirname(sys.argv[0] or __file__), "..", ".."))

SOURCE = os.path.join(ROOT, "firmware", "esp32-rescue-web", "index.html")
TARGET = os.path.join(ROOT, "src", "rescue_page.h")

with open(SOURCE, "rb") as f:
    html = f.read()
data = gzip.compress(html, compresslevel=9, mtime=0)
lines = [", ".join("0x%02x" % b for b in data[i:i + 20]) for i in range(0, len(data), 20)]
header = (
    "// Genere par firmware/esp32-rescue-web/embed.py a partir de index.html : ne pas modifier.\n"
    "#pragma once\n#include <Arduino.h>\n\n"
    "static const uint8_t RESCUE_PAGE_GZ[] PROGMEM = {\n  " + ",\n  ".join(lines) + "\n};\n"
    "static const size_t RESCUE_PAGE_GZ_LEN = %d;  // %d octets non compresses\n" % (len(data), len(html))
)
previous = open(TARGET).read() if os.path.exists(TARGET) else ""
if previous != header:
    with open(TARGET, "w") as f:
        f.write(header)
print("Portail de secours : %d -> %d octets (gzip)" % (len(html), len(data)))
