"""Sobe a aplicação para os testes E2E: SQLite temporário e rate limit desligado."""

import logging
import os
import secrets
import shutil
import sys
from pathlib import Path

# Nada de gravar __pycache__ nem de herdar configuração da máquina de quem roda
sys.dont_write_bytecode = True
for name in ("RENDER", "APP_ENV", "DATABASE_URL", "JWT_SECRET", "FRONTEND_ORIGINS", "TRUSTED_PROXY_COUNT"):
    os.environ.pop(name, None)

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app import create_app  # noqa: E402

data_dir = Path(os.environ["E2E_DATA_DIR"])
shutil.rmtree(data_dir, ignore_errors=True)
data_dir.mkdir(parents=True, exist_ok=True)

app = create_app(
    {
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{(data_dir / 'e2e.db').as_posix()}",
        "JWT_SECRET": secrets.token_urlsafe(48),
        "FRONTEND_ORIGINS": "",
        "TRUSTED_PROXY_COUNT": 0,
        "RATELIMIT_ENABLED": False,
    }
)

if __name__ == "__main__":
    # O log de cada requisição esconderia a saída dos testes; erros continuam aparecendo
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    app.run(host="127.0.0.1", port=int(os.environ["E2E_PORT"]), threaded=True)
