#!/bin/sh
set -e

python manage.py migrate --noinput
python manage.py loaddata skill_categories job_categories
python manage.py collectstatic --noinput

exec "$@"
