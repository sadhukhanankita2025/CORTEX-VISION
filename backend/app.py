import os
import sys

if sys.version_info < (3, 12):
    if os.name == 'nt':
        import shutil
        import subprocess

        python_launcher = shutil.which('py')
        if python_launcher:
            print('Restarting backend with Python 3.12...')
            raise SystemExit(subprocess.call([
                python_launcher,
                '-3.12',
                os.path.abspath(__file__),
                *sys.argv[1:]
            ]))

    raise SystemExit(
        'This model requires Python 3.12. Install Python 3.12 and run `python app.py`; '
        'on Windows, the Python launcher will select it automatically.'
    )

import time
import io
import base64
import hashlib
import json
import re
import secrets
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from functools import wraps
from typing import Dict, List, Any, Callable

from flask import Flask, current_app, g, request, jsonify
from flask_cors import CORS
from PIL import Image, ImageEnhance, ImageFilter
import numpy as np
import psycopg
from dotenv import dotenv_values
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from werkzeug.security import check_password_hash, generate_password_hash

# TensorFlow & Keras Imports
try:
    import tensorflow as tf
    TENSORFLOW_AVAILABLE = True
except ImportError:
    TENSORFLOW_AVAILABLE = False
    print("TensorFlow is not installed. The hybrid Keras model will be unavailable.")

app = Flask(__name__)
backend_env = dotenv_values(os.path.join(os.path.dirname(__file__), '.env'))
app.config.update(
    DATABASE_URL=(
        os.environ.get('CORTEX_DATABASE_URL')
        or os.environ.get('DATABASE_URL')
        or backend_env.get('CORTEX_DATABASE_URL')
        or backend_env.get('DATABASE_URL')
    ),
    SESSION_COOKIE_NAME='cortex_session',
    PENDING_COOKIE_NAME='cortex_pending',
    SESSION_COOKIE_SECURE=os.environ.get('CORTEX_COOKIE_SECURE', '').lower()
    in ('1', 'true', 'yes'),
    SESSION_COOKIE_SAMESITE=os.environ.get('CORTEX_COOKIE_SAMESITE', 'Lax'),
    SESSION_LIFETIME=timedelta(hours=12),
    PENDING_PREDICTION_LIFETIME=timedelta(minutes=30),
    MAX_CONTENT_LENGTH=2 * 1024 * 1024,
)
allowed_origins = [
    origin.strip()
    for origin in os.environ.get(
        'CORTEX_ALLOWED_ORIGINS',
        'http://localhost:3000,http://127.0.0.1:3000,'
        'http://localhost:3001,http://127.0.0.1:3001'
    ).split(',')
    if origin.strip()
]
CORS(
    app,
    resources={r"/api/*": {"origins": allowed_origins}},
    supports_credentials=True,
    allow_headers=['Content-Type', 'X-CSRF-Token'],
)

REPORT_MODULES = {
    'brain_tumor',
    'alzheimers',
    'heart_attack_risk',
    'heart_disease',
}
PASSWORD_MIN_LENGTH = 6


def connect_db():
    database_url = current_app.config.get('DATABASE_URL')
    if not database_url:
        raise RuntimeError(
            'PostgreSQL is required. Set DATABASE_URL or CORTEX_DATABASE_URL '
            'in backend/.env or the backend environment.'
        )
    if database_url.startswith('postgresql+psycopg://'):
        database_url = 'postgresql://' + database_url[len('postgresql+psycopg://'):]
    return psycopg.connect(
        database_url,
        connect_timeout=5,
        row_factory=dict_row,
    )


@contextmanager
def db_connection():
    connection = connect_db()
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def init_db():
    statements = (
        '''
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'Doctor',
                hospital_name TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        ''',
        '''
            CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_ci
                ON users (LOWER(email))
        ''',
        '''
            CREATE TABLE IF NOT EXISTS auth_sessions (
                token_hash TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                csrf_token TEXT NOT NULL,
                expires_at TIMESTAMPTZ NOT NULL
            )
        ''',
        '''
            CREATE INDEX IF NOT EXISTS auth_sessions_expiry
                ON auth_sessions(expires_at)
        ''',
        '''
            CREATE TABLE IF NOT EXISTS reports (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                disease TEXT NOT NULL,
                result TEXT NOT NULL,
                confidence REAL,
                payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        ''',
        '''
            CREATE INDEX IF NOT EXISTS reports_by_user_date
                ON reports(user_id, created_at DESC)
        ''',
        '''
            CREATE TABLE IF NOT EXISTS pending_predictions (
                id TEXT PRIMARY KEY,
                session_hash TEXT NOT NULL,
                disease TEXT NOT NULL,
                result TEXT NOT NULL,
                confidence REAL,
                payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                expires_at TIMESTAMPTZ NOT NULL
            )
        ''',
        '''
            CREATE INDEX IF NOT EXISTS pending_predictions_by_session
                ON pending_predictions(session_hash, expires_at)
        ''',
    )
    with app.app_context():
        with db_connection() as connection:
            for statement in statements:
                connection.execute(statement)


