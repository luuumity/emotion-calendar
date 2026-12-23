# 部署手册 · 通用版

面向任意一台 Ubuntu 22.04 服务器的从零部署步骤。文中用 `<服务器 IP>`、`emotion.your-domain.com` 作占位，请按实际替换；示例端口为 `3001`，如被占用可改成其他端口，但要同步修改 `.env.production` 和 Nginx。

腾讯云轻量应用服务器的差异（防火墙、备案、COS 内网访问）见 [DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md)；阿里云香港实例的现场记录见 [DEPLOY-ALI.md](./DEPLOY-ALI.md)（历史归档）。

应用是**单进程 Node.js 服务**：同一个进程提供 `/api` 接口和前端静态文件，数据存在一个 SQLite 文件里。Nginx 只做反向代理和 HTTPS。

## 0. 部署前确认

执行前先确认环境：

```bash
node -v || true
npm -v || true
nginx -v || true
df -h /
ss -ltnp | grep -E ':(80|443|3001)\b' || true
```

`3001` 端口必须是空的。如果被占用，换一个端口，并同步修改第 6 步的 `PORT` 和第 8 步 Nginx 的 `proxy_pass`。

本应用会新增下面这些资源；同一台服务器上已有其他应用时，只新增这些资源，**不修改、不重启**其他应用的文件或服务：

| 项目 | 本应用使用 |
| --- | --- |
| 代码目录 | `/opt/emotion-calendar` |
| 端口 | `127.0.0.1:3001` |
| systemd 服务 | `emotion-calendar.service` |
| Nginx 配置 | `/etc/nginx/sites-available/emotion-calendar.conf` |
| 域名 | `emotion.your-domain.com` |
| 数据 | `/opt/emotion-calendar/data/emotion.db` |

## 1. 域名解析

在域名控制台添加 A 记录：`emotion.your-domain.com` → `<服务器 IP>`。验证：

```bash
dig +short emotion.your-domain.com
# 期望输出：<服务器 IP>
```

如果服务器上没装 `dig`，用 `getent hosts emotion.your-domain.com` 也可以。

国内服务器使用域名前通常需要完成 ICP 备案，未备案时域名可能无法访问；备案通过前可以先用服务器 IP 验证应用（把 `COOKIE_SECURE` 设为 `0`），详见 [DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md)。

## 2. 安装 Node.js 22

