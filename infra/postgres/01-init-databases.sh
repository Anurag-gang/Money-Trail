#!/bin/sh
set -eu

SONAR_DB="${SONARQUBE_DB:-sonarqube}"
SONAR_USER="${SONARQUBE_DB_USER:-sonarqube}"
SONAR_PASS="${SONARQUBE_DB_PASSWORD:-dev_sonar_change_me}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v sonar_user="$SONAR_USER" \
  -v sonar_pass="$SONAR_PASS" \
  -v sonar_db="$SONAR_DB" <<-'EOSQL'
SELECT format('CREATE ROLE %I WITH LOGIN PASSWORD %L', :'sonar_user', :'sonar_pass')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'sonar_user')
\gexec

SELECT format('ALTER ROLE %I WITH PASSWORD %L', :'sonar_user', :'sonar_pass')
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'sonar_user')
\gexec

SELECT format('CREATE DATABASE %I OWNER %I', :'sonar_db', :'sonar_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'sonar_db')
\gexec

SELECT format('GRANT ALL PRIVILEGES ON DATABASE %I TO %I', :'sonar_db', :'sonar_user')
\gexec
EOSQL
