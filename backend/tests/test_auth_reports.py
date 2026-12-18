import io
import json
import os
import unittest
from datetime import datetime, timezone
from urllib.parse import urlsplit

import numpy as np
from PIL import Image

import sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import app as backend_app


TEST_DATABASE_URL = os.environ.get('CORTEX_TEST_DATABASE_URL')


@unittest.skipUnless(
    TEST_DATABASE_URL,
    'Set CORTEX_TEST_DATABASE_URL to a dedicated PostgreSQL database ending in _test.',
)
class AuthenticationAndReportTests(unittest.TestCase):
    def setUp(self):
        database_name = urlsplit(TEST_DATABASE_URL).path.rstrip('/').rsplit('/', 1)[-1]
        if not database_name.endswith(('_test', '_tests')):
            raise RuntimeError(
                'CORTEX_TEST_DATABASE_URL must point to a dedicated database ending in _test.'
            )
        backend_app.app.config.update(
            DATABASE_URL=TEST_DATABASE_URL,
            TESTING=True,
        )
        backend_app.init_db()
        with backend_app.app.app_context():
            with backend_app.db_connection() as connection:
                connection.execute(
                    'TRUNCATE TABLE pending_predictions, auth_sessions, reports, users CASCADE'
                )
        self.client = backend_app.app.test_client()

    def create_account(self, client, email):
        return client.post('/api/auth/signup', json={
            'name': 'Test User',
            'email': email,
            'password': 'StrongPassword123!',
            'confirmPassword': 'StrongPassword123!',
        })

    def sign_in(self, client, email):
        response = client.post('/api/auth/login', json={
            'email': email,
            'password': 'StrongPassword123!',
        })
        self.assertEqual(response.status_code, 200)
        self.assertIn('httponly', response.headers.get('Set-Cookie', '').lower())
        return response.get_json()['csrfToken']

    def test_local_frontend_origin_can_call_credentialed_auth_api(self):
        response = self.client.get(
            '/api/auth/me',
            headers={'Origin': 'http://localhost:3001'},
        )
        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.headers.get('Access-Control-Allow-Origin'),
            'http://localhost:3001',
        )
        self.assertEqual(response.headers.get('Access-Control-Allow-Credentials'), 'true')

    def test_registration_hashes_password_and_rejects_duplicate_email(self):
        created = self.create_account(self.client, 'one@example.com')
        self.assertEqual(created.status_code, 201)
        duplicate = self.create_account(self.client, 'ONE@example.com')
        self.assertEqual(duplicate.status_code, 409)

        with backend_app.app.app_context():
            with backend_app.db_connection() as connection:
                stored_hash = connection.execute(
                    'SELECT password_hash FROM users WHERE email = %s',
                    ('one@example.com',)
                ).fetchone()['password_hash']
        self.assertNotEqual(stored_hash, 'StrongPassword123!')
        self.assertTrue(backend_app.check_password_hash(stored_hash, 'StrongPassword123!'))

    def test_simple_six_character_password_is_allowed_and_short_password_is_rejected(self):
        short_password = self.client.post('/api/auth/signup', json={
            'name': 'Test User',
            'email': 'short@example.com',
            'password': 'abc12',
            'confirmPassword': 'abc12',
        })
        self.assertEqual(short_password.status_code, 400)

        simple_password = self.client.post('/api/auth/signup', json={
            'name': 'Test User',
            'email': 'simple@example.com',
            'password': 'abcdef',
            'confirmPassword': 'abcdef',
        })
        self.assertEqual(simple_password.status_code, 201)
        login = self.client.post('/api/auth/login', json={
            'email': 'simple@example.com',
            'password': 'abcdef',
        })
        self.assertEqual(login.status_code, 200)

        mismatch = self.client.post('/api/auth/signup', json={
            'name': 'Test User',
            'email': 'mismatch@example.com',
            'password': 'abcdef',
            'confirmPassword': 'abcdeg',
        })
        self.assertEqual(mismatch.status_code, 400)

    def test_expired_session_is_rejected(self):
        self.create_account(self.client, 'expired@example.com')
        self.sign_in(self.client, 'expired@example.com')
        token = self.client.get_cookie('cortex_session').value
        with backend_app.app.app_context():
            with backend_app.db_connection() as connection:
                connection.execute(
                    'UPDATE auth_sessions SET expires_at = %s WHERE token_hash = %s',
                    (
                        datetime(2000, 1, 1, tzinfo=timezone.utc),
                        backend_app.session_token_hash(token),
                    )
                )
        self.assertEqual(self.client.get('/api/auth/me').status_code, 401)
        self.assertEqual(self.client.get('/api/reports').status_code, 401)

    def test_guest_prediction_is_redacted_until_login_then_claimed_by_account(self):
        self.create_account(self.client, 'pending@example.com')
        image_buffer = io.BytesIO()
        Image.new('RGB', (32, 32), color=(100, 100, 100)).save(image_buffer, format='PNG')
        image_buffer.seek(0)

        class FakeModel:
            def __call__(self, _image, training=False):
                return np.array([[0.9, 0.03, 0.04, 0.03]], dtype=np.float32)

        original_model = backend_app.model
        original_heatmap = backend_app.generate_gradcam_heatmap
        try:
            backend_app.model = FakeModel()
            backend_app.generate_gradcam_heatmap = lambda _image, _prediction: 'private-heatmap'
            response = self.client.post(
                '/api/predict',
                data={
                    'file': (image_buffer, 'scan.png'),
                    'patient': json.dumps({'patientName': 'Private Patient'}),
                },
                content_type='multipart/form-data',
            )
        finally:
            backend_app.model = original_model
            backend_app.generate_gradcam_heatmap = original_heatmap

        self.assertEqual(response.status_code, 200)
        public_payload = response.get_json()
        self.assertTrue(public_payload['requires_authentication'])
        self.assertNotIn('prediction_class', public_payload)
        self.assertNotIn('confidence', public_payload)
        self.assertNotIn('Glioma', response.get_data(as_text=True))
        self.assertIn('httponly', response.headers.get('Set-Cookie', '').lower())

        login = self.client.post('/api/auth/login', json={
            'email': 'pending@example.com',
            'password': 'StrongPassword123!',
        })
        self.assertEqual(login.status_code, 200)
        pending_report_ids = login.get_json()['pendingReportIds']
        self.assertEqual(len(pending_report_ids), 1)
        self.assertNotIn('Glioma', login.get_data(as_text=True))

        report_response = self.client.get(f'/api/reports/{pending_report_ids[0]}')
        self.assertEqual(report_response.status_code, 200)
        self.assertEqual(report_response.get_json()['report']['predictionClass'], 'Glioma')
        self.assertEqual(report_response.get_json()['report']['patientName'], 'Private Patient')

        anonymous_client = backend_app.app.test_client()
        self.assertEqual(
            anonymous_client.get(f'/api/reports/{pending_report_ids[0]}').status_code,
            401
        )

    def test_authenticated_prediction_returns_and_saves_report(self):
        self.create_account(self.client, 'authenticated@example.com')
        csrf = self.sign_in(self.client, 'authenticated@example.com')
        image_buffer = io.BytesIO()
        Image.new('RGB', (32, 32), color=(100, 100, 100)).save(image_buffer, format='PNG')
        image_buffer.seek(0)

        class FakeModel:
            def __call__(self, _image, training=False):
                return np.array([[0.03, 0.9, 0.04, 0.03]], dtype=np.float32)

        original_model = backend_app.model
        original_heatmap = backend_app.generate_gradcam_heatmap
        try:
            backend_app.model = FakeModel()
            backend_app.generate_gradcam_heatmap = lambda _image, _prediction: 'private-heatmap'
            response = self.client.post(
                '/api/predict',
                data={'file': (image_buffer, 'scan.png')},
                headers={'X-CSRF-Token': csrf},
                content_type='multipart/form-data',
            )
        finally:
            backend_app.model = original_model
            backend_app.generate_gradcam_heatmap = original_heatmap

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.get_json()['requires_authentication'])
        self.assertEqual(response.get_json()['report']['predictionClass'], 'Meningioma')
        self.assertEqual(len(self.client.get('/api/reports').get_json()['reports']), 1)

    def test_user_report_download_is_recorded_in_activity(self):
        self.create_account(self.client, 'download@example.com')
        csrf = self.sign_in(self.client, 'download@example.com')
        created = self.client.post(
            '/api/reports',
            json={'disease': 'brain_tumor', 'result': 'Glioma', 'confidence': 93.5},
            headers={'X-CSRF-Token': csrf},
        )
        self.assertEqual(created.status_code, 201)
        report_id = created.get_json()['report']['id']

        downloaded = self.client.post(
            f'/api/reports/{report_id}/download',
            headers={'X-CSRF-Token': csrf},
        )
        self.assertEqual(downloaded.status_code, 200)

        with backend_app.app.app_context():
            with backend_app.db_connection() as connection:
                event = connection.execute(
                    'SELECT a.action, u.email FROM admin_audit_logs a '
                    'JOIN users u ON u.id = a.actor_id '
                    'WHERE a.resource_id = %s AND a.action = %s',
                    (report_id, 'report.download')
                ).fetchone()
        self.assertEqual(event['action'], 'report.download')
        self.assertEqual(event['email'], 'download@example.com')

    def test_reports_are_private_csrf_protected_and_logout_invalidates_session(self):
        self.assertEqual(self.client.get('/api/reports').status_code, 401)
        self.create_account(self.client, 'one@example.com')
        csrf = self.sign_in(self.client, 'one@example.com')

        report_response = self.client.post('/api/reports', json={
            'disease': 'brain_tumor',
            'predictionClass': 'Glioma',
            'confidence': 97.4,
            'patientName': 'Private Patient',
        }, headers={'X-CSRF-Token': csrf})
        self.assertEqual(report_response.status_code, 201)
        report_id = report_response.get_json()['report']['id']

        missing_csrf = self.client.post('/api/reports', json={
            'disease': 'brain_tumor',
            'predictionClass': 'No Tumor',
        })
        self.assertEqual(missing_csrf.status_code, 403)

        second_client = backend_app.app.test_client()
        self.create_account(second_client, 'two@example.com')
        self.sign_in(second_client, 'two@example.com')
        self.assertEqual(second_client.get('/api/reports').get_json()['reports'], [])
        self.assertEqual(second_client.get(f'/api/reports/{report_id}').status_code, 404)

        own_history = self.client.get('/api/reports').get_json()['reports']
        self.assertEqual(len(own_history), 1)
        self.assertEqual(own_history[0]['patientName'], 'Private Patient')
        self.assertEqual(self.client.post(
            '/api/auth/logout',
            headers={'X-CSRF-Token': csrf}
        ).status_code, 200)
        self.assertEqual(self.client.get('/api/reports').status_code, 401)


if __name__ == '__main__':
    unittest.main()
