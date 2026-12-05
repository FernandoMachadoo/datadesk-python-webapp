"""Leitura, tipagem e análise de arquivos CSV."""

import codecs
import csv
import io
import math
import re
from typing import Any, cast

import numpy as np
import pandas as pd

from app.errors import ApiError

MAX_ROWS = 50_000
MAX_COLUMNS = 60
# Largura bruta tolerada: planilhas costumam exportar colunas vazias à direita, descartadas depois
MAX_RAW_COLUMNS = 4 * MAX_COLUMNS
MAX_CELLS = 600_000
# Acima disso somas e correlações estouram o float e gerariam JSON inválido
MAX_MAGNITUDE = 1e100
CATEGORY_MAX_UNIQUE = 50
# Parcela mínima de valores preenchidos que precisa converter para o tipo ser aceito
TYPE_THRESHOLD = 0.9
DATE_FORMATS = ("ISO8601", "%d/%m/%Y", "%d-%m-%Y")
OPERATIONS = ("sum", "mean", "count")
METRIC_HINTS = ("receita", "faturamento", "vendas", "valor", "total", "revenue", "sales", "amount")
MAX_CORRELATION_COLUMNS = 8
MIN_CORRELATION = 0.5
TREND_WINDOW = 3
HISTOGRAM_QUANTILE = 0.95
SEPARATORS = ",;\t|"
SNIFF_SAMPLE = 8192
# Dias de folga em relação ao último dia típico antes de considerar o mês final incompleto
PARTIAL_MONTH_TOLERANCE = 5
# Se mais que isso "foge do padrão", não é exceção: é a própria distribuição
MAX_OUTLIER_SHARE = 0.1
NA_VALUES = frozenset(
    ("", "#N/A", "#N/A N/A", "#NA", "-1.#IND", "-1.#QNAN", "-NaN", "-nan", "1.#IND", "1.#QNAN")
    + ("<NA>", "N/A", "NA", "NULL", "NaN", "None", "n/a", "nan", "null")
)

BR_NUMBER = re.compile(r"^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+,\d+$")
# CEP, códigos e documentos: converter para número apagaria o zero à esquerda
LEADING_ZERO = r"0\d+"
SPACED_SIGN = re.compile(r"^([+-])\s+")
# Exige separadores: sem isso o formato ISO aceitaria "2024" como data
DATE_LIKE = r"^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}"


def _decode(raw: bytes) -> str:
    if raw.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        try:
            return raw.decode("utf-16")
        except UnicodeDecodeError as error:
            raise ApiError("Não foi possível ler o arquivo. Salve-o como CSV em UTF-8.") from error
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        # Excel em português costuma exportar em Windows-1252
        return raw.decode("cp1252", errors="replace")


def _detect_separator(text: str) -> str:
    header = next((line for line in io.StringIO(text) if line.strip()), "")
    present = [separator for separator in SEPARATORS if separator in header]
    if not present:
        # Arquivo de uma coluna: vírgulas decimais nas linhas não podem dividi-la
        return "\x1f"
    # Só separadores reais: sem esse limite, um arquivo seria cortado em uma letra qualquer
    try:
        sniffed = csv.Sniffer().sniff(text[:SNIFF_SAMPLE], delimiters=SEPARATORS).delimiter
    except csv.Error:
        sniffed = ","
    return sniffed if sniffed in present else max(present, key=header.count)


def _too_many_columns() -> ApiError:
    return ApiError(f"O limite é de {MAX_COLUMNS} colunas.")


def _read_rows(text: str) -> tuple[list[str], list[list[str]]]:
    """Lê linha a linha, interrompendo assim que um limite é ultrapassado."""
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=_detect_separator(text), skipinitialspace=True, strict=True)
    header: list[str] = []
    rows: list[list[str]] = []
    try:
        for row in reader:
            if not any(cell.strip() for cell in row):
                continue
            if not header:
                if len(row) > MAX_RAW_COLUMNS:
                    raise _too_many_columns()
                header = row
                continue
            width = len(header)
            if len(row) > width and any(cell.strip() for cell in row[width:]):
                raise ApiError("Há linhas com mais campos do que o cabeçalho. Confira se é um CSV válido.")
            if len(rows) >= MAX_ROWS:
                raise ApiError(f"O limite é de {MAX_ROWS:,} linhas.".replace(",", "."))
            if (len(rows) + 1) * width > MAX_CELLS:
                raise ApiError(f"O limite é de {MAX_CELLS:,} células (linhas x colunas).".replace(",", "."))
            rows.append(row[:width] + [""] * (width - len(row)))
    except csv.Error as error:
        raise ApiError("Não foi possível ler o arquivo. Confira se é um CSV válido.") from error
    return header, rows


