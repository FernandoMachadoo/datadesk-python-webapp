import json
import time

import pytest

from app import processing
from app.errors import ApiError

CSV_BR = b"""data;regiao;valor
01/02/2025;Sul;1.234,50
15/02/2025;Sul;100,00
03/03/2025;Norte;R$ 50,25
20/03/2025;;10,00
"""


def test_detects_semicolon_brazilian_numbers_and_dates():
    frame = processing.load_csv(CSV_BR)

    assert processing.column_type(frame["data"]) == "date"
    assert processing.column_type(frame["valor"]) == "number"
    assert processing.column_type(frame["regiao"]) == "category"
    assert frame["valor"].tolist() == [1234.5, 100.0, 50.25, 10.0]
    assert frame["data"].iloc[0].month == 2


def test_reads_windows_1252_files():
    frame = processing.load_csv("cidade,total\nSão Paulo,10\nBrasília,20\n".encode("cp1252"))
    assert frame["cidade"].tolist() == ["São Paulo", "Brasília"]


def test_dot_decimal_stays_decimal():
    frame = processing.load_csv(b"preco,nome\n10.5,a\n20.25,b\n")
    assert frame["preco"].tolist() == [10.5, 20.25]


def test_single_column_file_keeps_its_header():
    frame = processing.load_csv(b"valor\n10\n20\n30\n")
    assert list(frame.columns) == ["valor"]


def test_detects_tab_and_pipe_separators():
    assert list(processing.load_csv(b"a\tb\n1\t2\n3\t4\n").columns) == ["a", "b"]
    assert list(processing.load_csv(b"a|b\n1|2\n3|4\n").columns) == ["a", "b"]


def test_four_digit_numbers_are_not_mistaken_for_years():
    frame = processing.load_csv(b"total,nome\n1900,a\n2024,b\n1999,c\n")
    assert processing.column_type(frame["total"]) == "number"


def test_dot_is_decimal_when_column_has_no_commas():
    frame = processing.load_csv(b"taxa,nome\n1.234,a\n0.5,b\n")
    assert frame["taxa"].tolist() == [1.234, 0.5]


def test_dot_is_thousands_separator_when_column_uses_commas():
    frame = processing.load_csv(b"valor;nome\n1.234;a\n10,50;b\n")
    assert frame["valor"].tolist() == [1234.0, 10.5]


def test_empty_file_is_rejected():
    with pytest.raises(ApiError):
        processing.load_csv(b"   ")


def test_header_only_file_is_rejected():
    with pytest.raises(ApiError):
        processing.load_csv(b"a,b,c\n")


def test_profile_reports_missing_values_and_stats():
    result = processing.profile(processing.load_csv(CSV_BR))
    columns = {column["name"]: column for column in result["columns"]}

    assert result["rows"] == 4
    assert columns["regiao"]["missing"] == 1
    assert columns["regiao"]["missing_pct"] == 25.0
    assert columns["valor"]["stats"]["sum"] == 1394.75
    assert columns["data"]["range"] == {"start": "2025-02-01", "end": "2025-03-20"}


def test_aggregate_sums_and_sorts_descending():
    frame = processing.load_csv(CSV_BR)
    result = processing.aggregate(frame, "regiao", "valor", "sum")
    assert result == [{"label": "Sul", "value": 1334.5}, {"label": "Norte", "value": 50.25}]


def test_aggregate_count_does_not_need_metric():
    frame = processing.load_csv(CSV_BR)
    result = processing.aggregate(frame, "regiao", None, "count")
    assert result[0] == {"label": "Sul", "value": 2}


def test_aggregate_rejects_invalid_columns_and_operations():
    frame = processing.load_csv(CSV_BR)
    with pytest.raises(ApiError):
        processing.aggregate(frame, "inexistente", "valor", "sum")
    with pytest.raises(ApiError):
        processing.aggregate(frame, "regiao", "regiao", "sum")
    with pytest.raises(ApiError):
        processing.aggregate(frame, "regiao", "valor", "drop")


def test_timeseries_groups_by_month():
    frame = processing.load_csv(CSV_BR)
    result = processing.timeseries(frame, "data", "valor", "sum")
    assert result == [{"period": "2025-02", "value": 1334.5}, {"period": "2025-03", "value": 60.25}]


SALES = "\n".join(
    ["mes,regiao,receita,custo"]
    + [f"2025-{month:02d}-10,{'Sul' if month % 4 else 'Norte'},{month * 100},{month * 40}" for month in range(1, 13)]
).encode()


def kinds(frame):
    return {item["kind"]: item for item in processing.insights(frame)}


