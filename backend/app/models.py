from datetime import datetime, timezone

from app.extensions import db

# A demonstração é identificada só por este e-mail, e o domínio é reservado
RESERVED_EMAIL_DOMAIN = "datadesk.dev"
DEMO_EMAIL = f"demo@{RESERVED_EMAIL_DOMAIN}"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def as_utc(value: datetime) -> datetime:
    # O SQLite devolve datas sem fuso; tudo é gravado em UTC
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(255), nullable=False, unique=True, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    datasets = db.relationship("Dataset", back_populates="user", cascade="all, delete-orphan")

    @property
    def is_demo(self) -> bool:
        return self.email == DEMO_EMAIL

    def to_dict(self) -> dict:
        return {"id": self.id, "name": self.name, "email": self.email, "is_demo": self.is_demo}


class Dataset(db.Model):
    __tablename__ = "datasets"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name = db.Column(db.String(160), nullable=False)
    row_count = db.Column(db.Integer, nullable=False)
    column_count = db.Column(db.Integer, nullable=False)
    profile = db.Column(db.JSON, nullable=False)
    # CSV original: os arquivos têm no máximo 2 MB, e reprocessar evita uma tabela por upload.
    # Carregado só quando usado, para a listagem não trazer os arquivos inteiros
    content = db.deferred(db.Column(db.LargeBinary, nullable=False))
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    user = db.relationship("User", back_populates="datasets")

    def to_summary(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "row_count": self.row_count,
            "column_count": self.column_count,
            "completeness_pct": self.profile["completeness_pct"],
            "created_at": as_utc(self.created_at).isoformat(),
        }
