# 情绪日历 · Emotion Capsule

一个一起诚实记录每天心情、慢慢读懂彼此的双人情绪日历。

每天从红到绿挑一个颜色，拖进扭蛋机，变成一颗有物理碰撞的扭蛋；月视图里每个日期就是那天的颜色。两个人各自记录，只有拿到对方生成的授权凭证，才能以只读方式查看对方的颜色或理由。

## 功能

- **月视图**：日期色块、我的/对方双色对照、本月情绪曲线、同感指数与趋势。
- **日视图（扭蛋机）**：Matter.js 真实物理，拖动色块投进玻璃罩，扭蛋下落并与已有扭蛋碰撞；点击任意扭蛋可查看/编辑当天的理由。
- **隐私与授权**：默认完全隔离。生成凭证时可选择「仅颜色」或「颜色 + 理由」；对方兑换后只读访问，随时可撤销。
- **AI 分析**：单人报告手动生成，无任何报告时首份自动取「第一条记录 → 今天」的全量区间；双人报告需双方互惠 full 档授权；报告按周期落库、不回溯重算，含增量水位。
- **聊一聊**：persona agent 可以按需查询自己的记录、标签、统计和过往报告，并记住最近几轮查过什么；会话可新建、长按删除；消息里的链接可由模型自行读取。
- **长期记忆与待确认提议**：对话中 agent 只能创建待确认的提议（事实 / 标签 / 报告 / 新增某天的球），确认后才落库；提议内容可直接编辑。记忆可在「设置 → 长期记忆」增删改、置顶、控制是否对另一半可见。
- **分值微调**：选中扭蛋后可滑杆/步进微调分数，保留「已调过」标记。
- **账号体系**：用户名 + 密码，HttpOnly Cookie 会话，数据按用户隔离。
- **每日提醒**：可选的 Web Push 通知，当天没记录时在设定时间提醒；支持「添加到主屏幕」后的独立窗口与 iOS 推送。

同感指数 = `100 − 当天两人感受分数的平均差值`，用来观察两人感受的接近程度，不构成任何关系判断。

## 版本记录

应用版本与数据库 schema 版本是两套编号：`PRAGMA user_version` 和备份文件名里的 `vN` 指表结构版本，不代表应用版本。

