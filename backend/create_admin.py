import getpass
import re
import sys
import uuid

import psycopg

import app as backend_app


def main():
    if not sys.stdin.isatty():
        raise SystemExit('Run this command in an interactive terminal.')

    name = input('Administrator name: ').strip()
    email = input('Administrator email: ').strip().lower()
    if not name or len(name) > 120:
        raise SystemExit('Name must be between 1 and 120 characters.')
    if len(email) > 254 or not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+', email):
        raise SystemExit('Enter a valid administrator email address.')

    password = getpass.getpass('Administrator password (12+ characters): ')
    confirmation = getpass.getpass('Confirm administrator password: ')
    if password != confirmation:
        raise SystemExit('Passwords do not match.')
    if len(password) < 12 or len(password) > 128:
        raise SystemExit('Administrator passwords must be between 12 and 128 characters.')

    with backend_app.app.app_context():
        with backend_app.db_connection() as connection:
            connection.execute('SELECT pg_advisory_xact_lock(%s)', (734221901,))
            count = connection.execute(
                "SELECT COUNT(*) AS count FROM users WHERE UPPER(role) = 'ADMIN'"
            ).fetchone()['count']
            if count:
                raise SystemExit(
                    'An administrator already exists. This bootstrap command only creates the first one.'
                )
            try:
                connection.execute(
                    'INSERT INTO users (id, name, email, password_hash, role, hospital_name) '
                    'VALUES (%s, %s, %s, %s, %s, %s)',
                    (
                        str(uuid.uuid4()),
                        name,
                        email,
                        backend_app.generate_password_hash(password),
                        'Admin',
                        '',
                    )
                )
            except psycopg.IntegrityError as error:
                raise SystemExit('An account with this email already exists.') from error

    print('First administrator account created.')


if __name__ == '__main__':
    main()
