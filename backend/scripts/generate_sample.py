"""Gera o CSV de vendas usado no botão "dados de exemplo".

Uso: python scripts/generate_sample.py
"""

import csv
import random
from datetime import date, timedelta
from pathlib import Path

OUTPUT = Path(__file__).resolve().parents[1] / "app" / "sample_data" / "vendas_exemplo.csv"
ROWS = 800
START = date(2025, 1, 1)
DAYS = 540

REGIONS = {"Sudeste": 0.45, "Sul": 0.2, "Nordeste": 0.18, "Centro-Oeste": 0.1, "Norte": 0.07}
PRODUCTS = {
    "Móveis": [("Cadeira ergonômica", 890), ("Mesa de escritório", 1240), ("Estante", 560)],
    "Tecnologia": [("Notebook", 4300), ("Monitor 27", 1650), ("Teclado mecânico", 420), ("Headset", 310)],
    "Papelaria": [("Caderno", 28), ("Caneta (caixa)", 45), ("Papel A4 (resma)", 32), ("Organizador", 74)],
}
MARGINS = {"Móveis": 0.18, "Tecnologia": 0.12, "Papelaria": 0.34}
CATEGORY_WEIGHTS = {"Móveis": 0.25, "Tecnologia": 0.3, "Papelaria": 0.45}


def main() -> None:
    rng = random.Random(7)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)

    with OUTPUT.open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file, delimiter=";")
        writer.writerow(
            ["data", "pedido", "regiao", "categoria", "produto", "quantidade", "preco_unitario", "desconto", "receita", "lucro"]
        )

        for index in range(ROWS):
            sold_on = START + timedelta(days=int(DAYS * rng.random() ** 0.8))
            category = rng.choices(list(CATEGORY_WEIGHTS), weights=CATEGORY_WEIGHTS.values())[0]
            product, base_price = rng.choice(PRODUCTS[category])
            region = rng.choices(list(REGIONS), weights=REGIONS.values())[0]
            quantity = rng.randint(1, 12 if category == "Papelaria" else 4)
            price = round(base_price * rng.uniform(0.95, 1.05), 2)
            discount = rng.choice([0, 0, 0, 5, 10, 15])
            revenue = round(quantity * price * (1 - discount / 100), 2)
            profit = round(revenue * (MARGINS[category] - discount / 200), 2)

            writer.writerow(
                [
                    sold_on.strftime("%d/%m/%Y"),
                    f"PED-{10000 + index}",
                    # Alguns registros sem região, como acontece em dados reais
                    "" if rng.random() < 0.02 else region,
                    category,
                    product,
                    quantity,
                    f"{price:.2f}".replace(".", ","),
                    discount,
                    f"{revenue:.2f}".replace(".", ","),
                    f"{profit:.2f}".replace(".", ","),
                ]
            )


if __name__ == "__main__":
    main()