def _unique_names(headers: list[tuple[int, str]]) -> list[str]:
    """Nomeia colunas sem cabeçalho e desambigua repetidos (a, a_2, a_3)."""
    used: set[str] = set()
    names = []
    for position, header in headers:
        base = header.strip() or f"coluna_{position + 1}"
        name, suffix = base, 2
        while name in used:
            name, suffix = f"{base}_{suffix}", suffix + 1
        used.add(name)
        names.append(name)
    return names


def _to_number(value: str, brazilian: bool) -> float | None:
    """None quando não é número; NaN quando é número sem representação utilizável (inf, 1e999)."""
    text = value.strip().replace("R$", "").replace("%", "").strip()
    text = SPACED_SIGN.sub(r"\1", text)
    if brazilian and BR_NUMBER.match(text):
        text = text.replace(".", "").replace(",", ".")
    try:
        number = float(text)
    except ValueError:
        return None
    return number if math.isfinite(number) and abs(number) <= MAX_MAGNITUDE else math.nan


def _coerce_numeric(series: pd.Series) -> pd.Series | None:
    filled = series.dropna().astype(str)
    if filled.empty or filled.str.strip().str.fullmatch(LEADING_ZERO).any():
        return None
    # "1.234" sozinho é ambíguo: a presença de vírgula na coluna define o formato
    brazilian = bool(filled.str.contains(",", regex=False).any())
    converted = [_to_number(value, brazilian) for value in filled]
    if sum(value is not None for value in converted) / len(converted) < TYPE_THRESHOLD:
        return None
    numbers = [math.nan if value is None else value for value in converted]
    return pd.Series(numbers, index=filled.index, dtype=float).reindex(series.index)


def _coerce_date(series: pd.Series) -> pd.Series | None:
    filled = series.dropna().astype(str).str.strip()
    if filled.empty or filled.str.match(DATE_LIKE).mean() < TYPE_THRESHOLD:
        return None
    for date_format in DATE_FORMATS:
        parsed = pd.to_datetime(filled, format=date_format, errors="coerce", utc=True)
        if parsed.notna().mean() >= TYPE_THRESHOLD:
            return parsed.reindex(series.index).dt.tz_localize(None)
    return None


def load_csv(raw: bytes) -> pd.DataFrame:
    """Lê o CSV e converte as colunas para número ou data quando possível."""
    text = _decode(raw)
    if "\0" in text:
        raise ApiError("O arquivo parece binário. Envie um CSV de texto (UTF-8).")
    if not text.strip():
        raise ApiError("O arquivo está vazio.")

    header, rows = _read_rows(text)
    if not rows:
        raise ApiError("O arquivo não tem linhas de dados.")

    columns = [[np.nan if cell in NA_VALUES else cell for cell in column] for column in zip(*rows, strict=True)]
    kept = [position for position, column in enumerate(columns) if any(isinstance(cell, str) for cell in column)]
    if len(kept) > MAX_COLUMNS:
        raise _too_many_columns()

    names = _unique_names([(position, header[position]) for position in kept])
    data = {name: pd.Series(columns[position], dtype=object) for name, position in zip(names, kept, strict=True)}
    frame = pd.DataFrame(data).dropna(how="all").reset_index(drop=True)
    if frame.empty:
        raise ApiError("O arquivo não tem linhas de dados.")

    for name in names:
        converted = _coerce_date(frame[name])
        if converted is None:
            converted = _coerce_numeric(frame[name])
        if converted is not None:
            frame[name] = converted
    return frame


def column_type(series: pd.Series) -> str:
    if pd.api.types.is_datetime64_any_dtype(series):
        return "date"
    if pd.api.types.is_numeric_dtype(series):
        return "number"
    return "category" if series.nunique() <= CATEGORY_MAX_UNIQUE else "text"


def _round(value: Any) -> float | None:
    if pd.isna(value) or not math.isfinite(value):
        return None
    return round(float(value), 2)


