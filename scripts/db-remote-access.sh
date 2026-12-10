#!/bin/sh
# Открывает базу для сайта на Vercel (docs/deploy-vercel.md) и закрывает всё остальное.
# Запуск на сервере из корня проекта:  sh scripts/db-remote-access.sh <публичный IP сервера>
# Повторный запуск безопасен: CA сохраняется, сертификат сервера и pg_hba.conf перезаписываются.
#
#  * SSL: свой маленький CA и сертификат сервера на его IP (SAN), всё в каталоге данных PostgreSQL
#    (том pgdata), владелец — postgres. Клиенту нужен только ca.crt (публичный, не секрет).
#  * pg_hba.conf: изнутри контейнера и из Docker-сетей (так приходят подключения с самого сервера
#    через проброс порта) — как раньше, по паролю; из интернета — только su_app к smartuni и только
#    по SSL. Владелец базы, админские и личные логины снаружи не пускаются.
set -eu
IP="${1:?укажите публичный IP сервера: sh scripts/db-remote-access.sh 203.0.113.10}"

docker compose exec -T -u postgres -e IP="$IP" db sh -eu <<'EOS'
cd "$PGDATA"
if [ ! -f ca.crt ]; then
  openssl req -new -x509 -days 3650 -nodes -subj "/CN=smartuni-db-ca" -keyout ca.key -out ca.crt \
    -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
fi
printf 'subjectAltName=IP:%s,DNS:localhost\nextendedKeyUsage=serverAuth\n' "$IP" > server.ext
openssl req -new -nodes -subj "/CN=$IP" -keyout server.key -out server.csr 2>/dev/null
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 825 -out server.crt -extfile server.ext 2>/dev/null
rm -f server.csr server.ext
chmod 600 ca.key server.key

cat > pg_hba.conf <<'HBA'
# TYPE  DATABASE        USER            ADDRESS                 METHOD
# inside the container
local   all             all                                     trust
host    all             all             127.0.0.1/32            trust
host    all             all             ::1/128                 trust
local   replication     all                                     trust
# the server itself (through the Docker port proxy) and Docker networks
host    all             all             172.16.0.0/12           scram-sha-256
host    all             all             192.168.0.0/16          scram-sha-256
# the internet (Vercel): only the web application role, only over TLS
hostssl smartuni        su_app          0.0.0.0/0               scram-sha-256
hostssl smartuni        su_app          ::/0                    scram-sha-256
HBA

psql -q -U su_owner -d smartuni -c "ALTER SYSTEM SET ssl = on" -c "SELECT pg_reload_conf()" >/dev/null
psql -At -U su_owner -d smartuni -c "SHOW ssl"
EOS
