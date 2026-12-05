import secrets
import threading
from pathlib import Path

import pandas as pd
from flask import Blueprint, current_app, g, jsonify, request
from sqlalchemy.exc import IntegrityError
from werkzeug.security import generate_password_hash

from app import processing
from app.auth import issue_token, login_required, writable_account
from app.errors import ApiError, has_control_chars
from app.extensions import analysis_limit, db, demo_limit, upload_limit
from app.models import DEMO_EMAIL, Dataset, User

bp = Blueprint("datasets", __name__, url_prefix="/api/datasets")

MAX_DATASETS_PER_USER = 20
MAX_STORAGE_BYTES_PER_USER = 10 * 1024 * 1024
# O teto é o maior valor da coluna INTEGER; acima disso o banco responderia com erro interno
DATASET_ROUTE = "/<int(max=2147483647):dataset_id>"
SAMPLE_FILE = Path(__file__).parent / "sample_data" / "vendas_exemplo.csv"
SAMPLE_NAME = "Vendas de exemplo"
# Evita que duas visitas simultâneas criem a amostra em duplicidade
_demo_lock = threading.Lock()


def _owned_dataset(dataset_id: int) -> Dataset:
    dataset = db.session.get(Dataset, dataset_id)
    # 404 também para dataset de outra pessoa: não revela que o id existe
    if dataset is None or dataset.user_id != g.user.id:
        raise ApiError("Conjunto de dados não encontrado.", 404)
    return dataset


def _frame(dataset_id: int) -> pd.DataFrame:
    dataset = _owned_dataset(dataset_id)
    # Dono e data entram na chave porque o SQLite pode reaproveitar ids apagados
    key = (dataset.id, dataset.user_id, dataset.created_at)
    return current_app.extensions["frame_cache"].get_or_load(key, lambda: processing.load_csv(dataset.content))


def _create(user: User, name: str, raw: bytes) -> Dataset:
    frame = processing.load_csv(raw)
    dataset = Dataset(
        user_id=user.id,
        name=name[:160],
        row_count=len(frame),
        column_count=len(frame.columns),
        profile=processing.profile(frame),
        content=raw,
    )
    db.session.add(dataset)
    db.session.commit()
    return dataset


def _store(name: str, raw: bytes) -> Dataset:
    # Trava a linha do usuário (no Postgres) para envios simultâneos não furarem os limites
    db.session.execute(db.select(User.id).where(User.id == g.user.id).with_for_update())
    used_bytes = db.func.coalesce(db.func.sum(db.func.length(Dataset.content)), 0)
    total, used = db.session.execute(
        db.select(db.func.count(Dataset.id), used_bytes).where(Dataset.user_id == g.user.id)
    ).one()
    if total >= MAX_DATASETS_PER_USER:
        raise ApiError(f"O limite é de {MAX_DATASETS_PER_USER} conjuntos por conta. Exclua algum para continuar.", 409)
    if used + len(raw) > MAX_STORAGE_BYTES_PER_USER:
        megabytes = MAX_STORAGE_BYTES_PER_USER // (1024 * 1024)
        raise ApiError(f"A conta atingiu a cota de {megabytes} MB em arquivos. Exclua algum para continuar.", 409)
    return _create(g.user, name, raw)


def _demo_user() -> User:
    query = db.select(User).where(User.email == DEMO_EMAIL)
    user = db.session.scalar(query)
    if user is not None:
        return user
    user = User(name="Visitante", email=DEMO_EMAIL, password_hash=generate_password_hash(secrets.token_urlsafe(32)))
    db.session.add(user)
    try:
        db.session.commit()
    except IntegrityError:
        # Outro processo criou a conta primeiro
        db.session.rollback()
        return db.session.scalars(query).one()
    return user


@bp.post("/demo")
@demo_limit
def open_demo():
    """Abre o relatório de exemplo sem cadastro; a conta é somente leitura e não aceita senha."""
    with _demo_lock:
        user = _demo_user()
        raw = SAMPLE_FILE.read_bytes()
        # Só reaproveita a amostra se o conteúdo for exatamente o original
        query = (
            db.select(Dataset)
            .where(Dataset.user_id == user.id, Dataset.name == SAMPLE_NAME, Dataset.content == raw)
            .order_by(Dataset.id)
            .limit(1)
        )
        dataset = db.session.scalar(query) or _create(user, SAMPLE_NAME, raw)
    return jsonify(token=issue_token(user), dataset_id=dataset.id, is_demo=True)


@bp.get("")
@login_required
def list_datasets():
    query = db.select(Dataset).where(Dataset.user_id == g.user.id).order_by(Dataset.created_at.desc())
    return jsonify([dataset.to_summary() for dataset in db.session.scalars(query)])


@bp.post("")
@upload_limit
@login_required
@writable_account
def upload():
    file = request.files.get("file")
    if file is None or not file.filename:
        raise ApiError("Selecione um arquivo CSV.")
    if not file.filename.lower().endswith(".csv"):
        raise ApiError("Envie um arquivo com extensão .csv.")
    name = "".join(char for char in Path(file.filename).stem if not has_control_chars(char)).strip()
    return jsonify(_store(name or "Dados", file.read()).to_summary()), 201


@bp.post("/sample")
@upload_limit
@login_required
@writable_account
def create_sample():
    return jsonify(_store(SAMPLE_NAME, SAMPLE_FILE.read_bytes()).to_summary()), 201


@bp.get(DATASET_ROUTE)
@login_required
def detail(dataset_id: int):
    dataset = _owned_dataset(dataset_id)
    return jsonify({**dataset.to_summary(), "profile": dataset.profile})


@bp.delete(DATASET_ROUTE)
@login_required
@writable_account
def delete(dataset_id: int):
    db.session.delete(_owned_dataset(dataset_id))
    db.session.commit()
    current_app.extensions["frame_cache"].discard(dataset_id)
    return "", 204


@bp.get(f"{DATASET_ROUTE}/preview")
@analysis_limit
@login_required
def preview(dataset_id: int):
    return jsonify(processing.preview(_frame(dataset_id)))


@bp.get(f"{DATASET_ROUTE}/insights")
@analysis_limit
@login_required
def insights(dataset_id: int):
    return jsonify(processing.insights(_frame(dataset_id)))


@bp.get(f"{DATASET_ROUTE}/correlations")
@analysis_limit
@login_required
def correlations(dataset_id: int):
    return jsonify(processing.correlations(_frame(dataset_id)))


@bp.get(f"{DATASET_ROUTE}/histogram")
@analysis_limit
@login_required
def histogram(dataset_id: int):
    return jsonify(processing.histogram(_frame(dataset_id), column=request.args.get("column")))


@bp.get(f"{DATASET_ROUTE}/aggregate")
@analysis_limit
@login_required
def aggregate(dataset_id: int):
    result = processing.aggregate(
        _frame(dataset_id),
        group_by=request.args.get("group_by"),
        metric=request.args.get("metric"),
        operation=request.args.get("op", "sum"),
    )
    return jsonify(result)


@bp.get(f"{DATASET_ROUTE}/timeseries")
@analysis_limit
@login_required
def timeseries(dataset_id: int):
    result = processing.timeseries(
        _frame(dataset_id),
        date_column=request.args.get("date"),
        metric=request.args.get("metric"),
        operation=request.args.get("op", "sum"),
    )
    return jsonify(result)
