import os

from app import create_app, is_production

app = create_app()

if __name__ == "__main__":
    debug = os.environ.get("FLASK_DEBUG", "").strip().lower() in ("1", "true") and not is_production()
    app.run(debug=debug, port=int(os.environ.get("PORT") or 5001))
