# COS 备份配置手册 · emotion-calendar

> **整体策略**：每个项目一个 Bucket，一个 Bucket 一个 CAM 子账号 + 独立密钥（最小权限 + 服务器 IP 白名单）。本文档是 **emotion 项目**在腾讯云的实例。以后新增项目时复制同样的流程，**不要与 emotion 共用 Bucket 或密钥**。

面向腾讯云账号持有人，在控制台完成 COS 开通、Bucket 创建、权限与告警配置；配好后由部署方在服务器上接入上传与恢复演练。

服务器：`<公网 IP>`（腾讯云，示例地域广州），内网 IP `<内网 IP>`
Bucket 地域：**广州 `ap-guangzhou`**
用途：存放 `emotion-calendar` 的每日备份（默认不加密，可选 GPG 加密）

---

## 0. 结论速览

- COS 按量计费，没有月租；正常用量（一年 <1GB、每天一两次请求）费用极低。
- 需要你做的三件事：建 Bucket → 建 CAM 子账号 + 自定义策略 → 配余额/预算/监控告警。
- **最容易踩的坑**：同地域访问 COS 会走内网，`qcs:ip` 必须同时写公网和内网 IP，否则全部 403。
- 全程控制台操作，不需要命令行。

---

## 1. 开通前确认

1. 账号已完成**实名认证**。
2. 确认已开通**对象存储 COS**（控制台搜索「对象存储」可直接进入 Bucket 列表即已开通；未开通时按提示开通，开通本身免费）。
3. 新用户可能有短期免费额度，具体额度与有效期以控制台价格页为准，不要为了试用把 Bucket 建到不需要的地域。

---

## 2. 计费方式

| 计费项 | 规则 | 我们的情况 |
| --- | --- | --- |
| 存储容量 | 标准存储按 GB/月计费，单价约 ¥0.1/GB/月量级 | 一年 <1GB，费用很低 |
| 请求 | 按请求次数计费 | 每天一两次上传，可忽略 |
| 外网流出 | 按流量计费 | 仅恢复时下载 |
| 内网流量 | 同地域内网访问免费 | 日常上传走内网，0 元 |
| 版本控制 | 历史版本占用存储 | 生命周期 14 天清理，占用很小 |

要点：

- 按量付费没有“花到 X 元自动停”的硬上限，预算和告警只是提醒。
- 欠费后 COS 会停止服务，数据保留一段时间（以控制台欠费说明为准），及时补款即可恢复。

---

## 3. 创建存储桶

路径：COS 控制台 → 存储桶列表 → **创建存储桶**

| 参数 | 选择 |
| --- | --- |
| 地域 | **广州（ap-guangzhou）** |
| 名称 | `emotion-backup-<APPID>`，创建后完整桶名会自动带 APPID 后缀，例如 `emotion-backup-1300958008` |
| 访问权限 | **私有读写** |
| 版本控制 | **开启**（防误删，配合生命周期清理历史版本） |
| 服务端加密 | 可选，保持默认即可 |
| 日志管理 / 静态网站 | 不开启 |

创建后记录：

- **完整桶名**（含 `-<APPID>` 后缀，代码和命令里必须用完整名）
- **APPID**（桶名后缀那串数字）
- **地域**：`ap-guangzhou`

---

## 4. 创建 CAM 子账号（最小权限）

**不要使用主账号密钥。** 主账号密钥拥有全部权限，一旦泄露风险很大。

### 4.1 创建用户

1. 进入 **访问管理 CAM** 控制台 → 用户 → 用户列表 → 新建用户。
2. 选择「自定义创建」。
3. 访问方式：**只勾选「编程访问」**（生成 SecretId / SecretKey），不勾选控制台登录。
4. 创建后立即保存 **SecretId** 和 **SecretKey**（SecretKey 只显示一次）。

### 4.2 创建自定义策略

CAM 控制台 → 策略 → 新建自定义策略 → 按策略语法创建，粘贴下面 JSON，把 `<APPID>`、`<公网 IP>`、`<内网 IP>` 换成实际值：

```json
{
  "version": "2.0",
  "statement": [
    {
      "effect": "allow",
      "action": ["cos:GetService"],
      "resource": ["*"],
      "condition": {
        "ip_equal": {
          "qcs:ip": ["<公网 IP>", "<内网 IP>"]
        }
      }
    },
    {
      "effect": "allow",
      "action": [
        "cos:GetBucket",
        "cos:HeadBucket",
        "cos:GetObject",
        "cos:HeadObject",
        "cos:OptionsObject",
        "cos:GetBucketObjectVersions",
        "cos:PutObject"
      ],
      "resource": [
        "qcs::cos:ap-guangzhou:uid/<APPID>:emotion-backup-<APPID>/",
        "qcs::cos:ap-guangzhou:uid/<APPID>:emotion-backup-<APPID>/*"
      ],
      "condition": {
        "ip_equal": {
          "qcs:ip": ["<公网 IP>", "<内网 IP>"]
        }
      }
    }
  ]
}
```

