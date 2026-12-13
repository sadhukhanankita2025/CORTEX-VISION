import hashlib
import hmac
import json
import os
import sqlite3
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import requests
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
)
from dotenv import dotenv_values
from flask import Blueprint, jsonify


DEVICE_ID = "CORTEX-BRAIN-001"
MODEL_NAME = "hybrid_resnet50_efficientnetb0.keras"


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def canonical_json(payload):
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


class CentralSync:
    def __init__(self, backend_dir=None):
        backend_dir = Path(backend_dir or Path(__file__).resolve().parent)
        backend_env = dotenv_values(backend_dir / ".env")

        def setting(name, default=""):
            return os.environ.get(name) or backend_env.get(name) or default

        self.enabled = setting("CENTRAL_SYNC_ENABLED", "false").lower() in ("1", "true", "yes")
        self.central_url = setting(
            "CENTRAL_API_URL",
            "http://localhost:5002/api/central",
        ).rstrip("/")
        self.device_id = setting("DEVICE_ID", DEVICE_ID)
        self.token = setting("CENTRAL_DEVICE_TOKEN", "")
        self.timeout = int(setting("CENTRAL_API_TIMEOUT", "10"))
        self.heartbeat_interval = int(setting("HEARTBEAT_INTERVAL", "60"))
        self.model_path = Path(setting(
            "MODEL_PATH",
            str(backend_dir / MODEL_NAME),
        ))
        self.queue_path = Path(setting(
            "CENTRAL_SYNC_QUEUE_PATH",
            str(backend_dir / "central_sync_queue.sqlite3"),
        ))
        self.queue_path.parent.mkdir(parents=True, exist_ok=True)
        private_key_path = Path(setting(
            "DEVICE_PRIVATE_KEY_PATH",
            str(backend_dir / "keys" / "cortex_ed25519_private.pem"),
        ))
        private_key_path.parent.mkdir(parents=True, exist_ok=True)
        self.private_key_path = private_key_path
        self._private_key = None
        self._stop = threading.Event()
        self._heartbeat_thread = None
        self._public_key_pem = None
        self._public_key_fingerprint = None
        self._init_queue()
        self._init_keys()

    def _init_queue(self):
        with sqlite3.connect(self.queue_path) as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS sync_queue (
                    event_id TEXT PRIMARY KEY,
                    endpoint TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending',
                    attempts INTEGER NOT NULL DEFAULT 0,
                    next_attempt REAL NOT NULL DEFAULT 0,
                    last_error TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )

    def _init_keys(self):
        if self.private_key_path.exists():
            private_pem = self.private_key_path.read_bytes()
            self._private_key = serialization.load_pem_private_key(
                private_pem,
                password=None,
            )
        else:
            self._private_key = Ed25519PrivateKey.generate()
            private_pem = self._private_key.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
            self.private_key_path.write_bytes(private_pem)

        public_key = self._private_key.public_key()
        self._public_key_pem = public_key.public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        ).decode("ascii")
        der = public_key.public_bytes(
            serialization.Encoding.DER,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        self._public_key_fingerprint = hashlib.sha256(der).hexdigest()

    def sha256_file(self):
        digest = hashlib.sha256()
        with self.model_path.open("rb") as model_file:
            for chunk in iter(lambda: model_file.read(1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest()

    def sign_payload(self, payload):
        signature = self._private_key.sign(canonical_json(payload).encode("utf-8"))
        return __import__("base64").b64encode(signature).decode("ascii")

    def _headers(self, payload, endpoint=None):
        timestamp = str(time.time())
        nonce = str(uuid.uuid4())
        body = canonical_json(payload)
        path = f"/api/central/{endpoint}" if endpoint else "/api/central"
        signed = f"{timestamp}.{nonce}.POST.{path}.{body}"
        signature = hmac.new(
            self.token.encode("utf-8"),
            signed.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        return {
            "Content-Type": "application/json",
            "X-Central-Timestamp": timestamp,
            "X-Central-Nonce": nonce,
            "X-Central-Signature": signature,
        }

    def enqueue(self, endpoint, payload):
        event_id = str(payload.get("event_id") or payload.get("alert_id")
                       or payload.get("prediction_id") or payload.get("report_id")
                       or uuid.uuid4())
        now = utc_now()
        with sqlite3.connect(self.queue_path) as connection:
            connection.execute(
                """
                INSERT OR IGNORE INTO sync_queue (
                    event_id, endpoint, payload, status, attempts, next_attempt,
                    last_error, created_at, updated_at
                ) VALUES (?, ?, ?, 'pending', 0, 0, NULL, ?, ?)
                """,
                (event_id, endpoint, canonical_json(payload), now, now),
            )
        return event_id

    def send_now(self, endpoint, payload):
        if not self.enabled:
            return {"accepted": False, "reason": "central_sync_disabled"}
        try:
            response = requests.post(
                f"{self.central_url}/{endpoint}",
                json=payload,
                headers=self._headers(payload, endpoint),
                timeout=self.timeout,
            )
            if not response.ok:
                return {"accepted": False, "status": response.status_code, "error": response.text[:500]}
            return {"accepted": True, "response": response.json()}
        except requests.RequestException as exc:
            return {"accepted": False, "error": str(exc)}

    def register_device(self):
        model_hash = self.sha256_file()
        payload = {
            "device_id": self.device_id,
            "name": "CORTEX-VISION",
            "category": "Brain Tumor Detection",
            "model_name": "Hybrid ResNet50 + EfficientNetB0",
            "model_version": "v1",
            "framework": "TensorFlow/Keras",
            "backend": "Flask",
            "database": "PostgreSQL",
            "backend_url": "http://localhost:5001",
            "frontend_url": "http://localhost:3000",
            "public_key_fingerprint": self._public_key_fingerprint,
            "public_key_pem": self._public_key_pem,
            "last_heartbeat": utc_now(),
            "model_hash": model_hash,
        }
        result = self.send_now("devices/register", payload)
        if not result["accepted"]:
            self.enqueue("devices/register", payload)
        return result

    def send_heartbeat(self):
        payload = {
            "device_id": self.device_id,
            "timestamp": utc_now(),
            "application_status": "online",
            "backend_status": "healthy",
            "model_loading_status": "unknown",
            "model_integrity": "pending",
            "software_version": "1.0.0",
            "last_successful_verification": None,
        }
        result = self.send_now("devices/heartbeat", payload)
        if not result["accepted"]:
            self.enqueue("devices/heartbeat", payload)
        return result

    def verify_model(self):
        current_hash = self.sha256_file()
        payload = {
            "device_id": self.device_id,
            "model_id": "CORTEX-HYBRID-V1",
            "model_name": "Hybrid ResNet50 + EfficientNetB0",
            "model_architecture": "Hybrid ResNet50 + EfficientNetB0",
            "model_file": MODEL_NAME,
            "model_version": "v1",
            "trusted_hash": current_hash,
            "current_hash": current_hash,
            "verified_at": utc_now(),
            "signature": self.sign_payload({
                "device_id": self.device_id,
                "model_id": "CORTEX-HYBRID-V1",
                "model_hash": current_hash,
            }),
            "signature_key_id": self._public_key_fingerprint,
        }
        registered = self.send_now("models/register", payload)
        if not registered["accepted"]:
            self.enqueue("models/register", payload)

        verification = dict(payload)
        result = self.send_now("models/verify", verification)
        if not result["accepted"]:
            self.enqueue("models/verify", verification)
        return result

    def sync_prediction(self, prediction_id, pseudonymous_user_id=None,
                        request_timestamp=None, completion_timestamp=None,
                        report_id=None, processing_status="completed",
                        audit_event_id=None):
        payload = {
            "prediction_id": prediction_id,
            "device_id": self.device_id,
            "pseudonymous_user_id": pseudonymous_user_id,
            "request_timestamp": request_timestamp or utc_now(),
            "completion_timestamp": completion_timestamp or utc_now(),
            "processing_status": processing_status,
            "report_id": report_id,
            "report_status": "available" if report_id else "pending",
            "audit_event_id": audit_event_id,
        }
        result = self.send_now("predictions/register", payload)
        if not result["accepted"]:
            self.enqueue("predictions/register", payload)
        return result

    def sync_report(self, report_id, prediction_id=None, generated_timestamp=None,
                    report_type="Diagnostic Summary", metadata=None,
                    sha256_hash=None):
        payload = {
            "report_id": report_id,
            "prediction_id": prediction_id,
            "device_id": self.device_id,
            "report_type": report_type,
            "generated_timestamp": generated_timestamp or utc_now(),
            "sha256_hash": sha256_hash or hashlib.sha256(report_id.encode()).hexdigest(),
            "digital_signature": None,
            "public_key_id": self._public_key_fingerprint,
            "signature_algorithm": "Ed25519",
            "metadata": metadata or {},
        }
        payload["digital_signature"] = self.sign_payload({
            "device_id": self.device_id,
            "report_id": report_id,
            "timestamp": payload["generated_timestamp"],
            "sha256_hash": payload["sha256_hash"],
            "model_version": "v1",
        })
        result = self.send_now("reports/register", payload)
        if not result["accepted"]:
            self.enqueue("reports/register", payload)
        return result

    def sync_audit_event(self, event_id, event_type, description,
                         timestamp=None, severity="low", pseudonymous_user_id=None,
                         request_id=None, previous_event_hash=""):
        canonical = {
            "event_id": event_id,
            "device_id": self.device_id,
            "event_timestamp": timestamp or utc_now(),
            "event_type": event_type,
            "previous_event_hash": previous_event_hash,
        }
        event_hash = hashlib.sha256(
            (canonical_json(canonical) + previous_event_hash).encode("utf-8")
        ).hexdigest()
        payload = {
            "event_id": event_id,
            "device_id": self.device_id,
            "pseudonymous_user_id": pseudonymous_user_id,
            "event_type": event_type,
            "description": description,
            "timestamp": canonical["event_timestamp"],
            "severity": severity,
            "request_id": request_id,
            "event_hash": event_hash,
            "previous_event_hash": previous_event_hash,
            "signature": self.sign_payload(canonical),
            "signature_key_id": self._public_key_fingerprint,
        }
        result = self.send_now("audit/events", payload)
        if not result["accepted"]:
            self.enqueue("audit/events", payload)
        return result

    def flush_queue(self):
        now = time.time()
        with sqlite3.connect(self.queue_path) as connection:
            connection.row_factory = sqlite3.Row
            rows = connection.execute(
                """
                SELECT event_id, endpoint, payload, attempts
                FROM sync_queue
                WHERE status='pending' AND next_attempt<=?
                ORDER BY created_at ASC LIMIT 100
                """,
                (now,),
            ).fetchall()

        for row in rows:
            result = self.send_now(row["endpoint"], json.loads(row["payload"]))
            with sqlite3.connect(self.queue_path) as connection:
                if result["accepted"]:
                    connection.execute(
                        "DELETE FROM sync_queue WHERE event_id=?",
                        (row["event_id"],),
                    )
                else:
                    attempts = row["attempts"] + 1
                    delay = min(3600, 2 ** min(attempts, 12))
                    connection.execute(
                        """
                        UPDATE sync_queue SET status='pending', attempts=?,
                        next_attempt=?, last_error=?, updated_at=?
                        WHERE event_id=?
                        """,
                        (attempts, time.time() + delay, result.get("error"),
                         utc_now(), row["event_id"]),
                    )

    def status(self):
        with sqlite3.connect(self.queue_path) as connection:
            pending = connection.execute(
                "SELECT COUNT(*) FROM sync_queue WHERE status='pending'"
            ).fetchone()[0]
        return {
            "enabled": self.enabled,
            "device_id": self.device_id,
            "central_url": self.central_url,
            "public_key_fingerprint": self._public_key_fingerprint,
            "queued_events": pending,
            "model_sha256": self.sha256_file() if self.model_path.exists() else None,
        }

    def _background_loop(self):
        while not self._stop.wait(max(5, min(self.heartbeat_interval, 300))):
            self.send_heartbeat()
            self.flush_queue()

    def start(self):
        if not self.enabled:
            return self.status()
        self.register_device()
        self.verify_model()
        self.flush_queue()
        if self._heartbeat_thread is None:
            self._heartbeat_thread = threading.Thread(
                target=self._background_loop,
                name="cortex-central-heartbeat",
                daemon=True,
            )
            self._heartbeat_thread.start()
        return self.status()


central_sync = None
integration_blueprint = Blueprint("central_integration", __name__)


@integration_blueprint.route("/api/integration/central/status", methods=["GET"])
def central_status():
    if central_sync is None:
        return jsonify({"enabled": False, "reason": "integration_not_started"})
    return jsonify(central_sync.status())


@integration_blueprint.route("/api/integration/central/sync", methods=["POST"])
def central_sync_now():
    if central_sync is None:
        return jsonify({"error": "Integration is not initialized."}), 503
    central_sync.flush_queue()
    return jsonify(central_sync.status())


def initialize_central_integration(app):
    global central_sync
    if central_sync is None:
        central_sync = CentralSync(Path(__file__).resolve().parent)
        app.register_blueprint(integration_blueprint)
        central_sync.start()
    return central_sync
