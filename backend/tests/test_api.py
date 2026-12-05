import io
import time
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError
from werkzeug.security import generate_password_hash

from app import create_app, datasets, processing
from app.extensions import db
from app.models import DEMO_EMAIL, Dataset, User
from tests.conftest import TEST_SECRET, auth_headers

CSV = b"categoria,valor\nA,10\nB,20\nA,5\n"


def upload(client, headers, content=CSV, filename="dados.csv"):
    return client.post(
        "/api/datasets",
        headers=headers,
        data={"file": (io.BytesIO(content), filename)},
        content_type="multipart/form-data",
    )


def test_register_login_and_me(client):
    auth_headers(client, "login@teste.com")

    response = client.post("/api/auth/login", json={"email": "LOGIN@teste.com", "password": "senha-segura"})
    assert response.status_code == 200

    headers = {"Authorization": f"Bearer {response.get_json()['token']}"}
    assert client.get("/api/auth/me", headers=headers).get_json()["email"] == "login@teste.com"


def test_register_validates_input(client):
    weak = client.post("/api/auth/register", json={"name": "Ana", "email": "a@b.co", "password": "123"})
    invalid = client.post("/api/auth/register", json={"name": "Ana", "email": "invalido", "password": "senha-segura"})

    assert weak.status_code == 400
    assert invalid.status_code == 400


def test_duplicate_email_is_rejected(client):
    auth_headers(client, "dup@teste.com")
    response = client.post(
        "/api/auth/register", json={"name": "Outra", "email": "dup@teste.com", "password": "senha-segura"}
    )
    assert response.status_code == 409


def test_wrong_password_is_rejected(client):
    auth_headers(client, "senha@teste.com")
    response = client.post("/api/auth/login", json={"email": "senha@teste.com", "password": "errada-123"})
    assert response.status_code == 401


def test_datasets_require_authentication(client):
    assert client.get("/api/datasets").status_code == 401


def test_upload_and_analyze(client):
    headers = auth_headers(client)
    created = upload(client, headers)
    assert created.status_code == 201
    dataset_id = created.get_json()["id"]

    detail = client.get(f"/api/datasets/{dataset_id}", headers=headers).get_json()
    assert detail["row_count"] == 3
    assert detail["profile"]["columns"][1]["stats"]["sum"] == 35.0

    result = client.get(
        f"/api/datasets/{dataset_id}/aggregate?group_by=categoria&metric=valor&op=sum", headers=headers
    ).get_json()
    assert result[0] == {"label": "B", "value": 20.0}


def test_upload_rejects_other_extensions(client):
    assert upload(client, auth_headers(client), filename="dados.xlsx").status_code == 400


def test_user_cannot_read_or_delete_dataset_from_another_user(client):
    owner = auth_headers(client, "dona@teste.com")
    other = auth_headers(client, "outra@teste.com")
    dataset_id = upload(client, owner).get_json()["id"]

    assert client.get(f"/api/datasets/{dataset_id}", headers=other).status_code == 404
    assert client.delete(f"/api/datasets/{dataset_id}", headers=other).status_code == 404
    assert client.get(f"/api/datasets/{dataset_id}", headers=owner).status_code == 200


def test_delete_removes_dataset(client):
    headers = auth_headers(client)
    dataset_id = upload(client, headers).get_json()["id"]

    assert client.delete(f"/api/datasets/{dataset_id}", headers=headers).status_code == 204
    assert client.get("/api/datasets", headers=headers).get_json() == []


def test_demo_opens_the_same_sample_without_registration(client):
    first = client.post("/api/datasets/demo").get_json()
    second = client.post("/api/datasets/demo").get_json()
    headers = {"Authorization": f"Bearer {first['token']}"}

    assert first["dataset_id"] == second["dataset_id"]
    assert client.get(f"/api/datasets/{first['dataset_id']}/insights", headers=headers).status_code == 200


def test_demo_account_cannot_be_opened_with_a_password(client):
    client.post("/api/datasets/demo")
    response = client.post("/api/auth/login", json={"email": "demo@datadesk.dev", "password": ""})
    assert response.status_code == 401