策略名称：`emotion-backup-cos`。

说明：

- `cos:GetService` 是**账号级**操作（列出全部存储桶），无法绑定到具体桶，必须单独一条语句、`resource` 写 `*`。少了它，很多客户端启动时第一步列桶就会 403。
- 第二条只允许这**一个 Bucket** 的读、写、列，**不含删除**——密钥泄露也无法删除备份，删除只能由你在控制台操作。
- 桶名必须带 APPID 后缀；`qcs::cos:<地域>:uid/<APPID>:<完整桶名>` 是 COS 的资源写法。
- `qcs:ip` **必须同时包含公网 IP 和内网 IP**：同地域访问 COS 域名会解析到内网地址，COS 判定到的来源是内网 IP。只写公网会 403。
- 若只想做纯只读，去掉 `cos:PutObject`，其余保留。

### 4.3 授权

CAM → 用户 → 选择 `emotion-backup` → 关联策略 → 勾选 `emotion-backup-cos`。

### 4.4 验证策略是否生效

在服务器上用该密钥执行一次列桶，能返回桶列表就说明 `cos:GetService` 与 IP 条件都命中：

```bash
coscli -c /etc/emotion-backup/cos.yaml ls
```

---

## 5. 生命周期规则（云端永久归档）

路径：COS 控制台 → 存储桶 → 基础配置 → 生命周期 → 添加规则

| 配置 | 值 |
| --- | --- |
| 规则名称 | `backup-retention` |
| 前缀 | `backups/` |
| 当前版本 | **不配置转换/过期规则**：永久保留在标准存储 |
| 历史版本 | 14 天后删除 |
| 碎片 | 14 天后删除 |

服务器本地保留 14 天，云端永久归档，互为补充。若以后想控制云端只留最近 30 天，再给当前版本加一条“30 天后删除”的规则即可。

---

## 6. 余额与告警

| 层级 | 在哪里配 | 管什么 |
| --- | --- | --- |
| 余额预警 | 费用中心 → 账户 → 余额预警 | 账号余额低于阈值时提醒 |
| 月度预算 | 费用中心 → 预算管理 | 当月消费达到 50%/80%/100% 时提醒 |
| 云监控告警 | 云监控 → 告警管理 → 告警策略 | COS 请求数、流量、存储量异常突增 |

建议：

- 余额保持在几十元即可用很久；不要因为告警就盲目自动充值。
- 云监控选 COS 产品、指定这个 Bucket，请求数明显高于日常（例如每小时 > 1000 次）就告警，这是密钥泄露或被刷的早期信号。
- 告警只是提醒，不会自动停服。

---

## 7. 安全加固

- 腾讯云主账号开启 **MFA**。
- 子账号密钥每 90 天轮换一次：新建密钥 → 更新服务器 `cos.yaml` / `cos.env` → 删除旧密钥。
- 不要把 SecretId / SecretKey 写进代码仓库、聊天群或截图；只通过第 8 节的方式交接。
- 子账号只授予本文档的策略，不关联其他预设策略。

---

## 8. 交接给部署方的信息

配好第 3、4 节后，把下面几项发给部署方：

| 项目 | 示例 |
| --- | --- |
| 完整桶名 | `emotion-backup-1300958008` |
| APPID | `1300958008` |
| 地域 / Region | `ap-guangzhou` |
| SecretId | 以 `AKID` 开头 |
| SecretKey | 创建用户时保存的那串 |
| 公网 IP / 内网 IP | 用于填写 `qcs:ip`，缺一不可 |

安全提示：这个密钥只能读、写、列这一个 Bucket（**不能删除**），并且只能从这两台 IP 使用，风险可控。交接后如不放心，可以随时禁用或删除密钥再生成新的。

---

## 9. 服务器端接入

以下由部署方在服务器上完成。配置目录统一为 `/etc/emotion-backup`，权限 600。

### 9.1 安装 coscli

```bash
wget -O /usr/local/bin/coscli \
  https://github.com/tencentyun/coscli/releases/download/v1.0.9/coscli-linux-amd64
chmod +x /usr/local/bin/coscli
coscli --version
```

