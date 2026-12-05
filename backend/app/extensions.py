import threading
from collections import OrderedDict
from collections.abc import Callable, Hashable

import pandas as pd
from flask import request
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()

# Contadores em memória: valem por processo, por isso o gunicorn roda com um único worker
limiter = Limiter(key_func=get_remote_address)

login_limit = limiter.limit("10 per minute;100 per hour")
register_limit = limiter.limit("5 per minute;30 per hour")
demo_limit = limiter.limit("10 per minute;100 per hour")
upload_limit = limiter.shared_limit("10 per minute;60 per hour", scope="upload")
analysis_limit = limiter.shared_limit("120 per minute", scope="analises")


@limiter.request_filter
def _skip_preflight() -> bool:
    return request.method == "OPTIONS"


class FrameCache:
    """Cache LRU pequeno de DataFrames já lidos, para não reprocessar o CSV a cada análise."""

    def __init__(self, size: int) -> None:
        self.size = size
        self._items: OrderedDict[tuple[Hashable, ...], pd.DataFrame] = OrderedDict()
        self._lock = threading.Lock()

    def __len__(self) -> int:
        return len(self._items)

    def get_or_load(self, key: tuple[Hashable, ...], load: Callable[[], pd.DataFrame]) -> pd.DataFrame:
        with self._lock:
            frame = self._items.get(key)
            if frame is not None:
                self._items.move_to_end(key)
        if frame is None:
            frame = load()
            with self._lock:
                self._items[key] = frame
                self._items.move_to_end(key)
                while len(self._items) > self.size:
                    self._items.popitem(last=False)
        # Cópia rasa: trocar colunas na análise não altera o que está guardado
        return frame.copy(deep=False)

    def discard(self, dataset_id: int) -> None:
        """Remove tudo que pertence a um conjunto; o id é o primeiro item da chave."""
        with self._lock:
            for key in [key for key in self._items if key[0] == dataset_id]:
                del self._items[key]