def test_new_analyses_are_private_to_the_owner(client):
    owner = auth_headers(client, "dona@teste.com")
    other = auth_headers(client, "outra@teste.com")
    dataset_id = upload(client, owner).get_json()["id"]

    for path in ("insights", "correlations", "histogram?column=valor"):
        assert client.get(f"/api/datasets/{dataset_id}/{path}", headers=owner).status_code == 200
        assert client.get(f"/api/datasets/{dataset_id}/{path}", headers=other).status_code == 404


def test_sample_dataset_supports_every_analysis(client):
    headers = auth_headers(client)
    dataset_id = client.post("/api/datasets/sample", headers=headers).get_json()["id"]

    detail = client.get(f"/api/datasets/{dataset_id}", headers=headers).get_json()
    types = {column["name"]: column["type"] for column in detail["profile"]["columns"]}
    assert types["data"] == "date"
    assert types["receita"] == "number"
    assert types["categoria"] == "category"

    series = client.get(
        f"/api/datasets/{dataset_id}/timeseries?date=data&metric=receita&op=sum", headers=headers
    ).get_json()
    assert len(series) > 12
    assert client.get(f"/api/datasets/{dataset_id}/preview", headers=headers).status_code == 200


def demo_session(client):
    demo = client.post("/api/datasets/demo").get_json()
    return {"Authorization": f"Bearer {demo['token']}"}, demo["dataset_id"]


def register(client, **changes):
    body = {"name": "Ana", "email": "ana@teste.com", "password": "senha-segura", **changes}
    return client.post("/api/auth/register", json=body)


def future() -> datetime:
    return datetime.now(timezone.utc) + timedelta(hours=1)


# Conta de demonstração


def test_demo_is_read_only(client):
    headers, dataset_id = demo_session(client)

    for response in (
        upload(client, headers),
        client.post("/api/datasets/sample", headers=headers),
        client.delete(f"/api/datasets/{dataset_id}", headers=headers),
        client.delete("/api/auth/me", headers=headers),
    ):
        assert response.status_code == 403
        assert "somente leitura" in response.get_json()["message"]
    assert len(client.get("/api/datasets", headers=headers).get_json()) == 1


def test_is_demo_is_reported(client):
    demo = client.post("/api/datasets/demo").get_json()
    headers = {"Authorization": f"Bearer {demo['token']}"}

    assert demo["is_demo"] is True
    assert client.get("/api/auth/me", headers=headers).get_json()["is_demo"] is True
    assert client.get("/api/auth/me", headers=auth_headers(client)).get_json()["is_demo"] is False


@pytest.mark.parametrize("email", [DEMO_EMAIL, "Outro@DataDesk.dev", "a@sub.datadesk.dev"])
def test_register_refuses_the_reserved_domain(client, email):
    response = register(client, email=email)
    assert response.status_code == 400
    assert "reservado" in response.get_json()["message"]


def test_demo_with_a_known_password_still_cannot_log_in(app, client):
    with app.app_context():
        db.session.add(User(name="Invasor", email=DEMO_EMAIL, password_hash=generate_password_hash("senha-segura")))
        db.session.commit()

    response = client.post("/api/auth/login", json={"email": DEMO_EMAIL, "password": "senha-segura"})
    assert response.status_code == 401


def test_demo_ignores_a_tampered_sample(app, client):
    _, original = demo_session(client)
    with app.app_context():
        db.session.get(Dataset, original).content = CSV
        db.session.commit()

    _, restored = demo_session(client)
    assert restored != original
    assert demo_session(client)[1] == restored


# Configuração de produção


@pytest.mark.parametrize("marker", [("RENDER", "true"), ("APP_ENV", "production")])
@pytest.mark.parametrize("secret", ["", "curto", "change-me-in-production-0123456789abcdef", "a" * 40])
def test_production_refuses_a_weak_secret(monkeypatch, marker, secret):
    monkeypatch.setenv(*marker)
    monkeypatch.setenv("DATABASE_URL", "sqlite://")
    monkeypatch.setenv("JWT_SECRET", secret)

    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        create_app()


