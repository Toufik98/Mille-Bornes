FROM python:3.14-alpine AS base
RUN apk upgrade --no-cache
WORKDIR /srv
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
# Verrou : uv pip compile --generate-hashes --universal --python-version 3.14 requirements.in -o requirements.txt
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes -r requirements.txt
COPY app app
RUN install -d -o 10001 -g 10001 /data

FROM base AS test
COPY requirements-dev.txt .
RUN pip install --no-cache-dir --require-hashes -r requirements-dev.txt
COPY outils outils
COPY tests tests
RUN ruff check . && python -m pytest -q -p no:cacheprovider

FROM base
USER 10001
EXPOSE 8000
# Options d'uvicorn : OPTIONS dans app/main.py, partagées avec les essais.
CMD ["python", "-m", "app.main"]
