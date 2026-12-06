# 阿里云部署记录 · emotion.cinnamon.xin（历史归档）

> **归档说明**：通用部署步骤见 [DEPLOY.md](./DEPLOY.md)，腾讯云部署差异见 [DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md)。本文保留阿里云香港实例的现场信息、与 homecare 共存的隔离要求，以及 OSS 备份的服务器端细节，仅供回查/回滚参考，不再更新。

## 1. 现场信息

| 项目 | 值 |
| --- | --- |
| 云厂商 / 地域 | 阿里云 · 中国香港 |
| 公网 IP | `43.103.44.162` |
| 系统 / 登录 | Ubuntu 22.04，`root` |
| 代码目录 | `/opt/emotion-calendar` |
| 监听端口 | `127.0.0.1:3100` |
| systemd 服务 | `emotion-calendar.service` |
| Nginx 站点 | `/etc/nginx/sites-available/emotion-calendar.conf` |
| 域名 | `emotion.cinnamon.xin` |
| 数据库 | `/opt/emotion-calendar/data/emotion.db` |
| 本地备份 | 每天 03:10，`/usr/local/bin/emotion-backup.sh`，保留 14 天 |
| 异地备份 | 每天 03:40 上传阿里云 OSS，脚本 `scripts/backup-to-oss.sh` |

除端口和域名外，其余步骤与 [DEPLOY.md](./DEPLOY.md) 一致，把 `3001` 换成 `3100`、`emotion.your-domain.com` 换成 `emotion.cinnamon.xin` 即可。

## 2. 与 homecare 共存（重要）

这台服务器上同时运行着 `homecare.cinnamon.xin`（`/opt/homecare`、`homecare-api.service`）。emotion 只新增下面这些资源，**不修改、不重启** homecare 的任何文件或服务：

| 项目 | 本应用使用 | homecare 使用（不要动） |
| --- | --- | --- |
| 代码目录 | `/opt/emotion-calendar` | `/opt/homecare` |
| 端口 | `127.0.0.1:3100` | 保持原样 |
| systemd 服务 | `emotion-calendar.service` | `homecare-api.service` |
| Nginx 配置 | `/etc/nginx/sites-available/emotion-calendar.conf` | 现有 homecare 配置 |
| 域名 | `emotion.cinnamon.xin` | `homecare.cinnamon.xin` |
| 数据 | `/opt/emotion-calendar/data/emotion.db` | `/opt/homecare/data/eldercare.db` |

执行前先确认环境：

```bash
node -v || true
npm -v || true
nginx -v
systemctl status homecare-api --no-pager | head -5
ss -ltnp | grep -E ':(80|443|3100)\b' || true
df -h /
```

`3100` 端口必须是空的。如果被占用，换一个端口，并同步修改 `.env.production` 的 `PORT` 和 Nginx 的 `proxy_pass`。

## 3. 阿里云与通用手册的差异

| 项目 | 通用版 | 阿里云香港 |
| --- | --- | --- |
| 放行端口 | 云厂商安全组 | 阿里云控制台安全组，放行 22/80/443 |
| 端口 | 3001 | 3100 |
| 域名 | `emotion.your-domain.com` | `emotion.cinnamon.xin` |
| 同机服务 | 无 | 需与 homecare 隔离，见上表 |
| 异地备份 | COS / OSS | OSS（配置见 [OSS-SETUP.md](./OSS-SETUP.md)） |

certbot 失败时优先检查：解析是否生效、**阿里云安全组是否放行 80/443**、`curl -I http://emotion.cinnamon.xin`。

## 4. OSS 备份（历史）

配置方式见 [OSS-SETUP.md](./OSS-SETUP.md)，进度记录见 [OSS-TODO.md](./OSS-TODO.md)。以下为服务器端已执行过的操作，留档备查。

### 4.1 服务器端配置

- `/etc/emotion-backup/oss.env`（600，含 `OSS_ENDPOINT`、`OSS_BUCKET`、`OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET`、`BACKUP_ENCRYPT`）
- ossutil 安装在 `/usr/local/bin/ossutil64`
- 备份脚本：仓库内 `scripts/backup-to-oss.sh`
- cron（root，与本地备份错开）：

```
40 3 * * * /opt/emotion-calendar/scripts/backup-to-oss.sh >> /var/log/emotion-oss-backup.log 2>&1
```

- 云端路径：`oss://<bucket>/backups/emotion-<日期>-<时分>-v<schema版本>.db.gz`，永不覆盖
- 加密为可选项，默认关闭；开启时口令文件为 `/etc/emotion-backup/gpg-passphrase`（600）

### 4.2 从 OSS 恢复

```bash
source /etc/emotion-backup/oss.env
ossutil64 -e "$OSS_ENDPOINT" -i "$OSS_ACCESS_KEY_ID" -k "$OSS_ACCESS_KEY_SECRET" \
  cp -f "oss://${OSS_BUCKET}/backups/emotion-2026-11-15-0340-v1.db.gz" /tmp/restore.db.gz
gunzip -f /tmp/restore.db.gz
sqlite3 /tmp/restore.db "PRAGMA integrity_check;"   # 应输出 ok
systemctl stop emotion-calendar
cp /tmp/restore.db /opt/emotion-calendar/data/emotion.db
systemctl start emotion-calendar
```

若备份是加密版（`.db.gz.gpg`），先解密再解压：

```bash
gpg --batch --passphrase-file /etc/emotion-backup/gpg-passphrase \
  -o /tmp/restore.db.gz -d /tmp/restore.db.gz.gpg
```

### 4.3 换服务器时的注意点

- 把 RAM 策略里的 `acs:SourceIp` 改成新服务器公网 IP，否则 OSS 上传会被拒绝。
- 若改用 OSS 内网 endpoint，需要把服务器的内网 IP 也加入 `acs:SourceIp`。
- 桶名、endpoint、AK 必须属于同一账号/地域，不要沿用旧环境变量名。

## 5. 交接补充

通用交接清单见 [DEPLOY.md §15](./DEPLOY.md)。这台机器还需额外核对：

- [ ] 阿里云 RAM 子用户 `emotion-backup`、策略 `emotion-backup-oss`、Bucket `emotion-backup-3366`
- [ ] 策略中的 `acs:SourceIp` 是否为当前服务器 IP
- [ ] `/etc/emotion-backup/oss.env`、可选的 `gpg-passphrase`
- [ ] `/usr/local/bin/emotion-backup.sh` 与两条 cron（03:10 本地、03:40 OSS）
- [ ] `homecare-api.service` 保持运行，未被 emotion 的部署步骤影响

接手后验证：

```bash
systemctl is-enabled emotion-calendar
systemctl status emotion-calendar --no-pager
curl -s http://127.0.0.1:3100/api/health
curl -sI https://emotion.cinnamon.xin | head -1
crontab -l
tail -3 /var/log/emotion-backup.log /var/log/emotion-oss-backup.log
```