def test_production_requires_database_url(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("JWT_SECRET", TEST_SECRET)

    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        create_app()


def test_production_boots_with_proper_settings(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("DATABASE_URL", "sqlite://")
    monkeypatch.setenv("JWT_SECRET", TEST_SECRET)

    app = create_app()
    response = app.test_client().get("/health")
    assert app.config["TRUSTED_PROXY_COUNT"] == 1
    assert "max-age" in response.headers["Strict-Transport-Security"]


def test_development_without_secret_gets_a_random_one(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "sqlite://")
    first, second = create_app().config["JWT_SECRET"], create_app().config["JWT_SECRET"]
    assert first != second
    assert len(first) >= 32


# Tokens


@pytest.mark.parametrize(
    ("payload", "secret"),
    [
        ({"sub": "1", "exp": datetime(2020, 1, 1, tzinfo=timezone.utc)}, TEST_SECRET),
        ({"sub": "1", "exp": future()}, "outro-segredo-forjado-com-tamanho-ok"),
        ({"sub": "1"}, TEST_SECRET),
        ({"exp": future()}, TEST_SECRET),
        ({"sub": "abc", "exp": future()}, TEST_SECRET),
        ({"sub": "9" * 40, "exp": future()}, TEST_SECRET),
    ],
    ids=["expirado", "forjado", "sem-exp", "sem-sub", "sub-texto", "sub-enorme"],
)
def test_invalid_tokens_are_rejected(client, payload, secret):
    auth_headers(client)
    token = jwt.encode(payload, secret, algorithm="HS256")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_unsigned_token_and_missing_scheme_are_rejected(client):
    valid = auth_headers(client)["Authorization"].split()[1]
    unsigned = jwt.encode({"sub": "1", "exp": future()}, None, algorithm="none")

    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {unsigned}"}).status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": valid}).status_code == 401


# Validação de entrada


@pytest.mark.parametrize("path", ["/api/auth/register", "/api/auth/login"])
@pytest.mark.parametrize(
    "body",
    ["[1,2]", '"texto"', "5", "null", "{quebrado", "", "[" * 10_000],
    ids=["lista", "texto", "numero", "nulo", "quebrado", "vazio", "aninhado"],
)
def test_body_must_be_a_json_object(client, path, body):
    response = client.post(path, data=body, content_type="application/json")
    assert response.status_code == 400
    assert "JSON" in response.get_json()["message"]


@pytest.mark.parametrize("path", ["/api/auth/register", "/api/auth/login"])
def test_json_body_is_limited(client, path):
    response = client.post(path, json={"name": "a" * 20_000})
    assert response.status_code == 413
    assert "corpo" in response.get_json()["message"]


@pytest.mark.parametrize(
    "changes",
    [
        {"name": "a" * 121},
        {"name": "A\x00na"},
        {"name": None},
        {"name": 12345},
        {"email": "a" * 250 + "@b.co"},
        {"email": "a\x00@b.co"},
        {"email": "a@b..co"},
        {"password": "a" * 129},
        {"password": 123456789},
        {"password": "senha-segura\ud800"},
    ],
    ids=[
        "nome-longo",
        "nome-nulo",
        "nome-ausente",
        "nome-numero",
        "email-longo",
        "email-nulo",
        "email-pontos",
        "senha-longa",
        "senha-numero",
        "senha-surrogate",
    ],
)
def test_register_limits_fields(client, changes):
    assert register(client, **changes).status_code == 400


def test_email_check_is_fast_for_hostile_input(client):
    started = time.perf_counter()
    for email in ("a@" + "." * 15_000, "a@" + "a." * 120 + "@"):
        assert register(client, email=email).status_code == 400
    assert time.perf_counter() - started < 1


def test_integrity_error_becomes_conflict(client, monkeypatch):
    headers = auth_headers(client)

    def fail():
        raise IntegrityError("comando", {}, Exception("duplicado"))

    monkeypatch.setattr(db.session, "commit", fail)

    # Corrida no cadastro e tratamento genérico
    response = register(client)
    assert response.status_code == 409
    assert "cadastrado" in response.get_json()["message"]
    assert client.delete("/api/auth/me", headers=headers).status_code == 409


def test_http_errors_are_in_portuguese(client):
    assert client.get("/api/nada").get_json()["message"] == "Recurso não encontrado."
    assert client.put("/api/auth/me").get_json()["message"] == "Método não permitido."
    assert client.get("/api/datasets/99999999999999999999").status_code == 404