def _profile_column(name: str, series: pd.Series) -> dict[str, Any]:
    kind = column_type(series)
    missing = int(series.isna().sum())
    column: dict[str, Any] = {
        "name": name,
        "type": kind,
        "missing": missing,
        "missing_pct": round(missing / len(series) * 100, 1),
        "unique": int(series.nunique()),
    }

    if kind == "number":
        values = series.dropna()
        column["stats"] = {
            "min": _round(values.min()),
            "max": _round(values.max()),
            "mean": _round(values.mean()),
            "median": _round(values.median()),
            "sum": _round(values.sum()),
        }
    elif kind == "date":
        column["range"] = {
            "start": series.min().date().isoformat(),
            "end": series.max().date().isoformat(),
        }
    else:
        top = series.value_counts().head(5)
        column["top"] = [{"value": str(value), "count": int(count)} for value, count in top.items()]
    return column


def profile(frame: pd.DataFrame) -> dict[str, Any]:
    cells = frame.size
    return {
        "rows": len(frame),
        "columns": [_profile_column(str(name), frame[name]) for name in frame.columns],
        "duplicate_rows": int(frame.duplicated().sum()),
        "completeness_pct": round(float(1 - frame.isna().sum().sum() / cells) * 100, 1),
    }


def _require_column(frame: pd.DataFrame, name: str | None, *allowed: str) -> str:
    if name is None or name not in frame.columns:
        raise ApiError(f"Coluna não encontrada: {name}")
    if column_type(frame[name]) not in allowed:
        raise ApiError(f"A coluna {name} não pode ser usada nesta análise.")
    return name


def _apply(grouped: Any, metric: str | None, operation: str) -> pd.Series:
    if operation not in OPERATIONS:
        raise ApiError("Operação inválida. Use sum, mean ou count.")
    result: pd.Series = grouped.size() if operation == "count" else getattr(grouped[metric], operation)()
    return result


def aggregate(
    frame: pd.DataFrame, group_by: str | None, metric: str | None, operation: str, limit: int = 12
) -> list[dict[str, Any]]:
    group_by = _require_column(frame, group_by, "category", "text")
    if operation != "count":
        _require_column(frame, metric, "number")

    result = _apply(frame.groupby(group_by), metric, operation).sort_values(ascending=False).head(limit)
    return [{"label": str(label), "value": _round(value)} for label, value in result.items()]


def timeseries(frame: pd.DataFrame, date_column: str | None, metric: str | None, operation: str) -> list[dict[str, Any]]:
    date_column = _require_column(frame, date_column, "date")
    if operation != "count":
        _require_column(frame, metric, "number")

    periods = frame[date_column].dt.to_period("M")
    result = _apply(frame.groupby(periods), metric, operation).sort_index()
    return [{"period": str(period), "value": _round(value)} for period, value in result.items()]


def histogram(frame: pd.DataFrame, column: str | None, bins: int = 14) -> dict[str, Any]:
    column = _require_column(frame, column, "number")
    values = frame[column].dropna()
    # Poucos valores extremos achatariam todo o resto: a cauda entra na última faixa
    limit = values.quantile(HISTOGRAM_QUANTILE)
    clipped = values.clip(upper=limit).to_numpy(dtype=float)
    try:
        counts, edges = np.histogram(clipped, bins=bins)
    except ValueError:
        # Amplitude menor que a precisão do float nessa grandeza: não há como subdividir
        counts, edges = np.array([clipped.size]), np.array([clipped.min(), clipped.max()])
    return {
        "column": column,
        "mean": _round(values.mean()),
        "median": _round(values.median()),
        "above": int((values > limit).sum()),
        "bins": [
            {"start": _round(edges[index]), "end": _round(edges[index + 1]), "count": int(count)}
            for index, count in enumerate(counts)
        ],
    }


def _numeric_columns(frame: pd.DataFrame) -> list[str]:
    # Coluna constante não tem correlação definida e só produziria vazios
    return [str(name) for name in frame.columns if column_type(frame[name]) == "number" and frame[name].nunique() > 1]


def correlations(frame: pd.DataFrame) -> dict[str, Any]:
    columns = _numeric_columns(frame)[:MAX_CORRELATION_COLUMNS]
    matrix = frame[columns].corr() if len(columns) >= 2 else pd.DataFrame()
    return {
        "columns": columns if len(columns) >= 2 else [],
        "matrix": [[_round(value) for value in row] for row in matrix.values.tolist()],
    }