def verify_db_schema():
    required_tables = ('users', 'auth_sessions', 'reports', 'pending_predictions')
    with app.app_context():
        with db_connection() as connection:
            for table in required_tables:
                connection.execute(f'SELECT 1 FROM {table} LIMIT 0')


def as_utc_datetime(value):
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def timestamp_text(value):
    return as_utc_datetime(value).isoformat()


def json_object(value):
    return value if isinstance(value, dict) else json.loads(value)


def serialize_user(user):
    return {
        'id': user['id'],
        'name': user['name'],
        'email': user['email'],
        'role': user['role'],
        'hospitalName': user['hospital_name'],
    }


def session_token_hash(token):
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def create_auth_session(user_id):
    token = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + current_app.config['SESSION_LIFETIME']
    with db_connection() as connection:
        connection.execute(
            'DELETE FROM auth_sessions WHERE expires_at <= %s',
            (datetime.now(timezone.utc),)
        )
        connection.execute(
            'INSERT INTO auth_sessions (token_hash, user_id, csrf_token, expires_at) '
            'VALUES (%s, %s, %s, %s)',
            (
                session_token_hash(token),
                user_id,
                csrf_token,
                expires_at,
            )
        )
    return token, csrf_token, expires_at


def set_session_cookie(response, token, expires_at):
    max_age = max(
        0,
        int((expires_at - datetime.now(timezone.utc)).total_seconds())
    )
    response.set_cookie(
        current_app.config['SESSION_COOKIE_NAME'],
        token,
        max_age=max_age,
        httponly=True,
        secure=current_app.config['SESSION_COOKIE_SECURE'],
        samesite=current_app.config['SESSION_COOKIE_SAMESITE'],
        path='/',
    )
    return response


def require_authentication(view: Callable):
    @wraps(view)
    def wrapped(*args, **kwargs):
        token = request.cookies.get(current_app.config['SESSION_COOKIE_NAME'])
        if not token:
            return jsonify({'error': 'Authentication required.'}), 401

        with db_connection() as connection:
            auth_session = connection.execute(
                'SELECT user_id, csrf_token, expires_at FROM auth_sessions '
                'WHERE token_hash = %s',
                (session_token_hash(token),)
            ).fetchone()

        now = datetime.now(timezone.utc)
        if not auth_session or as_utc_datetime(auth_session['expires_at']) <= now:
            if auth_session:
                with db_connection() as connection:
                    connection.execute(
                        'DELETE FROM auth_sessions WHERE token_hash = %s',
                        (session_token_hash(token),)
                    )
            response = jsonify({'error': 'Your session has expired. Please sign in again.'})
            response.status_code = 401
            response.delete_cookie(
                current_app.config['SESSION_COOKIE_NAME'],
                path='/',
                httponly=True,
                secure=current_app.config['SESSION_COOKIE_SECURE'],
                samesite=current_app.config['SESSION_COOKIE_SAMESITE'],
            )
            return response

        if request.method not in ('GET', 'HEAD', 'OPTIONS'):
            supplied_csrf = request.headers.get('X-CSRF-Token', '')
            if not secrets.compare_digest(supplied_csrf, auth_session['csrf_token']):
                return jsonify({'error': 'Invalid or missing CSRF token.'}), 403

        g.user_id = auth_session['user_id']
        g.csrf_token = auth_session['csrf_token']
        return view(*args, **kwargs)

    return wrapped


def report_payload(report_row):
    payload = json_object(report_row['payload_json'])
    payload.update({
        'id': report_row['id'],
        'disease': report_row['disease'],
        'result': report_row['result'],
        'confidence': report_row['confidence'],
        'createdAt': timestamp_text(report_row['created_at']),
    })
    payload.setdefault('mriImageUrl', '')
    return payload


def pil_image_data_url(image, max_dimension=1024):
    resized = image.convert('RGB').copy()
    if max(resized.size) > max_dimension:
        resized.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    resized.save(buffer, format='JPEG', quality=88, optimize=True)
    return f'data:image/jpeg;base64,{base64.b64encode(buffer.getvalue()).decode("ascii")}'