def test_insights_describe_concentration_trend_and_peak():
    found = kinds(processing.load_csv(SALES))

    assert found["concentration"]["headline"] == "Sul concentra 69% de receita"
    assert found["trend"]["headline"] == "Receita subiu 38% nos últimos 3 meses"
    assert found["peak"]["headline"] == "O melhor mês foi 12/2025"


def test_insights_report_strong_correlation():
    found = kinds(processing.load_csv(SALES))
    assert found["correlation"]["headline"] == "Custo e receita sobem juntas"


def test_insights_skip_trend_without_enough_months():
    found = kinds(processing.load_csv(CSV_BR))
    assert "trend" not in found


def test_insights_flag_outliers():
    rows = "\n".join(["valor,grupo"] + ["10,a" for _ in range(30)] + ["9000,b"]).encode()
    found = kinds(processing.load_csv(rows))
    assert found["outliers"]["headline"] == "1 registro foge do padrão em valor"


def test_insights_report_quality_problems_and_clean_files():
    assert "1 valor vazio" in kinds(processing.load_csv(CSV_BR))["quality"]["detail"]
    assert kinds(processing.load_csv(SALES))["quality"]["headline"] == "Os dados estão completos"


def test_histogram_counts_every_value():
    result = processing.histogram(processing.load_csv(SALES), "receita", bins=4)

    assert sum(item["count"] for item in result["bins"]) == 12
    assert result["median"] == 650.0


def test_histogram_groups_extreme_values_in_the_last_bin():
    rows = "\n".join(["valor"] + [str(value) for value in range(1, 100)] + ["1000000"]).encode()
    result = processing.histogram(processing.load_csv(rows), "valor", bins=5)

    assert sum(item["count"] for item in result["bins"]) == 100
    assert result["bins"][-1]["end"] < 1000
    assert result["above"] == 5


def test_histogram_rejects_text_columns():
    with pytest.raises(ApiError):
        processing.histogram(processing.load_csv(SALES), "regiao")


def test_correlation_matrix_is_symmetric():
    result = processing.correlations(processing.load_csv(SALES))

    assert result["columns"] == ["receita", "custo"]
    assert result["matrix"][0][1] == result["matrix"][1][0] == 1.0


def test_correlations_ignore_constant_columns():
    frame = processing.load_csv(b"a,b,c\n1,5,x\n2,5,y\n3,5,z\n")
    assert processing.correlations(frame) == {"columns": [], "matrix": []}


def test_preview_replaces_missing_values_with_none():
    result = processing.preview(processing.load_csv(CSV_BR), limit=4)
    assert result["rows"][3][1] is None
    assert result["rows"][0][0] == "2025-02-01"


def everything(frame):
    """Serializa todas as análises como a API faria, recusando NaN e Infinity."""
    names = list(frame.columns)
    numbers = [name for name in names if processing.column_type(frame[name]) == "number"]
    payload = [
        processing.profile(frame),
        processing.preview(frame),
        processing.insights(frame),
        processing.correlations(frame),
        [processing.histogram(frame, name) for name in numbers],
    ]
    return json.dumps(payload, allow_nan=False)


def csv_bytes(*lines):
    return "\n".join(lines).encode()


def test_colliding_and_empty_headers_are_disambiguated():
    frame = processing.load_csv(b"a, a ,,a_2,\n1,2,3,4,5\n6,7,8,9,10\n")
    assert list(frame.columns) == ["a", "a_2", "coluna_3", "a_2_2", "coluna_5"]
    everything(frame)


def test_empty_trailing_columns_are_dropped():
    frame = processing.load_csv(b"a;b;;;\n1;2;;;\n3;4;;;\n")
    assert list(frame.columns) == ["a", "b"]


@pytest.mark.parametrize("token", ["inf", "-Infinity", "1e999", "1e308"])
def test_non_finite_numbers_become_empty(token):
    frame = processing.load_csv(csv_bytes("valor,b", f"{token},1", "10,2", "20,3"))
    assert processing.column_type(frame["valor"]) == "number"
    assert frame["valor"].isna().tolist() == [True, False, False]
    everything(frame)


def test_column_with_only_infinite_values_stays_valid_json():
    everything(processing.load_csv(csv_bytes("valor,b", "inf,1", "1e999,2")))


def test_histogram_survives_large_identical_values():
    result = processing.histogram(processing.load_csv(csv_bytes("v,b", "1e30,a", "1e30,b")), "v")
    assert sum(item["count"] for item in result["bins"]) == 2


def test_concentration_is_omitted_with_negative_groups():
    frame = processing.load_csv(csv_bytes("grupo,valor", "a,100", "b,-50", "c,10"))
    assert "concentration" not in kinds(frame)