# Limites de armazenamento


def test_upload_larger_than_2mb_is_rejected(client):
    response = upload(client, auth_headers(client), content=b"a\n" + b"1\n" * 1_100_000)
    assert response.status_code == 413
    assert "2 MB" in response.get_json()["message"]


def test_dataset_count_limit(client):
    headers = auth_headers(client)
    for _ in range(datasets.MAX_DATASETS_PER_USER):
        assert upload(client, headers).status_code == 201

    response = upload(client, headers)
    assert response.status_code == 409
    assert "20" in response.get_json()["message"]


def test_byte_quota_is_per_user(client, monkeypatch):
    monkeypatch.setattr(datasets, "MAX_STORAGE_BYTES_PER_USER", len(CSV) * 2)
    headers = auth_headers(client)
    first = upload(client, headers).get_json()["id"]
    assert upload(client, headers).status_code == 201

    response = upload(client, headers)
    assert response.status_code == 409
    assert "cota" in response.get_json()["message"]
    assert upload(client, auth_headers(client, "outra@teste.com")).status_code == 201

    client.delete(f"/api/datasets/{first}", headers=headers)
    assert upload(client, headers).status_code == 201


# Limite de requisições


@pytest.mark.parametrize(
    ("path", "allowed"), [("/api/auth/login", 10), ("/api/auth/register", 5), ("/api/datasets/demo", 10)]
)
def test_public_routes_are_rate_limited(make_app, path, allowed):
    client = make_app(RATELIMIT_ENABLED=True).test_client()
    for _ in range(allowed):
        assert client.post(path, json={}).status_code != 429

    response = client.post(path, json={})
    assert response.status_code == 429
    assert response.get_json()["message"].startswith("Muitas requisições")
    assert int(response.headers["Retry-After"]) >= 0
    assert client.options(path).status_code == 200


def test_uploads_are_rate_limited_together(make_app):
    client = make_app(RATELIMIT_ENABLED=True).test_client()
    headers = auth_headers(client)
    for _ in range(10):
        assert upload(client, headers).status_code == 201

    assert client.post("/api/datasets/sample", headers=headers).status_code == 429


def test_analyses_are_rate_limited_together(make_app):
    client = make_app(RATELIMIT_ENABLED=True).test_client()
    headers = auth_headers(client)
    base = f"/api/datasets/{upload(client, headers).get_json()['id']}"
    for _ in range(120):
        assert client.get(f"{base}/preview", headers=headers).status_code == 200

    assert client.get(f"{base}/insights", headers=headers).status_code == 429


def test_rate_limit_uses_the_client_ip_behind_the_proxy(make_app):
    client = make_app(RATELIMIT_ENABLED=True, TRUSTED_PROXY_COUNT=1).test_client()

    def login(ip):
        return client.post("/api/auth/login", json={}, headers={"X-Forwarded-For": ip}).status_code

    for _ in range(10):
        login("203.0.113.1")
    assert login("203.0.113.1") == 429
    assert login("203.0.113.2") == 401


def test_forwarded_header_is_ignored_without_a_proxy(make_app):
    client = make_app(RATELIMIT_ENABLED=True).test_client()
    codes = [
        client.post("/api/auth/login", json={}, headers={"X-Forwarded-For": f"203.0.113.{n}"}).status_code
        for n in range(11)
    ]
    assert codes[-1] == 429


# Headers, CORS e arquivos estáticos


def test_security_headers(client):
    response = client.get("/api/datasets")
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["X-Frame-Options"] == "DENY"
    assert "frame-ancestors 'none'" in response.headers["Content-Security-Policy"]
    assert response.headers["Cache-Control"] == "no-store"
    assert "Access-Control-Allow-Origin" not in response.headers
    assert "Strict-Transport-Security" not in response.headers