def _number(value: float, digits: int = 0) -> str:
    text = f"{value:,.{digits}f}"
    return text.replace(",", "\0").replace(".", ",").replace("\0", ".")


def _sentence(text: str) -> str:
    # str.capitalize() rebaixaria o resto do texto, e nomes de coluna devem manter a grafia
    return text[:1].upper() + text[1:]


def _pick_metric(frame: pd.DataFrame) -> str | None:
    columns = _numeric_columns(frame)
    for hint in METRIC_HINTS:
        for name in columns:
            if hint in name.lower():
                return name
    return max(columns, key=lambda name: float(frame[name].abs().sum()), default=None)


def _pick_dimension(frame: pd.DataFrame) -> str | None:
    candidates = [str(name) for name in frame.columns if column_type(frame[name]) == "category" and frame[name].nunique() >= 2]
    # Poucas categorias contam uma história mais clara do que muitas
    return min(candidates, key=lambda name: frame[name].nunique(), default=None)


def _pick_date(frame: pd.DataFrame) -> str | None:
    return next((str(name) for name in frame.columns if column_type(frame[name]) == "date"), None)


def _concentration(frame: pd.DataFrame, metric: str, dimension: str) -> dict[str, str] | None:
    totals = frame.groupby(dimension)[metric].sum().sort_values(ascending=False)
    total = totals.sum()
    # Com grupos negativos a "fatia do total" passa de 100% e deixa de fazer sentido
    if total <= 0 or len(totals) < 2 or (totals < 0).any():
        return None
    leader, value = totals.index[0], totals.iloc[0]
    share = value / total * 100
    return {
        "kind": "concentration",
        "headline": f"{leader} concentra {_number(share)}% de {metric}",
        "detail": (
            f"Somando {_number(value)} de um total de {_number(total)}. "
            f"O segundo lugar, {totals.index[1]}, responde por {_number(totals.iloc[1] / total * 100)}%."
        ),
    }


def _monthly_totals(frame: pd.DataFrame, metric: str, date_column: str) -> tuple[pd.Series, pd.Period | None]:
    """Soma por mês de calendário (meses sem registro valem zero) e separa o mês final incompleto."""
    dated = frame.dropna(subset=[date_column])
    if dated.empty:
        return pd.Series(dtype=float), None
    periods = dated[date_column].dt.to_period("M")
    monthly = dated.groupby(periods)[metric].sum().sort_index()
    last_days = dated[date_column].dt.day.groupby(periods).max().sort_index()
    partial: pd.Period | None = None
    if len(last_days) > 1:
        final = monthly.index[-1]
        # Compara com o hábito do próprio arquivo: dados mensais datados no dia 1 não são "parciais"
        typical = min(float(last_days.iloc[:-1].median()), float(final.days_in_month))
        if last_days.iloc[-1] < typical - PARTIAL_MONTH_TOLERANCE:
            partial = final
    monthly = monthly.reindex(pd.period_range(monthly.index[0], monthly.index[-1], freq="M"), fill_value=0.0)
    if partial is not None:
        monthly = monthly.iloc[:-1]
    return monthly, partial


def _trend(frame: pd.DataFrame, metric: str, date_column: str) -> list[dict[str, str]]:
    monthly, partial = _monthly_totals(frame, metric, date_column)
    if len(monthly) < TREND_WINDOW * 2:
        return []

    recent = monthly.iloc[-TREND_WINDOW:].sum()
    before = monthly.iloc[-TREND_WINDOW * 2 : -TREND_WINDOW].sum()
    note = f" O mês {partial.strftime('%m/%Y')}, ainda incompleto, ficou de fora." if partial is not None else ""
    found = []
    if before > 0 and recent >= 0:
        change = (recent - before) / before * 100
        verb = "subiu" if change >= 0 else "caiu"
        found.append(
            {
                "kind": "trend",
                "headline": f"{_sentence(metric)} {verb} {_number(abs(change))}% nos últimos {TREND_WINDOW} meses",
                "detail": (
                    f"Foram {_number(recent)} no período mais recente, "
                    f"contra {_number(before)} nos {TREND_WINDOW} meses anteriores.{note}"
                ),
            }
        )

    peak = cast(pd.Period, monthly.idxmax())
    best, average = monthly.max(), monthly.mean()
    detail = f"Registrou {_number(best)} de {metric}"
    # Percentual sobre média zero ou negativa não tem leitura possível
    if average > 0:
        detail += f", {_number((best / average - 1) * 100)}% acima da média mensal"
    found.append({"kind": "peak", "headline": f"O melhor mês foi {peak.strftime('%m/%Y')}", "detail": f"{detail}.{note}"})
    return found