def monthly_csv(rows):
    return processing.load_csv(csv_bytes("data,valor", *(f"{day},{value}" for day, value in rows)))


def test_peak_has_no_percentage_when_average_is_not_positive():
    frame = monthly_csv([(f"2025-{month:02d}-01", -100 + month) for month in range(1, 7)])
    detail = kinds(frame)["peak"]["detail"]
    assert "%" not in detail and "média" not in detail


def test_trend_uses_calendar_months():
    rows = [(1, 100), (2, 100), (3, 100), (4, 300), (8, 100), (9, 101)]
    found = kinds(monthly_csv([(f"2025-{month:02d}-01", value) for month, value in rows]))
    # jul-set (201, com julho vazio) contra abr-jun (300)
    assert found["trend"]["headline"] == "Valor caiu 33% nos últimos 3 meses"


def test_trend_ignores_partial_final_month():
    rows = [(f"2025-{month:02d}-{day:02d}", day) for month in range(1, 7) for day in (5, 15, 28)]
    found = kinds(monthly_csv([*rows, ("2025-07-03", 10)]))
    assert found["trend"]["headline"] == "Valor subiu 0% nos últimos 3 meses"
    assert "07/2025" in found["trend"]["detail"]


def test_monthly_data_dated_on_first_day_is_not_partial():
    found = kinds(monthly_csv([(f"2025-{month:02d}-01", month) for month in range(1, 7)]))
    assert "incompleto" not in found["trend"]["detail"]


def test_outliers_are_omitted_when_they_are_too_common():
    frame = processing.load_csv(csv_bytes("valor,g", *(["0,a"] * 8), *(["100,b"] * 2)))
    assert "outliers" not in kinds(frame)


def test_outliers_omit_share_with_negative_values():
    frame = processing.load_csv(csv_bytes("valor,g", *(["-10,a"] * 30), "900,b"))
    detail = kinds(frame)["outliers"]["detail"]
    assert detail.startswith("Está acima de") and "%" not in detail


def test_leading_zeros_stay_text():
    frame = processing.load_csv(b"cep;valor\n01310;0\n04567;0,5\n")
    assert frame["cep"].tolist() == ["01310", "04567"]
    assert frame["valor"].tolist() == [0.0, 0.5]


def test_negative_currency_becomes_number():
    frame = processing.load_csv(b"valor;n\n-R$ 1.234,50;a\nR$ -2,00;b\n- R$ 3,00;c\n")
    assert frame["valor"].tolist() == [-1234.5, -2.0, -3.0]


def test_single_column_with_decimal_commas_is_not_split():
    frame = processing.load_csv(b"valor\n10,50\n20,25\n")
    assert frame["valor"].tolist() == [10.5, 20.25]


@pytest.mark.parametrize("encoding", ["utf-16", "utf-16-be"])
def test_reads_utf16_with_bom(encoding):
    text = "cidade;total\nSão Paulo;10\n"
    bom = "\ufeff" if encoding == "utf-16-be" else ""
    frame = processing.load_csv((bom + text).encode(encoding))
    assert frame["cidade"].tolist() == ["São Paulo"]


@pytest.mark.parametrize("raw", [b"a,b\n1,\x002\n", "a,b\n1,2\n".encode("utf-16-le"), b"\xff\xfea"])
def test_binary_and_broken_files_are_rejected(raw):
    with pytest.raises(ApiError):
        processing.load_csv(raw)


@pytest.mark.parametrize("raw", [b'a,b\n"1,2\n', b"a,b\n1,2,3\n"])
def test_malformed_csv_is_rejected(raw):
    with pytest.raises(ApiError):
        processing.load_csv(raw)


TWO_MB = 2 * 1024 * 1024


@pytest.mark.parametrize(
    ("raw", "message"),
    [
        (b"a,b\n" + b"1,2\n" * (TWO_MB // 4), "linhas"),
        (b"a," * (TWO_MB // 2) + b"a\n1\n", "colunas"),
        (",".join(f"c{i}" for i in range(60)).encode() + b"\n" + (b"1," * 59 + b"1\n") * (TWO_MB // 120), "células"),
        (b'a,b\n"' + b'x",",' * (TWO_MB // 5), "CSV"),
    ],
    ids=["rows", "columns", "cells", "quotes"],
)
def test_limits_reject_large_files_quickly(raw, message):
    started = time.perf_counter()
    with pytest.raises(ApiError, match=message):
        processing.load_csv(raw)
    assert time.perf_counter() - started < 1


def test_too_many_non_empty_columns_are_rejected():
    header = ",".join(f"c{i}" for i in range(61))
    with pytest.raises(ApiError, match="colunas"):
        processing.load_csv(csv_bytes(header, ",".join("1" * 61)))
