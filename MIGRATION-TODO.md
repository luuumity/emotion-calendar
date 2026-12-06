# 迁移与上线收尾清单（临时）

> **临时文档**：用于腾讯云迁移与上线收尾，完成后删除，或把仍有价值的内容并入 [DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md) / [DEPLOY-ALI.md](./DEPLOY-ALI.md)。

当前状态：腾讯云环境已就绪（应用、数据副本、systemd、Nginx、本地备份、COS 备份均跑通）；香港服务器仍在对外服务；`emotion.cinnamon.xin` 尚未备案，腾讯侧暂用 IP 访问。

---

## 1. 备案（可立即开始）

- [ ] 确认域名 `cinnamon.xin` 已完成实名认证，持有者与备案主体一致
- [ ] 确认 `.xin` 后缀能在腾讯云备案系统通过校验
- [ ] 腾讯云账号完成实名认证
- [ ] 轻量实例状态正常，剩余时长满足备案要求（通常至少 3 个月，以备案页提示为准），生成**备案授权码**
- [ ] 准备主体证件（身份证 / 营业执照）、负责人信息、手机号、邮箱、应急联系方式
- [ ] 按管局要求完成人脸 / 视频核验
- [ ] 网站名称、服务内容按**个人非经营性**填写，描述用“个人情绪记录工具”一类，避免“AI 生成内容平台”等可能触发前置审批的表述
- [ ] 提交备案，等待管局审核

注意事项：

- 备案按**主体住所地**归属管局，不按服务器地域。
- 备案期间域名保持不对外提供访问，继续用 IP 测试；**不要退实例或换服务器**。
- ICP 通过后按要求办理**公安联网备案**，并在页面底部展示备案号。

完成标志：收到 ICP 备案号，域名可以恢复解析。

---

## 2. 备案通过后：域名与 HTTPS

- [ ] DNS 添加 A 记录：`emotion.cinnamon.xin` → `<腾讯公网 IP>`
- [ ] 验证解析：`dig +short emotion.cinnamon.xin`
- [ ] 申请证书：`certbot --nginx -d emotion.cinnamon.xin --redirect --keep-until-expiring`
- [ ] 把 certbot 写入的监听改为 HTTP/2，`nginx -t && systemctl reload nginx`
- [ ] 验证：`curl -sI --http2 https://emotion.cinnamon.xin | head -1` 应为 `HTTP/2 200`
- [ ] `.env.production` 改 `COOKIE_SECURE=1`，`systemctl restart emotion-calendar`
- [ ] 浏览器验证 HTTPS 下登录、刷新后会话保持
- [ ] 确认 `certbot.timer` 正常：`systemctl status certbot.timer --no-pager`

注意：

- 从 IP 换成域名后，旧 Cookie 失效，需要重新登录。
- Web Push 订阅绑定 origin，换域名后旧订阅作废，需要用户重新开启一次；VAPID 密钥不用更换。

---

## 3. 回归测试

### 3.1 现在就能测（IP 访问，`COOKIE_SECURE=0`）

- [ ] 注册、登录、退出；两个账号数据互不串
- [ ] 月视图：日期色块、我的/对方对照、情绪曲线、同感指数
- [ ] 日视图：扭蛋机拖拽、物理碰撞、点击扭蛋查看/编辑理由、分值微调
- [ ] 授权：生成「仅颜色」和「颜色 + 理由」凭证，对方兑换后只读，撤销后立即失效
- [ ] 聊一聊：发送消息、链接读取、待确认提议（事实 / 标签 / 报告 / 新增某天的球）、编辑后采纳、作废
- [ ] 设置 → 长期记忆：增删改、置顶、对另一半可见开关
- [ ] AI 报告：单人报告、双人报告、增量水位
- [ ] 标签、设置、每日提醒开关（先看界面，不测真实推送）
- [ ] 手动跑一次本地备份脚本，检查 `backups/` 产物
- [ ] 手动跑一次 COS 备份脚本，检查云端对象
- [ ] 用手机浏览器检查布局与操作

### 3.2 域名证书生效后再测

- [ ] HTTPS 下登录、Cookie `Secure` 生效
- [ ] PWA「添加到主屏幕」、独立窗口启动
- [ ] Web Push：订阅、测试通知、按设定时间提醒（iOS 必须从主屏幕打开）
- [ ] 证书自动续期

### 3.3 测试数据注意

- 腾讯库现在写入的是**测试数据**，切换时如果直接用香港最终快照覆盖，这些数据会丢失；需要保留就提前导出。
- 如果希望腾讯成为唯一环境，也可以先停香港写入，再在腾讯上做正式回归。

---

## 4. 切换：香港 → 腾讯

- [ ] 选择低峰时段，提前通知使用者
- [ ] 香港停写：`systemctl stop emotion-calendar`，并停掉两条备份 cron
- [ ] 香港做最后一次备份，把 `.db.gz` 和 `.env.production`、`data/jwt-secret.txt` 下载到本地/腾讯
- [ ] 腾讯停服务，替换 `data/emotion.db`（含最终快照），启动
- [ ] 腾讯本机验证：`curl -s http://127.0.0.1:3100/api/health`
- [ ] DNS A 记录切到腾讯公网 IP
- [ ] 域名验证：`curl -I https://emotion.cinnamon.xin`、登录、记录、授权、聊一聊
- [ ] 确认腾讯的本地备份 cron（03:10）与 COS 备份 cron（03:40）已启用
- [ ] 香港服务保持停止但**不要立即释放**，留作回滚窗口

回滚方式：DNS 切回香港 → 启动香港服务。注意腾讯切换后新写入的数据会丢失，回滚前先导出。

---

## 5. 切换后收尾

- [ ] 观察 `journalctl -u emotion-calendar -f`，确认无迁移或接口异常
- [ ] 次日确认本地备份与 COS 备份都有新对象
- [ ] 确认 `certbot.timer` 自动续期正常
- [ ] 按需轮换密钥：`DEEPSEEK_API_KEY`、COS SecretId/SecretKey、SSH key
- [ ] 办理公安联网备案，页面底部展示 ICP 备案号
- [ ] 香港服务器保留一段时间后按需释放；释放前确认云端备份可恢复
- [ ] 删除本临时文档，把长期有效的结论并入 [DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md) / [DEPLOY-ALI.md](./DEPLOY-ALI.md)

---

## 6. 相关文档

- 通用部署：[DEPLOY.md](./DEPLOY.md)
- 腾讯云差异：[DEPLOY-TENCENT.md](./DEPLOY-TENCENT.md)
- 阿里云现场记录：[DEPLOY-ALI.md](./DEPLOY-ALI.md)
- COS 备份配置：[COS-SETUP.md](./COS-SETUP.md)
- 上线与合规：[docs/launch-compliance.md](./docs/launch-compliance.md)
