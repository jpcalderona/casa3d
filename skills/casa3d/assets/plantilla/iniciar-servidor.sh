#!/usr/bin/env bash
# Inicia el servidor del plano (macOS / Linux). Deja la terminal abierta mientras trabajas; Ctrl+C lo apaga.
# En macOS también puedes hacer doble clic en "Iniciar servidor.command".
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || { echo "Instalando dependencias por primera vez..."; npm install || exit 1; }
echo
echo "  Plano editable y modelo 3D"
echo "  Abre en el navegador la dirección que aparece abajo (normalmente http://127.0.0.1:5173)."
echo "  Los cambios se guardan en data/plano.json (copias en data/historial)."
echo
npm run dev
