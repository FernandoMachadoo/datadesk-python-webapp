import pytest
from sqlalchemy.pool import StaticPool

from app import create_app

TEST_SECRET = "segredo-de-teste-com-tamanho-suficiente"
ENVIRONMENT = ("RENDER", "APP_ENV", "DATABASE_URL", "JWT_SECRET", "FRONTEND_ORIGINS", "TRUSTED_PROXY_COUNT")


@pytest.fixture(autouse=True)
def clean_environment(monkeypatch):
    # Variáveis da máquina de quem roda os testes não podem mudar o resultado
    for name in ENVIRONMENT:
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def make_app(clean_environment):
    def factory(**overrides):
        return create_app(
            {
                "TESTING": True,
                "SQLALCHEMY_DATABASE_URI": "sqlite://",
                "SQLALCHEMY_ENGINE_OPTIONS": {
                    "poolclass": StaticPool,
                    "connect_args": {"check_same_thread": False},
                },
                "JWT_SECRET": TEST_SECRET,
                "RATELIMIT_ENABLED": False,
                **overrides,
            }
        )

    return factory


@pytest.fixture
def app(make_app):
    return make_app()


@pytest.fixture
def client(app):
    return app.test_client()


def auth_headers(client, email: str = "pessoa@teste.com") -> dict[str, str]:
    response = client.post(
        "/api/auth/register", json={"name": "Pessoa Teste", "email": email, "password": "senha-segura"}
    )
    assert response.status_code == 201
    return {"Authorization": f"Bearer {response.get_json()['token']}"}
