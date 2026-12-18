import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import app as backend_app
import reset_admin_password


class FakeResult:
    def __init__(self, row=None):
        self.row = row

    def fetchone(self):
        return self.row


class FakeConnection:
    def __init__(self, administrator=None):
        self.administrator = administrator
        self.executed = []

    def execute(self, query, params=()):
        self.executed.append((query, params))
        if query.startswith('SELECT id, name, email FROM users'):
            return FakeResult(self.administrator)
        return FakeResult()


class ResetAdminPasswordTests(unittest.TestCase):
    def test_reset_hashes_password_revokes_sessions_and_audits(self):
        connection = FakeConnection({
            'id': 'admin-1',
            'name': 'Cortex Admin',
            'email': 'cortexadmin@gmail.com',
        })

        administrator = reset_admin_password.reset_password(
            connection,
            ' CORTEXADMIN@GMAIL.COM ',
            'A-unique-admin-password-2026!',
        )

        update = next(
            params for query, params in connection.executed
            if query.startswith('UPDATE users SET password_hash')
        )
        self.assertTrue(backend_app.check_password_hash(
            update[0],
            'A-unique-admin-password-2026!',
        ))
        self.assertEqual(update[1], administrator['id'])
        self.assertTrue(any(
            query == 'DELETE FROM auth_sessions WHERE user_id = %s'
            and params == (administrator['id'],)
            for query, params in connection.executed
        ))
        self.assertTrue(any(
            query.startswith('INSERT INTO admin_audit_logs')
            and params[1] == 'admin.password_reset'
            for query, params in connection.executed
        ))

    def test_reset_rejects_short_password_before_database_access(self):
        connection = FakeConnection()

        with self.assertRaisesRegex(ValueError, '12 and 128 characters'):
            reset_admin_password.reset_password(
                connection,
                'cortexadmin@gmail.com',
                'short',
            )

        self.assertEqual(connection.executed, [])

    def test_reset_requires_an_existing_admin_account(self):
        connection = FakeConnection()

        with self.assertRaisesRegex(ValueError, 'No administrator account'):
            reset_admin_password.reset_password(
                connection,
                'cortexadmin@gmail.com',
                'A-unique-admin-password-2026!',
            )

        self.assertFalse(any(
            query.startswith('UPDATE users SET password_hash')
            for query, _ in connection.executed
        ))


if __name__ == '__main__':
    unittest.main()