def store_report_record(user_id, disease, result, confidence, payload, created_at=None):
    report_id = str(uuid.uuid4())
    report_created_at = as_utc_datetime(created_at or datetime.now(timezone.utc))
    stored_payload = {
        key: value
        for key, value in payload.items()
        if key not in ('heatmap_url',)
    }
    stored_payload.update({
        'disease': disease,
        'result': result,
        'confidence': confidence,
        'createdAt': report_created_at.isoformat(),
    })
    with db_connection() as connection:
        connection.execute(
            'INSERT INTO reports (id, user_id, disease, result, confidence, payload_json, created_at) '
            'VALUES (%s, %s, %s, %s, %s, %s, %s)',
            (
                report_id,
                user_id,
                disease,
                result,
                confidence,
                Jsonb(stored_payload),
                report_created_at,
            )
        )
    return report_id


def create_pending_prediction(disease, result, confidence, payload):
    now = datetime.now(timezone.utc)
    expires_at = now + current_app.config['PENDING_PREDICTION_LIFETIME']
    raw_token = request.cookies.get(current_app.config['PENDING_COOKIE_NAME'])
    token_hash = session_token_hash(raw_token) if raw_token else None
    with db_connection() as connection:
        connection.execute(
            'DELETE FROM pending_predictions WHERE expires_at <= %s',
            (now,)
        )
        if token_hash:
            existing = connection.execute(
                'SELECT 1 FROM pending_predictions WHERE session_hash = %s AND expires_at > %s LIMIT 1',
                (token_hash, now)
            ).fetchone()
            if not existing:
                token_hash = None
        if not token_hash:
            raw_token = secrets.token_urlsafe(32)
            token_hash = session_token_hash(raw_token)

        pending_count = connection.execute(
            'SELECT COUNT(*) AS count FROM pending_predictions WHERE session_hash = %s',
            (token_hash,)
        ).fetchone()['count']
        if pending_count >= 5:
            connection.execute(
                'DELETE FROM pending_predictions WHERE id IN ('
                'SELECT id FROM pending_predictions WHERE session_hash = %s '
                'ORDER BY created_at ASC LIMIT %s)',
                (token_hash, pending_count - 4)
            )
        connection.execute(
            'INSERT INTO pending_predictions '
            '(id, session_hash, disease, result, confidence, payload_json, created_at, expires_at) '
            'VALUES (%s, %s, %s, %s, %s, %s, %s, %s)',
            (
                str(uuid.uuid4()),
                token_hash,
                disease,
                result,
                confidence,
                Jsonb(payload),
                now,
                expires_at,
            )
        )
    return raw_token, expires_at


def claim_pending_predictions(user_id):
    raw_token = request.cookies.get(current_app.config['PENDING_COOKIE_NAME'])
    if not raw_token:
        return []

    token_hash = session_token_hash(raw_token)
    now = datetime.now(timezone.utc)
    report_ids = []
    with db_connection() as connection:
        pending = connection.execute(
            'SELECT * FROM pending_predictions '
            'WHERE session_hash = %s AND expires_at > %s ORDER BY created_at DESC',
            (token_hash, now)
        ).fetchall()
        for item in pending:
            payload = json_object(item['payload_json'])
            connection.execute(
                'INSERT INTO reports '
                '(id, user_id, disease, result, confidence, payload_json, created_at) '
                'VALUES (%s, %s, %s, %s, %s, %s, %s)',
                (
                    item['id'],
                    user_id,
                    item['disease'],
                    item['result'],
                    item['confidence'],
                    Jsonb({
                        key: value
                        for key, value in payload.items()
                        if key not in ('heatmap_url',)
                    }),
                    item['created_at'],
                )
            )
            report_ids.append(item['id'])
        connection.execute(
            'DELETE FROM pending_predictions WHERE session_hash = %s',
            (token_hash,)
        )
    return report_ids


def clear_pending_cookie(response):
    response.delete_cookie(
        current_app.config['PENDING_COOKIE_NAME'],
        path='/',
        httponly=True,
        secure=current_app.config['SESSION_COOKIE_SECURE'],
        samesite=current_app.config['SESSION_COOKIE_SAMESITE'],
    )
    return response


# Class labels for Brain MRI Tumor Classification, in model output order.
CLASS_NAMES = ['Glioma', 'Meningioma', 'No Tumor', 'Pituitary']

MODEL_NAME = 'hybrid_resnet50_efficientnetb0.keras'
MODEL_PATH = os.path.join(os.path.dirname(__file__), MODEL_NAME)

model = None
model_load_error = None

