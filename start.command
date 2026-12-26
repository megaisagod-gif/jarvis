#!/bin/bash
# Mac launcher: double-click to run JARVIS locally (opens http://localhost:8765)
cd "$(dirname "$0")"
python3 serve.py
