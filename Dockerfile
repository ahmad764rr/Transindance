# Step 1: turn the React code into plain files the browser can load
FROM node:22-alpine AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

# Step 2: the Python server, with those files inside
FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend ./
COPY --from=frontend /src/backend/static ./static
RUN mkdir /data && chown 10001:10001 /data
USER 10001:10001
CMD ["python", "app.py"]
