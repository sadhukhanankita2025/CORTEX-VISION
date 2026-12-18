import getpass
import sys
from datetime import datetime, timezone

import app as backend_app


def reset_password(connection, email, password):
    normalized_email = email.strip().lower()
    if not normalized_email:
        raise ValueError('Enter the email address of the administrator account.')
    if not isinstance(password, str) or len(password) < 12 or len(password) > 128:
        raise ValueError('Administrator passwords must be between 12 and 128 characters.')

    administrator = connection.execute(
        "SELECT id, name, email FROM users "
        "WHERE LOWER(email) = %s AND UPPER(role) = 'ADMIN'",
        (normalized_email,)
    ).fetchone()
    if not administrator:
        raise ValueError('No administrator account was found with that email.')

    connection.execute(
        'UPDATE users SET password_hash = %s WHERE id = %s',
        (backend_app.generate_password_hash(password), administrator['id'])
    )
    connection.execute(
        'DELETE FROM auth_sessions WHERE user_id = %s',
        (administrator['id'],)
    )
    connection.execute(
        'INSERT INTO admin_audit_logs '
        '(actor_id, action, status, resource_id, ip_address, details_json, created_at) '
        'VALUES (%s, %s, %s, %s, %s, %s, %s)',
        (
            None,
            'admin.password_reset',
            'success',
            administrator['id'],
            None,
            backend_app.Jsonb({'source': 'local_cli'}),
            datetime.now(timezone.utc),
        )
    )
    return administrator


def main():
    if not sys.stdin.isatty():
        raise SystemExit('Run this command in an interactive terminal.')

    email = input('Administrator email: ').strip()
    password = getpass.getpass('New administrator password (12+ characters): ')
    confirmation = getpass.getpass('Confirm new administrator password: ')
    if password != confirmation:
        raise SystemExit('Passwords do not match.')

    try:
        with backend_app.app.app_context():
            with backend_app.db_connection() as connection:
                administrator = reset_password(connection, email, password)
    except ValueError as error:
        raise SystemExit(str(error)) from error

    print(
        f"Password reset for {administrator['name']}. "
        'All existing administrator sessions were signed out.'
    )


if __name__ == '__main__':
    main()
