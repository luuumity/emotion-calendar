# 腾讯云轻量应用服务器部署说明

先按 [DEPLOY.md](./DEPLOY.md) 完成通用部署，再对照本文处理腾讯云的差异。本文用 `<公网 IP>`、`<内网 IP>` 作占位，示例地域为广州 `ap-guangzhou`。

## 0. 与通用版的差异速览

| 项目 | 通用版 | 腾讯云轻量 |
| --- | --- | --- |
| 放行端口 | 云厂商安全组 | 轻量控制台「防火墙」 |
| 默认登录用户 | 视镜像而定 | Ubuntu 镜像默认 `ubuntu`，sudo 免密；root 默认未配公钥 |
| 域名使用 | 解析即可 | 境内服务器需 ICP 备案，备案按主体住所地而非服务器地域 |
| 异地备份 | OSS 或 COS | COS；同地域走内网，注意 CAM 的 IP 条件 |
| 应用端口 | 3001 | 示例部署用 3100，原理相同 |

## 1. 登录与 sudo

腾讯云 Ubuntu 镜像默认用 `ubuntu` 用户登录，`sudo` 免密：

```bash
ssh ubuntu@<公网 IP>
sudo -i          # 需要 root 时
```

如果想直接用 root，需要先把公钥写进 `/root/.ssh/authorized_keys`。否则保持 `ubuntu + sudo` 即可。

## 2. 防火墙

在轻量应用服务器控制台 → 实例 → **防火墙**，放行：

| 协议 | 端口 | 用途 |
| --- | --- | --- |
| TCP | 22 | SSH |
| TCP | 80 | HTTP / certbot |
| TCP | 443 | HTTPS |

应用端口（3001 或 3100）**不要**对公网放行，`.env.production` 里保持 `HOST=127.0.0.1`，只让 Nginx 反代。

本机也可以用 `ss -ltnp | grep -E ':(22|80|443|3100)\b'` 检查监听情况。

## 3. 备案与域名

- ICP 备案按**主体住所地**（个人身份证地址 / 企业注册地）归属管局，不按服务器地域。
- 未备案时，域名解析可能被暂停或被拦截，`http://域名` 打不开。
- 备案期间可用服务器 IP 先验证应用：
  1. `.env.production` 里把 `COOKIE_SECURE` 改成 `0`；
  2. 浏览器访问 `http://<公网 IP>`；
  3. 备案通过、解析恢复并签发证书后，改回 `COOKIE_SECURE=1` 并重启服务。
- 备案通过后按 [DEPLOY.md §1](./DEPLOY.md) 恢复 A 记录（建议同时解析根域名和 `emotion` 子域名），再走 §8 申请证书。
- 公安联网备案前确认公开注册与公开分享已关闭，并把 ICP 备案号写入 `.env.production` 的 `ICP_NUMBER`（见 [DEPLOY.md §5](./DEPLOY.md)）。

## 4. 内网访问 COS 的 IP 陷阱（重点）

同地域的腾讯云服务器访问 `cos.ap-guangzhou.myqcloud.com` 时，DNS 会解析到内网地址 `169.254.0.47`，请求从内网网卡发出。COS 在鉴权时看到的来源 IP 是**内网 IP**（如 `10.1.0.9`），而不是公网出口 IP。

因此 CAM 策略里的 `qcs:ip` 必须**同时包含公网 IP 和内网 IP**：

```json
"condition": {
  "ip_equal": {
    "qcs:ip": ["<公网 IP>", "<内网 IP>"]
  }
}
```

只写公网 IP 时，上传、下载、列对象都会返回 `403 AccessDenied`，而且看起来像“密钥或桶名不对”，很容易误判。

排查方法：

```bash
getent hosts cos.ap-guangzhou.myqcloud.com
# 若返回 169.254.0.47，说明走的是内网
curl -sI https://cos.ap-guangzhou.myqcloud.com
ip -4 addr show | grep 'inet '
# 确认内网 IP
```

如果希望绕过内网解析，也可以改用公网 endpoint（把来源限定为公网 IP），但同地域走内网不产生外网流量费，推荐保留内网并配好两条 IP。

## 5. 接入 COS 备份

完整步骤见 [COS-SETUP.md](./COS-SETUP.md)，要点：

- 安装 coscli 到 `/usr/local/bin/coscli`
- `coscli config add -c <文件>` 不会自动创建文件，需要**手写** `/etc/emotion-backup/cos.yaml`
- 首次运行若提示交互式初始化，加 `--init-skip`
- 写入 `/etc/emotion-backup/cos.env`（600）
- 手动跑一次 `scripts/backup-to-cos.sh`，确认云端对象存在后再配 cron（03:40，与本地 03:10 错开）

## 6. 上线验证

```bash
curl -s http://127.0.0.1:3100/api/health     # 端口按实际配置
curl -I http://<公网 IP>
```

浏览器里完成一次注册、记录、授权流程，再按 [DEPLOY.md §9](./DEPLOY.md) 的清单走完 AI 与推送验证。

## 7. 常见问题

| 现象 | 排查 |
| --- | --- |
| 公网 IP 打不开 80 | 轻量控制台防火墙是否放行 80；`ss -ltnp \| grep :80` |
| 域名打不开、IP 正常 | 域名是否已备案、解析是否被暂停；`dig +short emotion.your-domain.com` |
| COS 上传 403 `AccessDenied` | `qcs:ip` 是否同时包含公网和内网 IP；桶名是否带 APPID 后缀；动作是否缺 `cos:GetService` |
| COS 报 `InvalidAccessKeyId` | 用的是否是该子账号的 SecretId/SecretKey，是否已禁用 |
| COS 报 `NoSuchBucket` | 桶名缺 APPID 后缀，或地域不是 `ap-guangzhou` |
| coscli 提示初始化配置 | 手写 `cos.yaml` 后用 `-c` 指定；首次可加 `--init-skip` |
| 登录后刷新掉登录 | 用 IP 访问时 `COOKIE_SECURE` 必须为 `0`；证书生效后再改回 `1` |
| 证书签发失败 | 防火墙 80 是否放行；域名是否已备案并正确解析 |

## 8. 备份与迁移

- 本地备份：每天 03:10，保留 14 天，脚本见 [DEPLOY.md §11](./DEPLOY.md)。
- COS 异地备份：每天 03:40，云端永久归档，历史版本 14 天，见 [COS-SETUP.md](./COS-SETUP.md)。
- 从旧服务器迁移数据：先在旧机做一次最新备份，下载 `.db.gz`，在新机停服务后替换 `data/emotion.db`，再启动；schema 版本较低会自动迁移。
- 换机后记得把 CAM 策略里的 `qcs:ip` 改成新机的公网和内网 IP，否则 COS 全部 403。
