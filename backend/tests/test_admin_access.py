import contextlib
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import app as backend_app


class FakeResult:
    def __init__(self, row=None):
        self.row = row

    def fetchone(self):
        return self.row


class FakeConnection:
    def __init__(self, user):
        self.user = user
        self.executed = []
        self.session_exists = True
        self.csrf_token = 'csrf-token'
        self.recent_failures = 0

    def execute(self, query, params=()):
        self.executed.append((query, params))
        if 'FROM auth_sessions' in query and query.lstrip().startswith('SELECT'):
            if not self.session_exists:
                return FakeResult(None)
            return FakeResult({
                'user_id': 'user-1',
                'csrf_token': self.csrf_token,
                'expires_at': datetime.now(timezone.utc) + timedelta(hours=1),
                'role': self.user['role'],
            })
        if query.lstrip().startswith('INSERT INTO auth_sessions'):
            self.session_exists = True
            self.csrf_token = params[2]
        if query.lstrip().startswith('UPDATE users SET password_hash = %s'):
            self.user['password_hash'] = params[0]
        if query.lstrip().startswith('DELETE FROM auth_sessions WHERE token_hash'):
            self.session_exists = False
        if 'FROM users WHERE id = %s' in query and query.lstrip().startswith('SELECT'):
            return FakeResult(self.user)
        if "FROM users WHERE UPPER(role) = 'ADMIN' AND LOWER(name) = %s" in query:
            if (
                str(self.user['role']).upper() == 'ADMIN'
                and self.user['name'].lower() == params[0]
            ):
                return FakeResult(self.user)
            return FakeResult(None)
        if 'FROM users WHERE LOWER(email) = %s AND UPPER(role) <> %s' in query:
            if (
                str(self.user['role']).upper() != 'ADMIN'
                and self.user['email'].lower() == params[0]
            ):
                return FakeResult(self.user)
            return FakeResult(None)
        if 'FROM users WHERE LOWER(email) = %s' in query:
            return FakeResult(self.user)
        if 'SELECT COUNT(*) AS count FROM admin_audit_logs' in query:
            return FakeResult({'count': self.recent_failures})
        if 'SELECT created_at FROM admin_audit_logs' in query:
            return FakeResult(None)
        return FakeResult(None)