Ubuntu 22.04 自带的 Node 版本太旧，用 NodeSource 安装：

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs build-essential python3
node -v   # 期望 v22.x
npm -v
```

`build-essential` 和 `python3` 用于 `better-sqlite3` 在缺少预编译包时回退到本地编译。

如果服务器访问 npm 官方源较慢，可以只给本机设置镜像（不影响系统其他项目）：

```bash
npm config set registry https://registry.npmmirror.com
```

## 3. 拉取代码

仓库是公开的，直接 HTTPS 克隆，不需要配置部署密钥：

```bash
mkdir -p /opt
cd /opt
git clone https://github.com/luuumity/emotion-calendar.git
```

如果服务器访问 GitHub 较慢或超时，可以在本地下载 ZIP 后上传到服务器解压，目录名保持 `/opt/emotion-calendar` 即可。

> 若以后仓库改回私有，再按旧流程处理：在服务器生成 SSH key，把公钥加到仓库的 Deploy keys，然后用 `git@github.com:luuumity/emotion-calendar.git` 克隆。

## 4. 安装依赖并构建

```bash
cd /opt/emotion-calendar
npm --prefix server ci
npm --prefix client ci
npm --prefix client run build
npm --prefix server prune --omit=dev
```

构建产物在 `client/dist`，后端启动时会自动托管。

如果 `better-sqlite3` 安装时报 `NODE_MODULE_VERSION` 不匹配，说明 Node 版本变了，重新编译即可：

```bash
npm --prefix server rebuild better-sqlite3
```

## 5. 数据目录与运行配置

```bash
mkdir -p /opt/emotion-calendar/data /opt/emotion-calendar/backups
cat > /opt/emotion-calendar/.env.production <<'EOF'
NODE_ENV=production
HOST=127.0.0.1
PORT=3001
DB_PATH=/opt/emotion-calendar/data/emotion.db
JWT_SECRET_FILE=/opt/emotion-calendar/data/jwt-secret.txt
COOKIE_SECURE=1
EOF
chmod 600 /opt/emotion-calendar/.env.production
```

说明：

- `HOST=127.0.0.1`：只监听本机，外部只能通过 Nginx 访问，避免绕过 HTTPS。
- `COOKIE_SECURE=1`：登录 Cookie 只走 HTTPS。**必须等第 8 步证书生效后再打开**，否则登录会失败。用 IP 临时验证时先设为 `0`。
- `JWT_SECRET_FILE` 不存在时会自动生成，备份 `data/` 时会一起备份。

**AI 能力（可选）**：不配置时所有 AI 接口返回占位文本，界面仍可正常使用。

```bash
cat >> /opt/emotion-calendar/.env.production <<'EOF'
DEEPSEEK_API_KEY=sk-...
# 可选，默认 deepseek-v4-flash；deepseek-chat / deepseek-reasoner 已弃用
DEEPSEEK_MODEL=deepseek-v4-flash
# 可选，默认 https://api.deepseek.com
DEEPSEEK_BASE_URL=https://api.deepseek.com
EOF
systemctl restart emotion-calendar
```

说明：

- 聊天与报告恒定声明服务端工具 `deepseek_read_url`（模型可自行读取消息里的链接，不按次计费、只算 token）。
- 链接与抓取到的正文会经过模型服务商，属于既有隐私边界的一部分。

`.env.production` 和 `data/` 都已在 `.gitignore` 里，不会进仓库。

**备案与访问开关（可选）**：用于个人非经营性网站备案期间或上线后控制公开入口。

```bash
cat >> /opt/emotion-calendar/.env.production <<'EOF'
# 0 = 关闭公开注册（默认开启）；已有账号仍可登录
ALLOW_REGISTRATION=0
# 0 = 关闭公开分享链接（默认开启）
ALLOW_PUBLIC_SHARE=0
# 页脚展示的 ICP 备案号，留空不显示
ICP_NUMBER=粤ICP备XXXXXXXX号
EOF
systemctl restart emotion-calendar
```

说明：

- 关闭后 `/api/auth/register` 返回 403，登录页隐藏注册入口并提示“仅限本人使用，不面向公众开放注册和访问”。
- 关闭公开分享后，`/api/public/shares/*` 返回 404，聊天页隐藏分享入口。
- 配置通过 `GET /api/config` 下发给前端，修改后重启服务即可生效，不需要重新构建前端。

## 6. 配置 systemd

创建 `/etc/systemd/system/emotion-calendar.service`：

```ini
[Unit]
Description=Emotion Calendar
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/emotion-calendar
EnvironmentFile=/opt/emotion-calendar/.env.production
ExecStart=/usr/bin/node server/src/index.js
Restart=always
RestartSec=3
User=root
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
```

启动并检查：

```bash
systemctl daemon-reload
systemctl enable --now emotion-calendar
systemctl status emotion-calendar --no-pager
curl -s http://127.0.0.1:3001/api/health
# 期望输出：{"ok":true}
```

如果启动失败：

```bash
journalctl -u emotion-calendar -n 80 --no-pager
```

## 7. 配置 Nginx

创建 `/etc/nginx/sites-available/emotion-calendar.conf`：

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name emotion.your-domain.com;

    # gzip 默认只压 text/html，必须显式列出 JS/CSS，否则 300KB 的 JS 会原样传输
    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;
    gzip_min_length 1024;
    gzip_vary on;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
```

启用：

```bash
ln -s /etc/nginx/sites-available/emotion-calendar.conf /etc/nginx/sites-enabled/emotion-calendar.conf
nginx -t
systemctl reload nginx
```

如果服务器不是 `sites-available/sites-enabled` 结构，就把配置放到 `/etc/nginx/conf.d/emotion-calendar.conf`，再 `nginx -t && systemctl reload nginx`。

此时 `http://emotion.your-domain.com` 应该已经能打开登录页。

## 8. 申请 HTTPS 证书

```bash
apt-get install -y certbot python3-certbot-nginx   # 已安装可跳过
certbot --nginx -d emotion.your-domain.com --redirect --keep-until-expiring
```

certbot 只会改动这个域名的 server 块，不会影响同机其他站点。签发完成后，把 certbot 写入的两行监听改成 HTTP/2：

```nginx
listen [::]:443 ssl http2 ipv6only=on;
listen 443 ssl http2;
```

改完 `nginx -t && systemctl reload nginx`，用 `curl -sI --http2 https://emotion.your-domain.com | head -1` 应看到 `HTTP/2 200`。

> 备份 nginx 配置时不要放在 `sites-enabled/` 里（该目录是通配加载，`.bak` 文件会被一起读入并报 `duplicate listen`），放到 `/etc/nginx/conf-backups/` 之类的目录。

完成后确认自动续期：

```bash
systemctl status certbot.timer --no-pager
```

## 9. 上线验证

```bash
curl -s http://127.0.0.1:3001/api/health
curl -I https://emotion.your-domain.com
```

浏览器里按下面流程走一遍：

1. 注册账号 A 和账号 B（用户名只能用小写字母、数字、下划线，3–20 位）。
2. 账号 A 在「月视图」点今天，日视图里把色块推进扭蛋机，填写理由。
3. 账号 A 进入「授权管理」生成凭证，选择「颜色 + 理由」。
4. 账号 B 登录后兑换凭证，能看到 A 的月视图和扭蛋机，但**不能编辑**。
5. 账号 A 撤销凭证后，账号 B 刷新应看到无权限提示。
6. 用两个浏览器或无痕窗口同时登录两个账号，确认数据互不串。
7. AI 相关（`DEEPSEEK_API_KEY` 已配置时）：
   - 「聊一聊」发一句“请记住：我不喜欢香菜”，应出现待确认的长期记忆卡片；不点采纳时库里不应有这条 fact。
   - 编辑卡片内容后采纳，去「设置 → 长期记忆」确认是修改后的内容。
   - 发一句“把今天记成 60 分，理由是有点累”，应出现记录卡片；清空分值后采纳应禁用，填写有效值采纳后日视图当天应多一颗球。
   - 留一条未处理的提议，再发一条新消息，卡片应变为“已作废”。
   - 观察日志 `journalctl -u emotion-calendar -n 50`，确认没有 `result_too_large`、`proposal` 相关异常。

## 10. 日常更新

```bash
cd /opt/emotion-calendar
git pull --ff-only
npm --prefix server ci
npm --prefix client ci
npm --prefix client run build
npm --prefix server prune --omit=dev
systemctl restart emotion-calendar
curl -s http://127.0.0.1:3001/api/health
```

补充：

- 服务端提示词、工具 schema 都在仓库里（`server/src/lib/prompts/`、`server/src/lib/tools.js`），`git pull` 即更新，不需要单独上传。
- 依赖没变时可以跳过两个 `npm ci`，但前端改动必须重新 `npm --prefix client run build`；只改服务端则只需 `git pull && systemctl restart`。
- 重启后看一次日志，确认没有迁移失败：`journalctl -u emotion-calendar -n 30 --no-pager`。

### 数据库迁移

表结构变更不靠手工执行 SQL，服务启动时会自动检查并执行迁移（[server/src/db.js](./server/src/db.js)）：

- 版本号存在 SQLite 的 `PRAGMA user_version` 里
- `migrations` 数组按版本递增排列，启动时只执行比当前版本高的那些，整体包在一个事务里
- 已有数据的库在迁移前会自动快照到 `backups/pre-migrate-v<目标版本>-<时间>.db`（`VACUUM INTO`，不会阻塞在线读写）
- 全新库没有可丢的数据，跳过备份

加一个新字段的步骤：

1. 在 `migrations` 末尾追加 `{ version: N, up() { ... } }`，**不要修改已发布的旧迁移**
2. 用 `ALTER TABLE ... ADD COLUMN ... DEFAULT <常量>`，SQLite 会原地加列，不影响存量行
3. 部署重启后看日志里是否出现 `[db] 数据库已迁移: v1 -> v2`

注意两点：

- `CREATE TABLE IF NOT EXISTS` 对**已存在的库不起作用**，给老表加字段必须写 `ALTER TABLE`，否则老库会报 `no such column`
- 回滚方式：停服务 → 把 `data/emotion.db` 换成 `backups/pre-migrate-vN-*.db` → 启服务。版本号存在数据库文件里，会跟着一起回退

## 11. 备份与恢复

依赖：`apt-get install -y sqlite3`（gzip/tar 系统自带）。

本地备份脚本为 `/usr/local/bin/emotion-backup.sh`（仅存在于服务器，不入仓库），内容如下：

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT=/opt/emotion-calendar
DATA="$ROOT/data"
DEST="$ROOT/backups"
STAMP=$(date +%F-%H%M)
# schema 版本写进文件名，恢复前不用下载就能确认版本
SCHEMA=$(sqlite3 "$DATA/emotion.db" 'PRAGMA user_version;')
DB="emotion-$STAMP-v$SCHEMA"
mkdir -p "$DEST"

# 在线备份，不锁库，WAL 里的内容也会包含进来
sqlite3 "$DATA/emotion.db" ".backup '$DEST/$DB.db'"
gzip -f "$DEST/$DB.db"

# 配置与会话密钥一起打包，恢复时不用重新发证书或强制所有人重新登录
tar -czf "$DEST/config-$STAMP.tar.gz" -C "$ROOT" .env.production data/jwt-secret.txt
chmod 600 "$DEST/$DB.db.gz" "$DEST/config-$STAMP.tar.gz"

find "$DEST" -name "emotion-*.db.gz" -mtime +14 -delete
find "$DEST" -name "config-*.tar.gz" -mtime +14 -delete

echo "$(date "+%F %T") backup done: $DB.db.gz"
```

root 的 crontab（每天 03:10）：

```
10 3 * * * /usr/local/bin/emotion-backup.sh >> /var/log/emotion-backup.log 2>&1
```

从本地备份恢复（`v1` 是 schema 版本，数字随表结构升级而变化）：

```bash
cd /opt/emotion-calendar/backups
gunzip -k emotion-2026-11-15-0340-v1.db.gz   # -k 保留原压缩包
systemctl stop emotion-calendar
cp emotion-2026-11-15-0340-v1.db /opt/emotion-calendar/data/emotion.db
# 可选：同时恢复配置与会话密钥（避免所有人重新登录）
tar -xzf config-2026-11-15-0340.tar.gz -C /opt/emotion-calendar
systemctl start emotion-calendar
```

> 备份的版本号低于当前代码时不用手工处理：启动时迁移会自动把数据升级到最新版本。

以上是**服务器本地备份**（保留 14 天）。异地容灾可以把备份每日上传到对象存储，云端永久归档、可选 GPG 加密：

- 腾讯云 COS：脚本 `scripts/backup-to-cos.sh`，配置见 [COS-SETUP.md](./COS-SETUP.md)
- 阿里云 OSS：脚本 `scripts/backup-to-oss.sh`，配置见 [OSS-SETUP.md](./OSS-SETUP.md)（历史归档）

异地备份的每日 cron 与本地备份错开（以 COS 为例，root）：

```
40 3 * * * /opt/emotion-calendar/scripts/backup-to-cos.sh >> /var/log/emotion-cos-backup.log 2>&1
```

云端恢复步骤见对应配置手册。

## 12. 每日提醒（Web Push）

服务器每分钟检查一次：到了用户设定的时间，如果当天还没有记录，就给该用户的所有已订阅设备发一条通知。

所需环境变量（已写入 `.env.production`，权限 600）：

```bash
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:admin@your-domain.com
```

缺失时服务照常启动，只是 `/api/push/*` 返回 503、调度器不启用。重新生成一对密钥：

```bash
node -e "const c=require('crypto');const e=c.createECDH('prime256v1');e.generateKeys();console.log('VAPID_PUBLIC_KEY='+e.getPublicKey().toString('base64url'));console.log('VAPID_PRIVATE_KEY='+e.getPrivateKey().toString('base64url'))" >> .env.production
```

更换密钥后，所有旧订阅都会失效（需用户重新开启），所以除非泄露不要随意更换。

手工验证送达（登录后拿到 Cookie 再调用）：

```bash
curl -s -b cookie.txt -X POST http://127.0.0.1:3001/api/push/test
```

端点与行为：

| 接口 | 说明 |
|------|------|
| `GET /api/push/key` | 下发 VAPID 公钥，前端订阅时用 |
| `GET /api/push/status` | 当前开关、时间、时区、本账号订阅数 |
| `POST /api/push/subscribe` | 保存设备订阅（按 endpoint 去重），顺带记录时区 |
| `POST /api/push/unsubscribe` | 删除指定设备的订阅 |
| `POST /api/push/settings` | 开关与提醒时间（`HH:mm` 校验） |
| `POST /api/push/test` | 立即给该账号所有设备发一条测试通知 |

排错要点：

- **iOS 必须从主屏幕图标打开**才有推送能力，Safari 标签页里订阅会失败
- 时区取浏览器上报的 IANA 名称（如 `Asia/Shanghai`），"今天"按该时区判断
- 推送返回 404/410 表示凭证已被系统撤销，服务端会自动删除该订阅；用户下次打开 App 会静默重新订阅
- 同一天只提醒一次（`users.last_reminded_on` 去重），改时间不会重发
- 国内 Android 无 GMS，Web Push 基本不可用，页面会提示不支持

## 13. 常见问题

| 现象 | 排查 |
| --- | --- |
| 访问域名返回 502 | `systemctl status emotion-calendar`、`journalctl -u emotion-calendar -n 80`、`ss -ltnp \| grep 3001`，确认端口和 `proxy_pass` 一致 |
| 登录成功但刷新又变成未登录 | `COOKIE_SECURE=1` 但当前是 HTTP；等证书生效，或临时改成 `0` 验证 |
| `better-sqlite3` 报 `NODE_MODULE_VERSION` | 当前 Node 版本和安装依赖时不一致，执行 `npm --prefix server rebuild better-sqlite3` |
| certbot 失败 | 检查解析是否生效、云厂商安全组/防火墙是否放行 80/443；`curl -I http://emotion.your-domain.com` |
| 端口被占用 | `ss -ltnp \| grep 3001`，改 `.env.production` 的 `PORT` 和 Nginx `proxy_pass` 后重启 |
| 想看接口日志 | `journalctl -u emotion-calendar -f` |
| 数据库锁住 | 确认只有一个服务实例在跑：`ps aux \| grep 'server/src/index.js'` |

## 14. 回滚

```bash
cd /opt/emotion-calendar
git log --oneline -5
git checkout <上一个提交的哈希>
npm --prefix server ci && npm --prefix client ci && npm --prefix client run build && npm --prefix server prune --omit=dev
systemctl restart emotion-calendar
```

数据库迁移在服务启动时自动执行，回滚代码不会回退已迁移的库。如果新版本做过结构迁移、旧代码不兼容新结构，按 §10 用迁移前快照恢复数据库：

```bash
systemctl stop emotion-calendar
cp backups/pre-migrate-vN-<时间>.db data/emotion.db
systemctl start emotion-calendar
```

## 15. 交接清单

仓库是公开的，**任何密钥、口令、`.env` 内容都不要写进仓库**。交接时按下表逐项移交，只核对名称和位置。

### 账号与权限

- [ ] GitHub 仓库 `luuumity/emotion-calendar` 的读写权限（当前是公开仓库，克隆走 HTTPS 即可）
- [ ] 服务器的 SSH 登录方式，或替代的管理通道
- [ ] 域名 `emotion.your-domain.com` 的注册商 / DNS 控制台
- [ ] 证书续期：`certbot.timer` 所在机器与证书路径
- [ ] DeepSeek 开放平台账号与 API Key（模型调用）
- [ ] 对象存储（腾讯云 COS 或阿里云 OSS）的子账号、Bucket 与 IP 白名单策略

### 服务器上的文件

- [ ] `/opt/emotion-calendar/.env.production`（`PORT`、`HOST`、`COOKIE_SECURE`、`DEEPSEEK_*`、`VAPID_*`；权限 600）
- [ ] `/opt/emotion-calendar/data/jwt-secret.txt`（丢失只会导致所有人重新登录）
- [ ] `/etc/systemd/system/emotion-calendar.service`
- [ ] `/etc/nginx/sites-available/emotion-calendar.conf` 及其 `sites-enabled` 软链
- [ ] `/usr/local/bin/emotion-backup.sh`（全文见 §11）
- [ ] `/etc/emotion-backup/cos.yaml`、`cos.env`（或 OSS 的 `oss.env`）；如启用加密还有 `gpg-passphrase`
- [ ] root crontab 的备份任务（`crontab -l`，时间见 §11）

### 数据

- [ ] `/opt/emotion-calendar/data/emotion.db`（含 `-wal`、`-shm`）
- [ ] `/opt/emotion-calendar/backups/` 中最近的本地备份
- [ ] 对象存储 `backups/` 前缀下最近的异地备份

### 接手后验证

```bash
systemctl is-enabled emotion-calendar
systemctl status emotion-calendar --no-pager
curl -s http://127.0.0.1:3001/api/health
curl -sI https://emotion.your-domain.com | head -1
crontab -l
tail -3 /var/log/emotion-backup.log /var/log/emotion-cos-backup.log
```

浏览器里再走一遍：登录 → 月视图有数据 → 聊一聊发送“请记住：我不喜欢香菜”能出现待确认卡片 → 设置 → 长期记忆可打开。

人员变更时建议轮换 `DEEPSEEK_API_KEY`、对象存储 AccessKey、服务器 SSH key；更换 VAPID 密钥会让所有推送订阅失效，非泄露不要换。