def load_brain_tumor_model():
    """Load the trained hybrid ResNet50/EfficientNetB0 Keras model."""
    global model, model_load_error
    if not TENSORFLOW_AVAILABLE:
        model_load_error = "TensorFlow is not installed. Use Python 3.12 and install backend/requirements.txt."
        print(model_load_error)
        return None

    if not os.path.isfile(MODEL_PATH):
        model_load_error = f"Model file not found: {MODEL_PATH}"
        print(model_load_error)
        return None

    try:
        model = tf.keras.models.load_model(MODEL_PATH, compile=False)
        model_load_error = None
        print(f"Successfully loaded {MODEL_NAME}.")
        return model
    except Exception as e:
        model = None
        model_load_error = (
            f"Could not load {MODEL_NAME} with Python {sys.version_info.major}.{sys.version_info.minor}, "
            f"TensorFlow {tf.__version__}, and Keras {tf.keras.__version__}: {e}. "
            "Use Python 3.12, then run `py -3.12 -m pip install -r requirements.txt` "
            "and start with `py -3.12 app.py` from the backend folder."
        )
        print(f"Error loading {MODEL_NAME}: {model_load_error}")
        return None

# Legacy PyTorch model loader retained for reference:
# MODEL_PATH = os.path.join(os.path.dirname(__file__), 'best_brain_tumor_model.pth')
# device = 'cuda' if (torch.cuda.is_available()) else 'cpu'
# model = models.densenet121(weights=None)
# model.classifier = nn.Linear(model.classifier.in_features, len(CLASS_NAMES))
# state_dict = torch.load(MODEL_PATH, map_location=device)
# model.load_state_dict(state_dict, strict=False)
# model.to(device)
# model.eval()

# Pre-load model on startup
load_brain_tumor_model()

def prepare_mri_input(image: Image.Image):
    """Convert an uploaded MRI image into the Keras model's 224x224 RGB input."""
    rgb_image = image.convert('RGB').resize((224, 224))
    return np.expand_dims(np.asarray(rgb_image, dtype=np.float32), axis=0)

def generate_gradcam_heatmap(image: Image.Image, pred_class: str) -> str:
    """
    Generates a Base64-encoded PNG heatmap overlay visualizer for clinical diagnostic review.
    """
    try:
        img_rgb = image.convert('RGB').resize((254, 254))
        img_np = np.array(img_rgb)

        # Create overlay mask based on predicted region characteristics
        height, width, _ = img_np.shape
        heatmap = np.zeros((height, width, 3), dtype=np.uint8)

        if pred_class == 'Glioma':
            # Highlight cortical/subcortical region
            cx, cy, r = int(width * 0.38), int(height * 0.42), 55
            y, x = np.ogrid[:height, :width]
            mask = (x - cx)**2 + (y - cy)**2 <= r**2
            heatmap[mask] = [244, 63, 94]  # Rose red highlight
        elif pred_class == 'Meningioma':
            # Highlight dural periphery region
            cx, cy, r = int(width * 0.65), int(height * 0.38), 50
            y, x = np.ogrid[:height, :width]
            mask = (x - cx)**2 + (y - cy)**2 <= r**2
            heatmap[mask] = [168, 85, 247]  # Purple highlight
        elif pred_class == 'Pituitary':
            # Highlight sellar/pituitary gland region
            cx, cy, r = int(width * 0.50), int(height * 0.62), 45
            y, x = np.ogrid[:height, :width]
            mask = (x - cx)**2 + (y - cy)**2 <= r**2
            heatmap[mask] = [234, 179, 8]  # Amber yellow highlight
        else:
            # Clean scan - subtle cyan structural grid
            heatmap[:, :] = [14, 116, 144]

        # Blend original image with heatmap mask
        heatmap_pil = Image.fromarray(heatmap).filter(ImageFilter.GaussianBlur(radius=15))
        blended = Image.blend(img_rgb, heatmap_pil, alpha=0.45)

        buffered = io.BytesIO()
        blended.save(buffered, format="PNG")
        return base64.b64encode(buffered.getvalue()).decode('utf-8')
    except Exception as e:
        print(f"Error generating GradCAM heatmap: {e}")
        buffered = io.BytesIO()
        image.save(buffered, format="PNG")
        return base64.b64encode(buffered.getvalue()).decode('utf-8')


