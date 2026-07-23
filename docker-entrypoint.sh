#!/bin/sh
set -eu

mkdir -p /app/database

npx prisma db push --schema backend/prisma/schema.prisma

exec "$@"
