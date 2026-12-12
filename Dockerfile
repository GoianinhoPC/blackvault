FROM python:3.12-slim

WORKDIR /app
COPY . .

ENV PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8080 \
    TRUST_PROXY=1 \
    DATABASE_PATH=/data/database.db

RUN mkdir -p /data && useradd -m appuser && chown -R appuser:appuser /app /data
# Sem "USER appuser": no Railway o volume montado em /data pertence ao root,
# e o app (usuário appuser) não conseguia criar o database.db (unable to open).
# Rodando como root no container, SQLite escreve no volume normalmente.
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD python3 -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8080')+'/api/health', timeout=4)" || exit 1

CMD ["python3", "server.py"]