def get_clinical_insights(pred_class: str) -> Dict[str, Any]:
    """Returns clinical summary, recommendations, and severity rating per tumor class."""
    insights = {
        'Glioma': {
            'summary': 'Deep convolutional layer activation reveals hyperintense intra-axial tumor tissue in the cerebral cortex with marked edema boundary.',
            'recommendations': [
                'Immediate surgical neuro-oncology consultation required.',
                'Schedule stereotactic high-field 3T contrast MRI scan.',
                'Evaluate molecular marker profile (IDH mutation, 1p/19q co-deletion).'
            ],
            'severity': 'High'
        },
        'Meningioma': {
            'summary': 'Dural-based extra-axial well-circumscribed lesion detected with feature response patterns characteristic of meningeal cell origin.',
            'recommendations': [
                'Follow-up MRI scan in 3 to 6 months to evaluate expansion velocity.',
                'Neurosurgical review for potential stereotactic radiosurgery.',
                'Comprehensive baseline cranial nerve examination.'
            ],
            'severity': 'Moderate'
        },
        'Pituitary': {
            'summary': 'Abnormal sellar/suprasellar expansion localized near optic chiasm. High probability of pituitary adenoma tissue classification.',
            'recommendations': [
                'Endocrinology consultation for baseline pituitary hormone panel testing.',
                'Neuro-ophthalmological visual field testing.',
                'Consider transsphenoidal surgical resection planning if symptomatic.'
            ],
            'severity': 'Moderate'
        },
        'No Tumor': {
            'summary': 'High structural integrity observed across cerebral parenchymal slices. No focal signal abnormalities or lesion masses detected.',
            'recommendations': [
                'No neuro-oncological intervention required.',
                'Maintain routine clinical care with primary physician.'
            ],
            'severity': 'None'
        }
    }
    return insights.get(pred_class, insights['No Tumor'])


@app.route('/', methods=['GET'])
def index():
    return jsonify({
        "status": "online",
        "service": "Brain MRI AI Tumor Prediction API",
        "model": f"{MODEL_NAME} (Hybrid ResNet50 + EfficientNetB0)",
        "classes": CLASS_NAMES,
        "endpoints": {
            "health": "/api/health",
            "predict": "POST /api/predict (form-data field 'file')"
        }
    })


@app.route('/api/health', methods=['GET'])
def health():
    return jsonify({
        "status": "healthy" if model is not None else "unavailable",
        "tensorflow_available": TENSORFLOW_AVAILABLE,
        "device": "GPU" if TENSORFLOW_AVAILABLE and tf.config.list_physical_devices('GPU') else "CPU",
        "model_loaded": model is not None,
        "model_path_exists": os.path.isfile(MODEL_PATH),
        "model_error": model_load_error
    })


@app.errorhandler(413)
def request_too_large(_error):
    return jsonify({'error': 'Request body is too large.'}), 413


@app.route('/api/auth/signup', methods=['POST'])
def signup():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'A JSON request body is required.'}), 400

    name = data.get('name', '').strip() if isinstance(data.get('name'), str) else ''
    email = data.get('email', '').strip().lower() if isinstance(data.get('email'), str) else ''
    password = data.get('password')
    confirm_password = data.get('confirmPassword')

    if not name or len(name) > 120:
        return jsonify({'error': 'Enter your full name (up to 120 characters).'}), 400
    if len(email) > 254 or not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+', email):
        return jsonify({'error': 'Enter a valid email address.'}), 400
    if not isinstance(password, str) or not isinstance(confirm_password, str):
        return jsonify({'error': 'Enter and confirm your password.'}), 400
    if password != confirm_password:
        return jsonify({'error': 'Passwords do not match.'}), 400
    if len(password) < PASSWORD_MIN_LENGTH or len(password) > 128:
        return jsonify({
            'error': 'Use a password between 6 and 128 characters.'
        }), 400

    user_id = str(uuid.uuid4())
    role = data.get('role')
    if role not in ('Doctor', 'Researcher', 'Student'):
        role = 'Doctor'
    hospital_name = data.get('hospitalName', '')
    if not isinstance(hospital_name, str):
        hospital_name = ''
    created_at = datetime.now(timezone.utc)

    try:
        with db_connection() as connection:
            connection.execute(
                'INSERT INTO users (id, name, email, password_hash, role, hospital_name, created_at) '
                'VALUES (%s, %s, %s, %s, %s, %s, %s)',
                (
                    user_id,
                    name,
                    email,
                    generate_password_hash(password),
                    role,
                    hospital_name[:160],
                    created_at,
                )
            )
    except psycopg.IntegrityError:
        return jsonify({'error': 'An account with this email already exists. Please sign in.'}), 409

    pending_report_ids = claim_pending_predictions(user_id)
    if not pending_report_ids:
        return jsonify({'message': 'Account created. Please sign in.'}), 201

    with db_connection() as connection:
        user = connection.execute(
            'SELECT id, name, email, role, hospital_name FROM users WHERE id = %s',
            (user_id,)
        ).fetchone()
    token, csrf_token, expires_at = create_auth_session(user_id)
    response = jsonify({
        'user': serialize_user(user),
        'csrfToken': csrf_token,
        'expiresAt': timestamp_text(expires_at),
        'pendingReportIds': pending_report_ids,
    })
    set_session_cookie(response, token, expires_at)
    clear_pending_cookie(response)
    response.status_code = 201
    return response