| 应用版本 | commit | 日期 | 说明 |
|---|---|---|---|
| v1.0.0 | `764f4df`（标签 `v1.0.0`、`pre-longterm-memory-2026-11-26`） | 2026-11-26 | 长期记忆与检索改造前的线上基线；包含按选择消息分享、分享弹窗修复 |
| v1.1.1 | `f6106ef`（标签 `v1.1.1`） | 2026-11-28 | 长期记忆新增/编辑输入框改为回车换行，随内容自动增高；发送/保存仍由按钮触发 |
| v1.1.0 | `dfa3fb4`（标签 `v1.1.0`） | 2026-11-26 | facts 改为 100 条 / 8,000 字全量注入；`search_records` 支持多关键词、理由 + 标签、分值区间；记忆块增加长期概览；移除 `get_facts`（见 [TODO §2.16](./TODO.md#216-聊天长期记忆与检索2026-11-26-已实施v110)） |

回退到某个应用版本时，以本表的 commit 或对应 Git 标签为准；若该版本涉及表结构迁移，再按 [DEPLOY.md §10](./DEPLOY.md) 恢复迁移前快照。

## 技术栈

- 前端：React 18 + TypeScript + Vite + React Router + Matter.js
- 后端：Node.js + Express + better-sqlite3
- 数据：SQLite（单文件，默认在 `server/data/emotion.db`）
- 部署：单进程同时提供 API 与前端静态文件，Docker / 直接 Node 均可

## 目录

```
client/          前端（Vite）
  src/pages/     月视图 / 日视图 / AI 分析 / 聊一聊 / 设置 / 登录
  src/components/GachaMachine.tsx 扭蛋机物理画布
server/          后端（Express + SQLite）
  src/routes/    auth / records / access / facts / tags / insights / chat
  src/lib/       llm / persona / privacy / incremental / prompts
Dockerfile
docker-compose.yml
```

## 本地开发

要求 Node.js 22+。

```bash
npm install
npm --prefix server install
npm --prefix client install
npm run dev
```

- 前端：http://localhost:5173（`/api` 自动代理到 3001）
- 后端：http://localhost:3001
- 构建前端：`npm run build`
- 生产启动：`npm start`（先 build，后端会同时托管 `client/dist`）

## 生产部署

通用步骤见 [DEPLOY.md](./DEPLOY.md)（Ubuntu 22.04 + Node 22 + systemd + Nginx + HTTPS，含备份、更新、回滚与交接清单）。腾讯云轻量服务器的防火墙、备案与 COS 内网访问差异见 [DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md)。

| 文档 | 内容 |
| --- | --- |
| [DEPLOY.md](./DEPLOY.md) | 通用部署手册 |
| [DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md) | 腾讯云轻量应用服务器差异 |
| [DEPLOY-ALI.md](./DEPLOY-ALI.md) | 阿里云香港实例记录（历史归档） |
| [COS-SETUP.md](./COS-SETUP.md) | 腾讯云 COS 异地备份配置 |
| [OSS-SETUP.md](./OSS-SETUP.md) | 阿里云 OSS 备份配置（历史归档） |
| [docs/launch-compliance.md](./docs/launch-compliance.md) | 上线与商业化合规 |

服务器上只需要：**Node 22+ 或 Docker**、**已解析到服务器的域名**、**80/443 端口**。HTTPS 证书可以用 Let's Encrypt 免费签发。

### 方式一：Docker（推荐）

```bash
# 在项目根目录
docker compose up -d --build
docker compose logs -f app
```

应用只监听本机 `127.0.0.1:3001`，对外由 Nginx 反向代理，数据持久化在 `./data`。

建议前面加一层 Nginx 反向代理并启用 HTTPS：

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

然后签发证书（以 certbot 为例）：

```bash
sudo certbot --nginx -d your-domain.com
```

证书生效后，把 `docker-compose.yml` 里的 `COOKIE_SECURE` 改成 `"1"`，再执行：

```bash
docker compose up -d
```

### 方式二：直接跑 Node（无 Docker）

```bash
npm --prefix server ci --omit=dev
npm --prefix client ci
npm run build
```

用 pm2 或 systemd 守护：

```bash
PORT=3001 DB_PATH=/srv/emotion-calendar/data/emotion.db pm2 start server/src/index.js --name emotion-calendar
```

同样建议用 Nginx 反向代理 + HTTPS。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 监听地址；生产环境建议设为 `127.0.0.1` 只允许本机 Nginx 访问 |
| `PORT` | `3001` | 服务端口（当前生产实例用 `3100`，以 `.env.production` 为准） |
| `DB_PATH` | `server/data/emotion.db` | SQLite 文件路径 |
| `JWT_SECRET` | 自动生成 | 会话签名密钥；不设置则生成并保存在 data 目录 |
| `JWT_SECRET_FILE` | `server/data/jwt-secret.txt` | 自动生成密钥的保存位置 |
| `COOKIE_SECURE` | `0` | 设为 `1` 时登录 Cookie 仅通过 HTTPS 发送 |
| `DEEPSEEK_API_KEY` | 空 | 不设置时聊一聊和报告返回占位内容，不报错 |
| `DEEPSEEK_MODEL` | `deepseek-v4-flash` | 模型名；`deepseek-chat` 已于 2026-07-24 弃用 |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | 接口地址 |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | 空 | Web Push 密钥；不设置时每日提醒不可用 |
| `VAPID_SUBJECT` | `mailto:admin@emotion.cinnamon.xin` | Web Push 联系地址 |
| `ALLOW_REGISTRATION` | `1` | 设为 `0` 关闭公开注册，已有账号仍可登录 |
| `ALLOW_PUBLIC_SHARE` | `1` | 设为 `0` 关闭公开分享链接 |
| `ICP_NUMBER` | 空 | 页脚展示的 ICP 备案号；留空不显示 |

### 数据备份

所有数据都在 SQLite 文件里，直接备份 `data/` 目录即可：

```bash
docker compose exec app sh -c 'cp /app/server/data/emotion.db /app/server/data/backup-$(date +%F).db'
```

异地容灾见 [COS-SETUP.md](./COS-SETUP.md)（腾讯云）或 [OSS-SETUP.md](./OSS-SETUP.md)（阿里云，历史归档）。

## 使用流程

1. 两个人各自注册账号。
2. 想共享的一方进入「授权管理」，选择范围，生成凭证并发给对方。
3. 对方登录后在「授权管理」输入凭证兑换。
4. 双方即可在月视图切换对照，查看同感指数；日视图可切换到对方视角只读查看。
5. 任何一方都能随时撤销授权或移除查看权限。

## 安全说明

- 密码使用 bcrypt 哈希存储。
- 会话使用 HttpOnly + SameSite=Lax 的 JWT Cookie。
- 所有记录接口强制校验当前用户；查看他人数据必须存在有效授权且未被撤销。
- 未授权的数据不会出现在任何接口返回中；「仅颜色」授权下理由字段不会下发。

如需对外公开注册，建议在 Nginx 层加请求频率限制，或先关闭注册入口自行邀请使用。
