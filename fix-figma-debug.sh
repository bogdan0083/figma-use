#!/bin/bash
# fix-figma-debug.sh
#
# Re-enable figma-use remote debugging after a Figma update.
# Figma 126+ strips --remote-debugging-port at startup unless app.asar is
# patched. Updates replace app.asar, wiping the patch — this script re-applies
# it and restarts Figma.
#
# Usage: ./fix-figma-debug.sh   (will prompt for sudo password)

set -uo pipefail

ASAR="/Applications/Figma.app/Contents/Resources/app.asar"
APP="/Applications/Figma.app"
TARGET='removeSwitch("remote-debugging-port")'
PATCHED='removeSwitch("remote-debugXing-port")'
PORT=9222

echo "==> figma-use debug port fix"

# --- Preflight ---------------------------------------------------------------
if [[ ! -f "$ASAR" ]]; then
  echo "ERROR: $ASAR not found. Is Figma installed in /Applications?"
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: python3 not found."
  exit 1
fi

# --- Quit Figma if running ---------------------------------------------------
if pgrep -x Figma >/dev/null 2>&1; then
  echo "==> Quitting Figma..."
  osascript -e 'quit app "Figma"' 2>/dev/null
  sleep 2
  if pgrep -x Figma >/dev/null 2>&1; then
    pkill -x Figma 2>/dev/null
    sleep 1
  fi
else
  echo "==> Figma is not running."
fi

# --- Patch app.asar ----------------------------------------------------------
COUNT=$(grep -c "$TARGET" "$ASAR" 2>/dev/null || true)
PATCHED_COUNT=$(grep -c "$PATCHED" "$ASAR" 2>/dev/null || true)

if [[ "$PATCHED_COUNT" -ge 1 ]]; then
  echo "==> app.asar already patched, skipping."
elif [[ "$COUNT" -eq 1 ]]; then
  echo "==> Patching app.asar (sudo password required)..."
  sudo ASAR="$ASAR" python3 - <<'PYEOF'
import os

p = os.environ['ASAR']
data = open(p, 'rb').read()
target = b'removeSwitch("remote-debugging-port")'
repl = b'removeSwitch("remote-debugXing-port")'
n = data.count(target)
assert n == 1, f'expected 1 occurrence, found {n}'
open(p, 'wb').write(data.replace(target, repl))
print('    patched OK')
PYEOF

  if [[ $? -ne 0 ]]; then
    echo "ERROR: patch failed (sudo denied or write blocked)."
    exit 1
  fi

  if ! grep -q "$PATCHED" "$ASAR"; then
    echo "ERROR: patch verification failed."
    exit 1
  fi
else
  echo "ERROR: unexpected app.asar state (blocker=$COUNT, patched=$PATCHED_COUNT)."
  echo "Figma internals may have changed — update this script."
  exit 1
fi

# --- Re-sign the app ---------------------------------------------------------
echo "==> Re-signing Figma (can take up to a minute)..."
sudo codesign --force --deep --sign - "$APP"
if [[ $? -ne 0 ]]; then
  echo "ERROR: codesign failed."
  exit 1
fi
echo "    Re-signed OK"

# --- Start Figma with debug port --------------------------------------------
echo "==> Starting Figma with --remote-debugging-port=$PORT..."
open -a Figma --args "--remote-debugging-port=$PORT"

# --- Wait for the debug port to open ----------------------------------------
echo -n "==> Waiting for port $PORT"
for _ in $(seq 1 45); do
  if nc -z 127.0.0.1 "$PORT" 2>/dev/null; then
    echo " OK"
    break
  fi
  echo -n "."
  sleep 1
done

if ! nc -z 127.0.0.1 "$PORT" 2>/dev/null; then
  echo
  echo "ERROR: debug port $PORT never opened. Figma may not have started."
  exit 1
fi

# --- Verify with figma-use ---------------------------------------------------
if command -v figma-use >/dev/null 2>&1; then
  echo
  echo "==> figma-use status"
  figma-use status
fi

echo
echo "Done. If figma-use still reports problems, open a file in Figma and retry."
