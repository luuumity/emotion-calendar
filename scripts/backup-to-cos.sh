#!/usr/bin/env bash
# emotion-calendar COS 备份：sqlite3 在线备份 → gzip →（可选 GPG 加密）→ 上传腾讯云 COS
#
# 配置从 /etc/emotion-backup/cos.env 读取（含 SecretId/SecretKey，仅存服务器，绝不入库）。
# 配置模板见同目录 cos.env.example。
# coscli 配置默认读取 /etc/emotion-backup/cos.yaml（chmod 600，部署时生成）。
# 加密开关：cos.env 中 BACKUP_ENCRYPT=1 时启用 GPG AES256 对称加密（默认 0 不加密），
# 开启加密需要 /etc/emotion-backup/gpg-passphrase 口令文件，并建议离线保存口令。
set -euo pipefail

COS_ENV_FILE="${COS_ENV_FILE:-/etc/emotion-backup/cos.env}"
COS_CONFIG="${COS_CONFIG:-/etc/emotion-backup/cos.yaml}"
DB_PATH="${DB_PATH:-/opt/emotion-calendar/data/emotion.db}"
COSCLI="${COSCLI:-/usr/local/bin/coscli}"
# shellcheck disable=SC1090
source "$COS_ENV_FILE"

ENCRYPT="${BACKUP_ENCRYPT:-0}"
TS="$(date +%F-%H%M)"
# 把数据库 schema 版本写进文件名，COS 控制台列表里即可辨认，无需下载
SCHEMA="$(sqlite3 "$DB_PATH" 'PRAGMA user_version;')"
BASE="emotion-${TS}-v${SCHEMA}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

sqlite3 "$DB_PATH" ".backup '${TMP}/${BASE}.db'"
gzip -9 "${TMP}/${BASE}.db"

if [ "$ENCRYPT" = "1" ]; then
  NAME="${BASE}.db.gz.gpg"
  gpg --batch --yes --symmetric --cipher-algo AES256 \
    --passphrase-file /etc/emotion-backup/gpg-passphrase \
    -o "${TMP}/${NAME}" "${TMP}/${BASE}.db.gz"
else
  NAME="${BASE}.db.gz"
fi

"$COSCLI" -c "$COS_CONFIG" cp "${TMP}/${NAME}" "cos://${COS_BUCKET}/backups/${NAME}" >/dev/null

echo "UPLOADED: backups/${NAME} ($(stat -c%s "${TMP}/${NAME}") bytes, schema=v${SCHEMA}, encrypt=${ENCRYPT})"