def _strongest_correlation(frame: pd.DataFrame) -> dict[str, str] | None:
    columns = _numeric_columns(frame)[:MAX_CORRELATION_COLUMNS]
    if len(columns) < 2:
        return None

    matrix = frame[columns].corr()
    values = matrix.to_numpy(dtype=float)
    pairs = [(abs(float(values[i, j])), columns[i], columns[j], float(values[i, j])) for i in range(len(columns)) for j in range(i)]
    strength, first, second, value = max((pair for pair in pairs if not math.isnan(pair[0])), default=(0.0, "", "", 0.0))
    if strength < MIN_CORRELATION:
        return None
    direction = "sobem juntas" if value > 0 else "andam em sentidos opostos"
    return {
        "kind": "correlation",
        "headline": f"{_sentence(first)} e {second} {direction}",
        "detail": f"A correlação entre as duas colunas é de {_number(value, 2)}. Isso indica relação, não necessariamente causa.",
    }


def _outliers(frame: pd.DataFrame, metric: str) -> dict[str, str] | None:
    values = frame[metric].dropna()
    first, third = values.quantile(0.25), values.quantile(0.75)
    limit = third + 1.5 * (third - first)
    extreme = values[values > limit]
    if extreme.empty or len(extreme) > len(values) * MAX_OUTLIER_SHARE:
        return None
    single = len(extreme) == 1
    subject = "1 registro foge" if single else f"{_number(len(extreme))} registros fogem"
    threshold = _number(limit, 0 if abs(limit) >= 100 or float(limit).is_integer() else 2)
    detail = f"{'Está' if single else 'Estão'} acima de {threshold}"
    # A fatia do total só existe quando nada se cancela, ou seja, sem valores negativos
    if (values >= 0).all() and values.sum() > 0:
        share = extreme.sum() / values.sum() * 100
        detail += f" e {'responde' if single else 'respondem'} por {_number(share)}% do total da coluna"
    return {"kind": "outliers", "headline": f"{subject} do padrão em {metric}", "detail": f"{detail}."}


def _quality(frame: pd.DataFrame) -> dict[str, str]:
    missing = frame.isna().sum()
    worst = str(missing.idxmax())
    duplicates = int(frame.duplicated().sum())
    if missing[worst] == 0 and duplicates == 0:
        return {"kind": "quality", "headline": "Os dados estão completos", "detail": "Nenhuma célula vazia e nenhuma linha duplicada."}

    parts = []
    if missing[worst] > 0:
        noun = "valor vazio" if missing[worst] == 1 else "valores vazios"
        parts.append(f"{worst} tem {_number(missing[worst])} {noun} ({_number(missing[worst] / len(frame) * 100, 1)}%)")
    if duplicates:
        parts.append(f"há {_number(duplicates)} linhas duplicadas")
    return {"kind": "quality", "headline": "Vale revisar antes de decidir", "detail": f"{_sentence(' e '.join(parts))}."}


def insights(frame: pd.DataFrame) -> list[dict[str, str]]:
    """Escreve os achados mais relevantes do arquivo em frases prontas para leitura."""
    metric, dimension, date_column = _pick_metric(frame), _pick_dimension(frame), _pick_date(frame)
    found: list[dict[str, str] | None] = []
    if metric and dimension:
        found.append(_concentration(frame, metric, dimension))
    if metric and date_column:
        found.extend(_trend(frame, metric, date_column))
    found.append(_strongest_correlation(frame))
    if metric:
        found.append(_outliers(frame, metric))
    found.append(_quality(frame))
    return [item for item in found if item]


def preview(frame: pd.DataFrame, limit: int = 20) -> dict[str, Any]:
    head = frame.head(limit).copy()
    for column in head.columns:
        if pd.api.types.is_datetime64_any_dtype(head[column]):
            head[column] = head[column].dt.strftime("%Y-%m-%d")
    rows = head.astype(object).where(head.notna(), None).values.tolist()
    return {"columns": list(head.columns), "rows": rows}