版本号可按 [coscli releases](https://github.com/tencentyun/coscli/releases) 的最新稳定版调整。

### 9.2 手写 cos.yaml

`coscli config add -c <不存在的文件>` 会失败，配置文件必须**手工创建**：

```bash
mkdir -p /etc/emotion-backup
cat > /etc/emotion-backup/cos.yaml <<'EOF'
cos:
  base:
    secretid: <SecretId>
    secretkey: <SecretKey>
    sessiontoken: ""
  buckets:
    - name: emotion-backup-<APPID>
      alias: emotion-backup
      region: ap-guangzhou
EOF
chmod 600 /etc/emotion-backup/cos.yaml
```

> coscli 首次运行如果提示交互式初始化配置，加 `--init-skip` 跳过即可（用 `-c` 指定了配置文件时通常不会提示）。

### 9.3 写入 cos.env

```bash
cat > /etc/emotion-backup/cos.env <<'EOF'
COS_SECRET_ID=<SecretId>
COS_SECRET_KEY=<SecretKey>
COS_BUCKET=emotion-backup-<APPID>
COS_REGION=ap-guangzhou
BACKUP_ENCRYPT=0
EOF
chmod 600 /etc/emotion-backup/cos.env
```

仓库里有模板 [scripts/cos.env.example](./scripts/cos.env.example)。密钥只存服务器，绝不入库。

> 备份加密是**可选项，默认关闭**（`BACKUP_ENCRYPT=0`）。开启时脚本会用 GPG AES256 加密，需要 `/etc/emotion-backup/gpg-passphrase`（600），并建议在服务器之外离线保存口令；口令丢失则加密备份无法恢复。

### 9.4 首次备份

```bash
/opt/emotion-calendar/scripts/backup-to-cos.sh
# 期望输出：UPLOADED: backups/emotion-<日期>-<时分>-v<schema>.db.gz (...)
```

脚本会先做 sqlite3 在线备份，再 gzip，最后上传到 `cos://<桶名>/backups/`，文件名带时间戳，永不覆盖。

校验云端对象：

```bash
coscli -c /etc/emotion-backup/cos.yaml ls cos://emotion-backup-<APPID>/backups/
```

### 9.5 每日 cron

root 的 crontab（与本地 03:10 备份错开）：

```
40 3 * * * /opt/emotion-calendar/scripts/backup-to-cos.sh >> /var/log/emotion-cos-backup.log 2>&1
```

---

## 10. 从 COS 恢复

文件名格式：`emotion-<日期>-<时分>-v<schema版本>.db.gz`。

```bash
coscli -c /etc/emotion-backup/cos.yaml \
  cp cos://emotion-backup-<APPID>/backups/emotion-2026-12-07-0340-v14.db.gz /tmp/restore.db.gz
gunzip -f /tmp/restore.db.gz
sqlite3 /tmp/restore.db "PRAGMA integrity_check;"   # 应输出 ok

systemctl stop emotion-calendar
cp /tmp/restore.db /opt/emotion-calendar/data/emotion.db
systemctl start emotion-calendar
```

> 若备份是加密版（`.db.gz.gpg`），先解密再解压：
> `gpg --batch --passphrase-file /etc/emotion-backup/gpg-passphrase -o /tmp/restore.db.gz -d /tmp/restore.db.gz.gpg`
>
> 备份的 schema 版本低于当前代码时不用手工处理，启动时迁移会自动升级。

---

## 11. 配好后的自检清单

- [ ] Bucket 在广州、私有读写、版本控制已开
- [ ] CAM 子账号只有 `emotion-backup-cos` 策略，SecretId / SecretKey 已保存
- [ ] 策略里的桶名带 APPID 后缀，`qcs:ip` 同时包含公网和内网 IP
- [ ] 生命周期规则已生效（当前版本永久、历史版本 14 天删、碎片 14 天删）
- [ ] 余额预警、月度预算、云监控告警都已配置
- [ ] 主账号已开启 MFA
- [ ] 服务器上 `cos.yaml`、`cos.env` 权限为 600
- [ ] 首次备份成功，云端能列出对象
- [ ] 做过一次真实恢复演练（下载 → `integrity_check=ok`）

---

## 12. 常见问题

| 现象 | 原因 / 处理 |
| --- | --- |
| `403 AccessDenied` | `qcs:ip` 没同时包含公网和内网 IP；桶名缺 APPID 后缀；缺少 `cos:GetService` 或 `cos:PutObject` |
| 列桶 403、上传也可能 403 | 同地域解析到 `169.254.0.47`，请求来源是内网 IP，策略里补上内网 IP |
| `InvalidAccessKeyId` | SecretId 填错或密钥已禁用，重新生成 |
| `NoSuchBucket` | 地域或桶名不对；确认桶名含 APPID 后缀 |
| `coscli config add` 报错 | 目标文件不存在，先手写 `cos.yaml` |
| coscli 卡在交互式初始化 | 命令加 `--init-skip`，或用 `-c` 指定已有配置 |
| 上传走公网、费用变高 | 检查 `getent hosts cos.ap-guangzhou.myqcloud.com` 是否解析到内网 |
| 历史版本没被清理 | 版本控制未开启，或生命周期规则前缀不是 `backups/` |
| 欠费停服 | 及时补款恢复；长期欠费可能清理数据 |

---

## 13. 预期费用

| 场景 | 费用 |
| --- | --- |
| 正常使用（<1GB，每天一次上传） | 每月几分钱到一两元，以内网流量为主 |
| 一年数据涨到 3GB | 存储费用仍在几元/年量级 |
| 恢复时下载 | 按外网流出流量计费，单次几 MB，可忽略 |
| 假设密钥泄露被恶意写入 | 由 IP 白名单、无删除权限和监控告警共同限制 |