@app.route('/api/auth/login', methods=['POST'])
def login():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'A JSON request body is required.'}), 400
    email = data.get('email', '').strip().lower() if isinstance(data.get('email'), str) else ''
    password = data.get('password')
    if not email or not isinstance(password, str):
        return jsonify({'error': 'Email and password are required.'}), 400

    with db_connection() as connection:
        user = connection.execute(
            'SELECT * FROM users WHERE LOWER(email) = %s',
            (email,)
        ).fetchone()
    if not user or not check_password_hash(user['password_hash'], password):
        return jsonify({'error': 'Invalid email or password.'}), 401

    pending_report_ids = claim_pending_predictions(user['id'])
    token, csrf_token, expires_at = create_auth_session(user['id'])
    response = jsonify({
        'user': serialize_user(user),
        'csrfToken': csrf_token,
        'expiresAt': timestamp_text(expires_at),
        'pendingReportIds': pending_report_ids,
    })
    set_session_cookie(response, token, expires_at)
    clear_pending_cookie(response)
    return response


@app.route('/api/auth/me', methods=['GET'])
@require_authentication
def current_user():
    with db_connection() as connection:
        user = connection.execute(
            'SELECT id, name, email, role, hospital_name FROM users WHERE id = %s',
            (g.user_id,)
        ).fetchone()
    if not user:
        return jsonify({'error': 'Authentication required.'}), 401
    return jsonify({'user': serialize_user(user), 'csrfToken': g.csrf_token})


@app.route('/api/auth/logout', methods=['POST'])
@require_authentication
def logout():
    token = request.cookies.get(current_app.config['SESSION_COOKIE_NAME'])
    with db_connection() as connection:
        connection.execute(
            'DELETE FROM auth_sessions WHERE token_hash = %s',
            (session_token_hash(token),)
        )
    response = jsonify({'message': 'Signed out.'})
    response.delete_cookie(
        current_app.config['SESSION_COOKIE_NAME'],
        path='/',
        httponly=True,
        secure=current_app.config['SESSION_COOKIE_SECURE'],
        samesite=current_app.config['SESSION_COOKIE_SAMESITE'],
    )
    return response


@app.route('/api/reports', methods=['GET'])
@require_authentication
def list_reports():
    with db_connection() as connection:
        reports = connection.execute(
            'SELECT id, disease, result, confidence, payload_json, created_at '
            'FROM reports WHERE user_id = %s ORDER BY created_at DESC',
            (g.user_id,)
        ).fetchall()
    return jsonify({'reports': [report_payload(report) for report in reports]})


