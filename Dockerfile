FROM python:3.12-slim
WORKDIR /srv/heyun
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUTF8=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt && mkdir -p instance && chown 10001:10001 instance && chmod 700 instance
COPY app ./app
COPY server.py restore.py ./
USER 10001:10001
CMD ["python", "server.py"]

