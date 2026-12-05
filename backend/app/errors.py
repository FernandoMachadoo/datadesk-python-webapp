import unicodedata

from flask import request

MAX_JSON_BYTES = 16 * 1024

HTTP_MESSAGES = {
    400: "Requisição inválida.",
    404: "Recurso não encontrado.",
    405: "Método não permitido.",
    413: "O corpo da requisição é grande demais.",
    415: "Formato de conteúdo não suportado.",
    429: "Muitas requisições. Aguarde um pouco e tente novamente.",
    500: "Erro interno. Tente novamente em instantes.",
}


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status = status


def json_object() -> dict:
    """Lê o corpo JSON de uma requisição, que precisa ser um objeto pequeno."""
    request.max_content_length = MAX_JSON_BYTES
    if (request.content_length or 0) > MAX_JSON_BYTES:
        raise ApiError(HTTP_MESSAGES[413], 413)
    try:
        data = request.get_json(silent=True)
    except RecursionError:
        data = None
    if not isinstance(data, dict):
        raise ApiError("Envie um objeto JSON válido.")
    return data


def has_control_chars(text: str) -> bool:
    # Bytes nulos e surrogates soltos derrubam o banco ou a codificação mais adiante
    return any(unicodedata.category(char) in ("Cc", "Cs") for char in text)