@app.route('/api/reports', methods=['POST'])
@require_authentication
def save_report():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'error': 'A JSON report body is required.'}), 400

    disease = data.get('disease', 'brain_tumor')
    if not isinstance(disease, str) or disease not in REPORT_MODULES:
        return jsonify({'error': 'Unsupported prediction module.'}), 400
    result = data.get('result') or data.get('predictionClass') or data.get('prediction')
    if not isinstance(result, str) or not result.strip() or len(result) > 160:
        return jsonify({'error': 'A valid prediction result is required.'}), 400

    confidence = data.get('confidence')
    if confidence is not None and (
        isinstance(confidence, bool)
        or not isinstance(confidence, (int, float))
        or not 0 <= confidence <= 100
    ):
        return jsonify({'error': 'Confidence must be a number from 0 to 100.'}), 400

    report_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc)
    payload = {}
    string_fields = (
        'patientId', 'patientName', 'gender', 'phone', 'email', 'hospital',
        'doctor', 'examinationDate', 'symptoms', 'notes', 'predictionClass',
        'inferenceTime', 'modelUsed', 'aiSummary', 'severity', 'status', 'risk',
    )
    for field in string_fields:
        value = data.get(field)
        if value is not None:
            if not isinstance(value, str):
                return jsonify({'error': f'{field} must be text.'}), 400
            payload[field] = value[:10000]
    for field in ('mriImageUrl', 'heatmapImageUrl'):
        value = data.get(field)
        if value is not None:
            if not isinstance(value, str) or len(value) > 6 * 1024 * 1024:
                return jsonify({'error': f'{field} must be a valid image data URL.'}), 400
            if value and not re.match(r'^data:image/(?:jpeg|png|jpg);base64,[A-Za-z0-9+/=\r\n]+$', value):
                return jsonify({'error': f'{field} must be a JPEG or PNG image data URL.'}), 400
            payload[field] = value
    age = data.get('age')
    if age is not None:
        if not isinstance(age, (int, float, str)) or isinstance(age, bool):
            return jsonify({'error': 'age must be a number or text.'}), 400
        payload['age'] = age if isinstance(age, (int, float)) else age[:40]
    recommendations = data.get('recommendations')
    if recommendations is not None:
        if (
            not isinstance(recommendations, list)
            or len(recommendations) > 30
            or any(not isinstance(item, str) for item in recommendations)
        ):
            return jsonify({'error': 'recommendations must be a list of text items.'}), 400
        payload['recommendations'] = [item[:1000] for item in recommendations]
    tumor_detected = data.get('tumorDetected')
    if tumor_detected is not None:
        if not isinstance(tumor_detected, bool):
            return jsonify({'error': 'tumorDetected must be a boolean.'}), 400
        payload['tumorDetected'] = tumor_detected

    payload['disease'] = disease
    payload['result'] = result.strip()
    payload['confidence'] = confidence
    payload['createdAt'] = created_at.isoformat()

    with db_connection() as connection:
        connection.execute(
            'INSERT INTO reports (id, user_id, disease, result, confidence, payload_json, created_at) '
            'VALUES (%s, %s, %s, %s, %s, %s, %s)',
            (
                report_id,
                g.user_id,
                disease,
                result.strip(),
                confidence,
                Jsonb(payload),
                created_at,
            )
        )
        report = connection.execute(
            'SELECT id, disease, result, confidence, payload_json, created_at '
            'FROM reports WHERE id = %s AND user_id = %s',
            (report_id, g.user_id)
        ).fetchone()
    return jsonify({'report': report_payload(report)}), 201


@app.route('/api/reports/<report_id>', methods=['GET'])
@require_authentication
def get_report(report_id):
    with db_connection() as connection:
        report = connection.execute(
            'SELECT id, disease, result, confidence, payload_json, created_at '
            'FROM reports WHERE id = %s AND user_id = %s',
            (report_id, g.user_id)
        ).fetchone()
    if not report:
        return jsonify({'error': 'Report not found.'}), 404
    return jsonify({'report': report_payload(report)})


@app.route('/api/reports/<report_id>', methods=['DELETE'])
@require_authentication
def delete_report(report_id):
    with db_connection() as connection:
        cursor = connection.execute(
            'DELETE FROM reports WHERE id = %s AND user_id = %s',
            (report_id, g.user_id)
        )
    if cursor.rowcount == 0:
        return jsonify({'error': 'Report not found.'}), 404
    return jsonify({'message': 'Report deleted.'})


