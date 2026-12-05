import os
import re
import secrets
from pathlib import Path

from flask import Flask, Response, abort, jsonify, request, send_from_directory
from sqlalchemy.exc import IntegrityError
from werkzeug.exceptions import HTTPException, RequestEntityTooLarge
from werkzeug.middleware.proxy_fix import ProxyFix

from app.auth import bp as auth_bp
from app.datasets import bp as datasets_bp
from app.errors import HTTP_MESSAGES, ApiError
from app.extensions import FrameCache, db, limiter

FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"
# Lista do que pode ser servido: nada de node_modules, scss ou package.json
PUBLIC_FILE = re.compile(
    r"[\w-]+\.html|(?:css|js)/(?:[\w-]+/)*[\w-]+(?:\.[\w-]+)*\.(?:css|js)|favicon\.(?:svg|ico)", re.ASCII
)
MAX_UPLOAD_BYTES = 2 * 1024 * 1024
FRAME_CACHE_SIZE = 4
MIN_SECRET_LENGTH = 32
MIN_SECRET_DISTINCT_CHARS = 8
PLACEHOLDER_MARKERS = ("change-me", "changeme", "change_me", "troque", "placeholder", "your-secret", "example")
CONTENT_SECURITY_POLICY = "; ".join(
    (
        "default-src 'self'",
        "script-src 'self'",
        # Os gráficos e a animação de entrada usam atributos style
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    )
)
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
}


def is_production() -> bool:
    return "RENDER" in os.environ or os.environ.get("APP_ENV", "").strip().lower() == "production"


def _database_url() -> str:
    url = os.environ.get("DATABASE_URL") or "sqlite:///datadesk.db"
    # Neon/Render entregam "postgres://", o SQLAlchemy 2 exige "postgresql://"
    return url.replace("postgres://", "postgresql://", 1) if url.startswith("postgres://") else url


def _is_strong_secret(secret: str) -> bool:
    lowered = secret.lower()
    return (
        len(secret) >= MIN_SECRET_LENGTH
        and len(set(secret)) >= MIN_SECRET_DISTINCT_CHARS
        and not any(marker in lowered for marker in PLACEHOLDER_MARKERS)
    )


def _origins(value: str) -> frozenset[str]:
    items = (item.strip().rstrip("/") for item in value.split(","))
    return frozenset(item for item in items if item and item != "*")


def _check_production(app: Flask, overrides: dict) -> None:
    if not os.environ.get("DATABASE_URL") and "SQLALCHEMY_DATABASE_URI" not in overrides:
        raise RuntimeError("Defina DATABASE_URL em produção.")
    if not _is_strong_secret(app.config["JWT_SECRET"]):
        raise RuntimeError(f"Defina um JWT_SECRET aleatório com pelo menos {MIN_SECRET_LENGTH} caracteres em produção.")


def create_app(overrides: dict | None = None) -> Flask:
    overrides = overrides or {}
    production = is_production()
    app = Flask(__name__, static_folder=None)
    app.config.update(
        SQLALCHEMY_DATABASE_URI=_database_url(),
        # hide_parameters impede que e-mails e hashes apareçam em logs de erro do banco
        SQLALCHEMY_ENGINE_OPTIONS={"pool_pre_ping": True, "hide_parameters": True},
        JWT_SECRET=os.environ.get("JWT_SECRET", ""),
        MAX_CONTENT_LENGTH=MAX_UPLOAD_BYTES,
        FRONTEND_ORIGINS=os.environ.get("FRONTEND_ORIGINS", ""),
        # Quantos proxies confiáveis existem na frente da aplicação
        TRUSTED_PROXY_COUNT=int(os.environ.get("TRUSTED_PROXY_COUNT") or (1 if production else 0)),
        RATELIMIT_ENABLED=True,
        RATELIMIT_STORAGE_URI="memory://",
        RATELIMIT_HEADERS_ENABLED=True,
    )
    app.config.update(overrides)

    if production:
        _check_production(app, overrides)
    elif not app.config["JWT_SECRET"]:
        # Em desenvolvimento, um segredo aleatório por execução: nenhum valor público assina tokens
        app.config["JWT_SECRET"] = secrets.token_urlsafe(48)

    if app.config["TRUSTED_PROXY_COUNT"] > 0:
        # Sem isto todos os visitantes teriam o IP do proxy e dividiriam o mesmo limite
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=app.config["TRUSTED_PROXY_COUNT"], x_proto=1)  # type: ignore[method-assign]

    db.init_app(app)
    limiter.init_app(app)
    app.extensions["frame_cache"] = FrameCache(FRAME_CACHE_SIZE)
    app.register_blueprint(auth_bp)
    app.register_blueprint(datasets_bp)
    _register_routes(app)
    _register_error_handlers(app)
    _register_headers(app, _origins(app.config["FRONTEND_ORIGINS"]), production)

    with app.app_context():
        db.create_all()

    return app


def _register_routes(app: Flask) -> None:
    @app.get("/")
    def index():
        return send_from_directory(FRONTEND_DIR, "index.html")

    @app.get("/<path:filename>")
    def frontend_file(filename: str):
        if not PUBLIC_FILE.fullmatch(filename):
            abort(404)
        return send_from_directory(FRONTEND_DIR, filename)

    @app.get("/health")
    def health():
        return jsonify(status="ok")


def _register_error_handlers(app: Flask) -> None:
    @app.errorhandler(ApiError)
    def handle_api_error(error: ApiError):
        return jsonify(message=error.message), error.status

    @app.errorhandler(IntegrityError)
    def handle_conflict(_: IntegrityError):
        db.session.rollback()
        return jsonify(message="O registro entra em conflito com outro já existente."), 409

    @app.errorhandler(RequestEntityTooLarge)
    def handle_too_large(_: RequestEntityTooLarge):
        if request.mimetype == "multipart/form-data":
            return jsonify(message="O arquivo ultrapassa o limite de 2 MB."), 413
        return jsonify(message=HTTP_MESSAGES[413]), 413

    @app.errorhandler(HTTPException)
    def handle_http_error(error: HTTPException):
        code = error.code or 500
        return jsonify(message=HTTP_MESSAGES.get(code, "Não foi possível concluir a operação.")), code


def _register_headers(app: Flask, origins: frozenset[str], production: bool) -> None:
    @app.after_request
    def add_headers(response: Response) -> Response:
        for header, value in SECURITY_HEADERS.items():
            response.headers.setdefault(header, value)
        if production:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")

        is_api = request.path.startswith("/api/")
        if is_api:
            response.headers["Cache-Control"] = "no-store"

        # CORS só quando o frontend está em outro domínio; vazio = mesmo domínio
        if origins and (is_api or request.path == "/health"):
            response.vary.add("Origin")
            origin = request.headers.get("Origin")
            if origin in origins:
                response.headers["Access-Control-Allow-Origin"] = origin
                response.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
                response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
                response.headers["Access-Control-Expose-Headers"] = "Retry-After"
                response.headers["Access-Control-Max-Age"] = "600"
        return response
