FROM python:3.11-slim
WORKDIR /app
COPY labtrace/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt
COPY labtrace /app
RUN mkdir /data && chown 10001:10001 /data
USER 10001:10001
EXPOSE 8000
CMD ["python", "platform42.py"]
