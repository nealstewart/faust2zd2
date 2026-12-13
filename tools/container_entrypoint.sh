#!/usr/bin/env bash
set -euo pipefail

TI_CGT_PREFIX="/opt/ti/c6000"
TI_CGT_URL="${TI_CGT_URL:-https://dr-download.ti.com/software-development/ide-configuration-compiler-or-debugger/MD-vqU2jj6ibH/8.5.0.LTS/ti_cgt_c6000_8.5.0.LTS_linux-x64_installer.bin}"

if [ "${AUTO_INSTALL_TI_CGT:-1}" != "0" ]; then
  if [ -x "${TI_CGT_PREFIX}/bin/cl6x" ] || [ -x "${TI_CGT_PREFIX}/ti-cgt-c6000_8.5.0.LTS/bin/cl6x" ]; then
    echo "[entrypoint] TI C6000 CGT 8.5.0.LTS ready."
  elif mkdir -p "${TI_CGT_PREFIX}" 2>/dev/null && [ -w "${TI_CGT_PREFIX}" ]; then
    echo "[entrypoint] First run: downloading TI C6000 CGT 8.5.0.LTS into ${TI_CGT_PREFIX}..."
    curl -fsSL "${TI_CGT_URL}" -o /tmp/ti_cgt_installer.bin
    chmod +x /tmp/ti_cgt_installer.bin
    /tmp/ti_cgt_installer.bin --mode unattended --prefix "${TI_CGT_PREFIX}"
    rm -f /tmp/ti_cgt_installer.bin
    echo "[entrypoint] TI C6000 CGT 8.5.0.LTS installed."
  else
    echo "[entrypoint] Note: ${TI_CGT_PREFIX} is not writable and TI CGT is not present; .ZD2 hardware builds will be unavailable."
  fi
fi

exec "$@"
