import os
import tempfile
import unittest

import sys
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import app as backend_app


class AuthenticationAndReportTests(unittest.TestCase):
    def setUp(self):
        self.temporary_directory = tempfile.TemporaryDirectory()
        backend_app.app.config.update(
            DATABASE_PATH=os.path.join(self.temporary_directory.name, 'test.sqlite3'),
            TESTING=True,
        )
        backend_app.init_db()
        self.client = backend_app.app.test_client()

    def tearDown(self):
        self.temporary_directory.cleanup()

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

    def test_registration_hashes_password_and_rejects_duplicate_email(self):
        created = self.create_account(self.client, 'one@example.com')
        self.assertEqual(created.status_code, 201)
        duplicate = self.create_account(self.client, 'ONE@example.com')
        self.assertEqual(duplicate.status_code, 409)

        with backend_app.app.app_context():
            with backend_app.db_connection() as connection:
                stored_hash = connection.execute(
                    'SELECT password_hash FROM users WHERE email = ?',
                    ('one@example.com',)
                ).fetchone()['password_hash']
        self.assertNotEqual(stored_hash, 'StrongPassword123!')
        self.assertTrue(backend_app.check_password_hash(stored_hash, 'StrongPassword123!'))

    def test_password_policy_and_confirmation_are_enforced_by_backend(self):
        weak_password = self.client.post('/api/auth/signup', json={
            'name': 'Test User',
            'email': 'weak@example.com',
            'password': 'password',
            'confirmPassword': 'password',
        })
        self.assertEqual(weak_password.status_code, 400)
        mismatch = self.client.post('/api/auth/signup', json={
            'name': 'Test User',
            'email': 'mismatch@example.com',
            'password': 'StrongPassword123!',
            'confirmPassword': 'DifferentPassword123!',
        })
        self.assertEqual(mismatch.status_code, 400)

    def test_expired_session_is_rejected(self):
        self.create_account(self.client, 'expired@example.com')
        self.sign_in(self.client, 'expired@example.com')
        token = self.client.get_cookie('cortex_session').value
        with backend_app.app.app_context():
            with backend_app.db_connection() as connection:
                connection.execute(
                    'UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?',
                    ('2000-01-01T00:00:00+00:00', backend_app.session_token_hash(token))
                )
        self.assertEqual(self.client.get('/api/auth/me').status_code, 401)
        self.assertEqual(self.client.get('/api/reports').status_code, 401)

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