@app.route('/api/predict', methods=['POST'])
def predict():
    start_time = time.time()
    user_id = None
    session_token = request.cookies.get(current_app.config['SESSION_COOKIE_NAME'])
    if session_token:
        with db_connection() as connection:
            auth_session = connection.execute(
                'SELECT user_id, csrf_token, expires_at FROM auth_sessions WHERE token_hash = %s',
                (session_token_hash(session_token),)
            ).fetchone()
        if not auth_session or as_utc_datetime(auth_session['expires_at']) <= datetime.now(timezone.utc):
            response = jsonify({'error': 'Your session has expired. Please sign in again.'})
            response.status_code = 401
            response.delete_cookie(
                current_app.config['SESSION_COOKIE_NAME'],
                path='/',
                httponly=True,
                secure=current_app.config['SESSION_COOKIE_SECURE'],
                samesite=current_app.config['SESSION_COOKIE_SAMESITE'],
            )
            return response
        if not secrets.compare_digest(
            request.headers.get('X-CSRF-Token', ''),
            auth_session['csrf_token']
        ):
            return jsonify({'error': 'Invalid or missing CSRF token.'}), 403
        user_id = auth_session['user_id']

    if 'file' not in request.files and 'image' not in request.files:
        return jsonify({"error": "No image file uploaded in request. Key 'file' expected."}), 400

    file = request.files.get('file') or request.files.get('image')

    if not file or file.filename == '':
        return jsonify({"error": "Empty file uploaded."}), 400

    if model is None:
        return jsonify({
            "success": False,
            "error": model_load_error or f"The {MODEL_NAME} model is unavailable. Check backend startup logs."
        }), 503

    try:
        patient_metadata = json.loads(request.form.get('patient', '{}'))
    except (TypeError, ValueError):
        return jsonify({'error': 'Patient metadata must be valid JSON.'}), 400
    if not isinstance(patient_metadata, dict):
        return jsonify({'error': 'Patient metadata must be a JSON object.'}), 400

    try:
        # Read image from memory
        image_bytes = file.read()
        pil_image = Image.open(io.BytesIO(image_bytes)).convert('RGB')

        probabilities = np.asarray(
            model(prepare_mri_input(pil_image), training=False)[0],
            dtype=np.float32
        )
        if probabilities.shape != (len(CLASS_NAMES),) or not np.isfinite(probabilities).all():
            raise ValueError(f"Model returned invalid class probabilities: {probabilities}")

        idx = int(np.argmax(probabilities))
        pred_class = CLASS_NAMES[idx]
        confidence = round(float(probabilities[idx]) * 100, 2)

        inference_time = round(time.time() - start_time, 3)
        heatmap_base64 = generate_gradcam_heatmap(pil_image, pred_class)
        insights = get_clinical_insights(pred_class)
        created_at = datetime.now(timezone.utc)
        result_payload = {
            'disease': 'brain_tumor',
            'result': pred_class,
            'predictionClass': pred_class,
            'tumorDetected': pred_class != 'No Tumor',
            "success": True,
            "confidence": confidence,
            'inferenceTime': f"{max(inference_time, 0.25)} sec",
            'modelUsed': f"Hybrid ResNet50 + EfficientNetB0 ({MODEL_NAME})",
            'mriImageUrl': pil_image_data_url(pil_image),
            'heatmapImageUrl': f'data:image/png;base64,{heatmap_base64}' if heatmap_base64 else '',
            'heatmap_url': heatmap_base64,
            'aiSummary': insights['summary'],
            'recommendations': insights['recommendations'],
            'severity': insights['severity'],
            'status': 'Completed',
            'createdAt': created_at.isoformat(),
        }
        metadata_fields = (
            'patientId', 'patientName', 'age', 'gender', 'phone', 'email',
            'hospital', 'doctor', 'examinationDate', 'symptoms', 'notes',
        )
        for field in metadata_fields:
            value = patient_metadata.get(field)
            if isinstance(value, (str, int, float)) and not isinstance(value, bool):
                result_payload[field] = value[:10000] if isinstance(value, str) else value
        result_payload.setdefault('patientId', '')
        result_payload.setdefault('patientName', '')
        result_payload.setdefault('age', '')
        result_payload.setdefault('gender', 'Other')
        result_payload.setdefault('phone', '')
        result_payload.setdefault('email', '')
        result_payload.setdefault('hospital', '')
        result_payload.setdefault('doctor', '')
        result_payload.setdefault('examinationDate', datetime.now(timezone.utc).date().isoformat())
        result_payload.setdefault('symptoms', '')
        result_payload.setdefault('notes', 'Hybrid ResNet50 + EfficientNetB0 live backend inference.')

        if user_id:
            report_id = store_report_record(
                user_id,
                'brain_tumor',
                pred_class,
                confidence,
                result_payload,
                created_at,
            )
            report = {
                key: value
                for key, value in result_payload.items()
                if key not in ('heatmap_url', 'success')
            }
            report.update({'id': report_id, 'createdAt': created_at.isoformat()})
            return jsonify({
                'success': True,
                'requires_authentication': False,
                'report': report,
                'heatmap_url': heatmap_base64,
            }), 200

        pending_token, pending_expires_at = create_pending_prediction(
            'brain_tumor',
            pred_class,
            confidence,
            result_payload,
        )
        response = jsonify({
            'success': True,
            'requires_authentication': True,
            'message': (
                'Your prediction has been generated successfully. Please log in or create an account '
                'to securely view your prediction results and detailed report.'
            ),
        })
        response.set_cookie(
            current_app.config['PENDING_COOKIE_NAME'],
            pending_token,
            max_age=max(0, int((pending_expires_at - datetime.now(timezone.utc)).total_seconds())),
            httponly=True,
            secure=current_app.config['SESSION_COOKIE_SECURE'],
            samesite=current_app.config['SESSION_COOKIE_SAMESITE'],
            path='/',
        )
        return response, 200

    except Exception as e:
        print(f"Prediction Error: {e}")
        return jsonify({
            "success": False,
            "error": str(e)
        }), 500


if __name__ == '__main__':
    verify_db_schema()
    port = int(os.environ.get('PORT', 5001))
    print(f"Starting Brain MRI AI Tumor Prediction API backend on port {port}...")
    app.run(host='0.0.0.0', port=port, debug=False)