class AdminAccessTests(unittest.TestCase):
    def setUp(self):
        backend_app.app.config.update(TESTING=True, SESSION_COOKIE_SECURE=False)
        self.user = {
            'id': 'user-1',
            'name': 'Clinic Admin',
            'email': 'admin@example.com',
            'role': 'Admin',
            'hospital_name': 'Cortex Clinic',
            'password_hash': backend_app.generate_password_hash('A-very-strong-admin-password'),
        }
        self.connection = FakeConnection(self.user)
        self.client = backend_app.app.test_client()

    @contextlib.contextmanager
    def fake_database(self):
        yield self.connection

    def use_fake_database(self):
        return patch.object(backend_app, 'db_connection', self.fake_database)

    def test_startup_removes_only_expired_auth_sessions(self):
        with self.use_fake_database():
            backend_app.verify_db_schema()

        cleanup = next(
            (params for query, params in self.connection.executed
             if query == 'DELETE FROM auth_sessions WHERE expires_at <= %s'),
            None,
        )
        self.assertIsNotNone(cleanup)
        self.assertLessEqual(cleanup[0], datetime.now(timezone.utc))

    def test_admin_api_rejects_anonymous_requests(self):
        with self.use_fake_database():
            response = self.client.get('/api/admin/overview')
        self.assertEqual(response.status_code, 401)

    def test_admin_api_rejects_signed_in_non_admin(self):
        self.user['role'] = 'Doctor'
        self.client.set_cookie('cortex_session', 'valid-session')
        with self.use_fake_database():
            response = self.client.get('/api/admin/me')
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.get_json()['error'], 'Doctor sign-in is no longer available.')

    def test_shared_login_authenticates_admin_and_profile_is_protected(self):
        with self.use_fake_database():
            login = self.client.post('/api/auth/login', json={
                'email': 'admin@example.com',
                'password': 'A-very-strong-admin-password',
            })
            self.assertEqual(login.status_code, 200)
            self.assertIn('httponly', login.headers.get('Set-Cookie', '').lower())
            self.assertEqual(login.get_json()['user']['role'], 'Admin')
            self.assertTrue(any(
                'INSERT INTO admin_audit_logs' in query and params[1] == 'admin.login'
                for query, params in self.connection.executed
            ))

            profile = self.client.get('/api/admin/me')
        self.assertEqual(profile.status_code, 200)
        self.assertEqual(profile.get_json()['admin']['email'], 'admin@example.com')

    def test_shared_login_authenticates_users_and_logs_the_actor(self):
        self.user['role'] = 'User'
        with self.use_fake_database():
            response = self.client.post('/api/auth/login', json={
                'email': 'admin@example.com',
                'password': 'A-very-strong-admin-password',
            })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()['user']['role'], 'User')
        self.assertTrue(any(
            'INSERT INTO admin_audit_logs' in query and params[1] == 'auth.login'
            for query, params in self.connection.executed
        ))

    def test_admin_login_mode_uses_administrator_name(self):
        with self.use_fake_database():
            response = self.client.post('/api/auth/login', json={
                'loginMode': 'admin',
                'adminName': 'Clinic Admin',
                'password': 'A-very-strong-admin-password',
            })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()['user']['role'], 'Admin')

    def test_user_login_mode_cannot_authenticate_admin_account(self):
        with self.use_fake_database():
            response = self.client.post('/api/auth/login', json={
                'loginMode': 'user',
                'email': 'admin@example.com',
                'password': 'A-very-strong-admin-password',
            })
        self.assertEqual(response.status_code, 401)
        self.assertFalse(any(
            'INSERT INTO auth_sessions' in query
            for query, _ in self.connection.executed
        ))

    def test_admin_login_does_not_authenticate_normal_clinic_accounts(self):
        self.user['role'] = 'Doctor'
        with self.use_fake_database():
            response = self.client.post('/api/admin/login', json={
                'email': 'admin@example.com',
                'password': 'A-very-strong-admin-password',
            })
        self.assertEqual(response.status_code, 401)
        self.assertNotIn('cortex_session', response.headers.get('Set-Cookie', ''))

    def test_admin_login_rate_limit_blocks_after_eight_failures(self):
        self.connection.recent_failures = 8
        with self.use_fake_database():
            response = self.client.post('/api/admin/login', json={
                'email': 'admin@example.com',
                'password': 'A-very-strong-admin-password',
            })
        self.assertEqual(response.status_code, 429)
        self.assertFalse(any('INSERT INTO auth_sessions' in query for query, _ in self.connection.executed))

    def test_public_signup_creates_user_accounts(self):
        with self.use_fake_database():
            response = self.client.post('/api/auth/signup', json={
                'name': 'Public User',
                'email': 'user@example.com',
                'password': 'StrongPassword123!',
                'confirmPassword': 'StrongPassword123!',
            })
        self.assertEqual(response.status_code, 201)
        insert = next(
            (params for query, params in self.connection.executed if 'INSERT INTO users' in query),
            None,
        )
        self.assertIsNotNone(insert)
        self.assertEqual(insert[4], 'User')
        self.assertTrue(any(
            'INSERT INTO admin_audit_logs' in query and params[1] == 'auth.signup'
            for query, params in self.connection.executed
        ))

    def test_public_signup_rejects_doctor_role(self):
        with self.use_fake_database():
            response = self.client.post('/api/auth/signup', json={
                'name': 'Existing Doctor',
                'email': 'doctor@example.com',
                'password': 'StrongPassword123!',
                'confirmPassword': 'StrongPassword123!',
                'role': 'Doctor',
            })
        self.assertEqual(response.status_code, 400)
        self.assertFalse(any('INSERT INTO users' in query for query, _ in self.connection.executed))

    def test_public_login_rejects_existing_doctor_accounts(self):
        self.user['role'] = 'Doctor'
        with self.use_fake_database():
            response = self.client.post('/api/auth/login', json={
                'email': 'admin@example.com',
                'password': 'A-very-strong-admin-password',
            })
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.get_json()['error'], 'Doctor sign-in is no longer available.')

    def test_existing_doctor_session_cannot_run_predictions(self):
        self.user['role'] = 'Doctor'
        self.client.set_cookie('cortex_session', 'valid-session')
        with self.use_fake_database():
            response = self.client.post(
                '/api/predict',
                headers={'X-CSRF-Token': 'csrf-token'},
                content_type='multipart/form-data',
            )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.get_json()['error'], 'Doctor sign-in is no longer available.')

    def test_regular_user_can_reach_prediction_endpoint(self):
        self.user['role'] = 'User'
        self.client.set_cookie('cortex_session', 'valid-session')
        with self.use_fake_database():
            response = self.client.post(
                '/api/predict',
                headers={'X-CSRF-Token': 'csrf-token'},
                content_type='multipart/form-data',
            )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.get_json()['error'],
            "No image file uploaded in request. Key 'file' expected.",
        )

    def test_public_signup_rejects_admin_role(self):
        with self.use_fake_database():
            response = self.client.post('/api/auth/signup', json={
                'name': 'Public User',
                'email': 'new-user@example.com',
                'password': 'StrongPassword123!',
                'confirmPassword': 'StrongPassword123!',
                'role': 'Admin',
            })
        self.assertEqual(response.status_code, 400)
        self.assertFalse(any('INSERT INTO users' in query for query, _ in self.connection.executed))

    def test_admin_mutations_require_csrf(self):
        self.client.set_cookie('cortex_session', 'valid-session')
        with self.use_fake_database():
            response = self.client.post('/api/admin/logout')
            password_response = self.client.post('/api/admin/password', json={
                'currentPassword': 'A-very-strong-admin-password',
                'newPassword': 'A-new-very-strong-password',
                'confirmPassword': 'A-new-very-strong-password',
            })
        self.assertEqual(response.status_code, 403)
        self.assertEqual(password_response.status_code, 403)

    def test_admin_can_change_password_and_other_sessions_are_invalidated(self):
        self.client.set_cookie('cortex_session', 'valid-session')
        with self.use_fake_database():
            response = self.client.post(
                '/api/admin/password',
                headers={'X-CSRF-Token': 'csrf-token'},
                json={
                    'currentPassword': 'A-very-strong-admin-password',
                    'newPassword': 'A-new-very-strong-password',
                    'confirmPassword': 'A-new-very-strong-password',
                },
            )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(backend_app.check_password_hash(
            self.user['password_hash'],
            'A-new-very-strong-password',
        ))
        self.assertTrue(any(
            'DELETE FROM auth_sessions WHERE user_id = %s AND token_hash <> %s' in query
            for query, _ in self.connection.executed
        ))
        self.assertTrue(any(
            'INSERT INTO admin_audit_logs' in query and params[1] == 'admin.password_changed'
            for query, params in self.connection.executed
        ))

    def test_admin_password_change_rejects_wrong_current_password(self):
        self.client.set_cookie('cortex_session', 'valid-session')
        with self.use_fake_database():
            response = self.client.post(
                '/api/admin/password',
                headers={'X-CSRF-Token': 'csrf-token'},
                json={
                    'currentPassword': 'incorrect-password',
                    'newPassword': 'A-new-very-strong-password',
                    'confirmPassword': 'A-new-very-strong-password',
                },
            )
        self.assertEqual(response.status_code, 401)
        self.assertFalse(any(
            query.lstrip().startswith('UPDATE users SET password_hash')
            for query, _ in self.connection.executed
        ))

    def test_admin_password_change_rejects_short_or_mismatched_passwords(self):
        self.client.set_cookie('cortex_session', 'valid-session')
        with self.use_fake_database():
            short_password = self.client.post(
                '/api/admin/password',
                headers={'X-CSRF-Token': 'csrf-token'},
                json={
                    'currentPassword': 'A-very-strong-admin-password',
                    'newPassword': 'short',
                    'confirmPassword': 'short',
                },
            )
            mismatched_password = self.client.post(
                '/api/admin/password',
                headers={'X-CSRF-Token': 'csrf-token'},
                json={
                    'currentPassword': 'A-very-strong-admin-password',
                    'newPassword': 'A-new-very-strong-password',
                    'confirmPassword': 'A-different-strong-password',
                },
            )
        self.assertEqual(short_password.status_code, 400)
        self.assertEqual(mismatched_password.status_code, 400)

    def test_admin_password_change_is_rate_limited(self):
        self.connection.recent_failures = 8
        self.client.set_cookie('cortex_session', 'valid-session')
        with self.use_fake_database():
            response = self.client.post(
                '/api/admin/password',
                headers={'X-CSRF-Token': 'csrf-token'},
                json={
                    'currentPassword': 'A-very-strong-admin-password',
                    'newPassword': 'A-new-very-strong-password',
                    'confirmPassword': 'A-new-very-strong-password',
                },
            )
        self.assertEqual(response.status_code, 429)
        self.assertFalse(any(
            'SELECT password_hash FROM users' in query
            for query, _ in self.connection.executed
        ))

    def test_admin_logout_invalidates_session_and_clears_cookie(self):
        with self.use_fake_database():
            login = self.client.post('/api/admin/login', json={
                'email': 'admin@example.com',
                'password': 'A-very-strong-admin-password',
            })
            csrf_token = login.get_json()['csrfToken']
            session_token = self.client.get_cookie('cortex_session').value
            logout = self.client.post(
                '/api/admin/logout',
                headers={'X-CSRF-Token': csrf_token},
            )
            self.client.set_cookie('cortex_session', session_token)
            after_logout = self.client.get('/api/admin/me')
        self.assertEqual(logout.status_code, 200)
        self.assertIn('max-age=0', logout.headers.get('Set-Cookie', '').lower())
        self.assertEqual(after_logout.status_code, 401)


if __name__ == '__main__':
    unittest.main()