def test_cors_allows_only_configured_origins(make_app):
    client = make_app(FRONTEND_ORIGINS="https://app.exemplo.com/, http://localhost:3000").test_client()
    allowed = {"Origin": "https://app.exemplo.com"}

    preflight = client.options("/api/datasets/1", headers={**allowed, "Access-Control-Request-Method": "DELETE"})
    assert preflight.status_code == 200
    assert preflight.headers["Access-Control-Allow-Origin"] == "https://app.exemplo.com"
    assert preflight.headers["Access-Control-Allow-Headers"] == "Authorization, Content-Type"
    assert "DELETE" in preflight.headers["Access-Control-Allow-Methods"]

    error = client.get("/api/datasets", headers={"Origin": "http://localhost:3000"})
    assert error.headers["Access-Control-Allow-Origin"] == "http://localhost:3000"
    assert "Origin" in error.headers["Vary"]

    other = client.get("/api/datasets", headers={"Origin": "https://mal.exemplo.com"})
    assert "Access-Control-Allow-Origin" not in other.headers


@pytest.mark.parametrize("path", ["/", "/index.html", "/datasets.html", "/css/main.css", "/js/api.js", "/favicon.svg"])
def test_frontend_files_are_served(client, path):
    response = client.get(path)
    assert response.status_code == 200
    response.close()


@pytest.mark.parametrize(
    "path",
    [
        "/package.json",
        "/package-lock.json",
        "/scss/main.scss",
        "/node_modules/sass/package.json",
        "/node_modules/sass/sass.dart.js",
        "/js/../package.json",
        "/css/%2e%2e/package.json",
        "/js/..%5cpackage.json",
        "/../backend/wsgi.py",
    ],
)
def test_other_files_are_not_served(client, path):
    assert client.get(path).status_code == 404


# Conta, dados e desempenho


def test_delete_account_removes_user_and_files(app, client):
    headers = auth_headers(client)
    other = auth_headers(client, "outra@teste.com")
    dataset_id = upload(client, headers).get_json()["id"]
    upload(client, other)
    client.get(f"/api/datasets/{dataset_id}/preview", headers=headers)

    response = client.delete("/api/auth/me", headers=headers)

    assert response.status_code == 204
    assert client.get("/api/auth/me", headers=headers).status_code == 401
    assert len(app.extensions["frame_cache"]) == 0
    with app.app_context():
        assert db.session.scalar(db.select(db.func.count(User.id))) == 1
        assert db.session.scalar(db.select(db.func.count(Dataset.id))) == 1


def test_delete_account_requires_authentication(client):
    assert client.delete("/api/auth/me").status_code == 401


def test_content_is_deferred(app, client):
    upload(client, auth_headers(client))
    with app.app_context():
        assert "content" in inspect(db.session.scalars(db.select(Dataset)).one()).unloaded


def test_frames_are_cached_with_a_small_limit(app, client, monkeypatch):
    headers = auth_headers(client)
    ids = [upload(client, headers).get_json()["id"] for _ in range(6)]
    calls = []
    original = processing.load_csv
    monkeypatch.setattr(processing, "load_csv", lambda raw: calls.append(1) or original(raw))

    for _ in range(3):
        client.get(f"/api/datasets/{ids[0]}/preview", headers=headers)
    assert len(calls) == 1

    for dataset_id in ids:
        client.get(f"/api/datasets/{dataset_id}/preview", headers=headers)
    cache = app.extensions["frame_cache"]
    assert len(cache) == cache.size

    client.delete(f"/api/datasets/{ids[-1]}", headers=headers)
    assert len(cache) == cache.size - 1
    assert client.get(f"/api/datasets/{ids[-1]}/preview", headers=headers).status_code == 404


@pytest.mark.parametrize(
    "path",
    ["preview", "aggregate?group_by=categoria&metric=receita", "timeseries?date=data&metric=receita"],
)
def test_cached_analyses_stay_private(client, path):
    owner = auth_headers(client, "dona@teste.com")
    other = auth_headers(client, "outra@teste.com")
    dataset_id = client.post("/api/datasets/sample", headers=owner).get_json()["id"]

    assert client.get(f"/api/datasets/{dataset_id}/{path}", headers=owner).status_code == 200
    assert client.get(f"/api/datasets/{dataset_id}/{path}", headers=other).status_code == 404


def test_created_at_has_utc_offset(client):
    headers = auth_headers(client)
    created = upload(client, headers).get_json()["created_at"]
    listed = client.get("/api/datasets", headers=headers).get_json()[0]["created_at"]
    assert created.endswith("+00:00")
    assert listed.endswith("+00:00")
