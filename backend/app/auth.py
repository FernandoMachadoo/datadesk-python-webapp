import re
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps

import jwt
from flask import Blueprint, current_app, g, jsonify, request
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from app.errors import ApiError, has_control_chars, json_object
from app.extensions import db, limiter, login_limit, register_limit
from app.models import DEMO_EMAIL, RESERVED_EMAIL_DOMAIN, User

bp = Blueprint("auth", __name__, url_prefix="/api/auth")

# Cada trecho do domínio exclui o ponto: não há ambiguidade, logo não há retrocesso explosivo
EMAIL_PATTERN = re.compile(r"[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+")
MAX_EMAIL_LENGTH = 254
MIN_NAME_LENGTH = 2
MAX_NAME_LENGTH = 120
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 128
TOKEN_LIFETIME = timedelta(hours=8)
EMAIL_TAKEN = "Este e-mail já está cadastrado."
# Comparado quando o e-mail não existe, para o tempo de resposta não revelar quem tem conta
_DUMMY_HASH = generate_password_hash(secrets.token_urlsafe(32))


def issue_token(user: User) -> str:
    payload = {"sub": str(user.id), "exp": datetime.now(timezone.utc) + TOKEN_LIFETIME}
    return jwt.encode(payload, current_app.config["JWT_SECRET"], algorithm="HS256")


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        scheme, _, token = request.headers.get("Authorization", "").partition(" ")
        user = None
        if scheme == "Bearer":
            try:
                payload = jwt.decode(
                    token.strip(),
                    current_app.config["JWT_SECRET"],
                    algorithms=["HS256"],
                    options={"require": ["exp", "sub"]},
                )
                user = db.session.get(User, int(payload["sub"]))
            except (jwt.PyJWTError, ValueError, TypeError, OverflowError):
                user = None
        if user is None:
            raise ApiError("Sessão inválida ou expirada.", 401)
        g.user = user
        return view(*args, **kwargs)

    return wrapper


def writable_account(view):
    """Bloqueia escrita na conta de demonstração. Deve vir depois de login_required."""

    @wraps(view)
    def wrapper(*args, **kwargs):
        if g.user.is_demo:
            raise ApiError("A conta de demonstração é somente leitura. Crie uma conta para fazer alterações.", 403)
        return view(*args, **kwargs)

    return wrapper


def _text(data: dict, key: str) -> str:
    value = data.get(key)
    return value if isinstance(value, str) else ""


def _valid_email(email: str) -> bool:
    # O tamanho é conferido antes do regex
    return len(email) <= MAX_EMAIL_LENGTH and not has_control_chars(email) and bool(EMAIL_PATTERN.fullmatch(email))


def _encodable(text: str) -> bool:
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        return False
    return True


def _is_reserved(email: str) -> bool:
    domain = email.rpartition("@")[2]
    return domain == RESERVED_EMAIL_DOMAIN or domain.endswith(f".{RESERVED_EMAIL_DOMAIN}")


@bp.post("/register")
@register_limit
def register():
    data = json_object()
    name = _text(data, "name").strip()
    email = _text(data, "email").strip().lower()
    password = _text(data, "password")

    if len(name) < MIN_NAME_LENGTH:
        raise ApiError("Informe seu nome.")
    if len(name) > MAX_NAME_LENGTH:
        raise ApiError(f"O nome pode ter no máximo {MAX_NAME_LENGTH} caracteres.")
    if has_control_chars(name):
        raise ApiError("O nome contém caracteres inválidos.")
    if not _valid_email(email):
        raise ApiError("Informe um e-mail válido.")
    if _is_reserved(email):
        raise ApiError("Este domínio de e-mail é reservado. Use outro endereço.")
    if len(password) < MIN_PASSWORD_LENGTH:
        raise ApiError(f"A senha precisa ter pelo menos {MIN_PASSWORD_LENGTH} caracteres.")
    if len(password) > MAX_PASSWORD_LENGTH:
        raise ApiError(f"A senha pode ter no máximo {MAX_PASSWORD_LENGTH} caracteres.")
    if not _encodable(password):
        raise ApiError("A senha contém caracteres inválidos.")
    if db.session.scalar(db.select(User.id).where(User.email == email)):
        raise ApiError(EMAIL_TAKEN, 409)

    user = User(name=name, email=email, password_hash=generate_password_hash(password))
    db.session.add(user)
    try:
        db.session.commit()
    except IntegrityError as error:
        # Outra requisição cadastrou o mesmo e-mail entre a consulta e a gravação
        db.session.rollback()
        raise ApiError(EMAIL_TAKEN, 409) from error
    return jsonify(token=issue_token(user), user=user.to_dict()), 201


@bp.post("/login")
@login_limit
def login():
    data = json_object()
    email = _text(data, "email").strip().lower()
    password = _text(data, "password")
    invalid = ApiError("E-mail ou senha incorretos.", 401)

    if not _valid_email(email) or len(password) > MAX_PASSWORD_LENGTH or not _encodable(password):
        raise invalid
    user = db.session.scalar(db.select(User).where(User.email == email))
    # A demonstração nunca aceita senha, mesmo que o registro no banco tenha uma conhecida
    if user is None or email == DEMO_EMAIL:
        check_password_hash(_DUMMY_HASH, password)
        raise invalid
    if not check_password_hash(user.password_hash, password):
        raise invalid
    return jsonify(token=issue_token(user), user=user.to_dict())


@bp.get("/me")
@login_required
def me():
    return jsonify(g.user.to_dict())


@bp.delete("/me")
@limiter.limit("10 per minute")
@login_required
@writable_account
def delete_account():
    """Apaga a conta e todos os arquivos enviados por ela."""
    dataset_ids = [dataset.id for dataset in g.user.datasets]
    db.session.delete(g.user)
    db.session.commit()
    for dataset_id in dataset_ids:
        current_app.extensions["frame_cache"].discard(dataset_id)
    return "", 204
