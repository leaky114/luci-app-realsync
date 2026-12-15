# Realsync for OpenWrt 24.10

一个面向 **OpenWrt 24.10 / iStoreOS 24.10** 重新实现的多任务 rsync 数据同步应用。保留了原
`Luci-app-Realsync` 的多任务、实时监听、日志和状态查看能力，并使用 24.10 的现代 LuCI
（JavaScript + ucode/rpcd）重写，新增完整的**定时同步**支持。

> 软件名称、LuCI 菜单、安装包和 GitHub 仓库统一为 **`luci-app-realsync` / Realsync**。

## 项目地址

- GitHub：<https://github.com/leaky114/luci-app-realsync>
- Release 下载：<https://github.com/leaky114/luci-app-realsync/releases>

## 快速下载安装

```sh
wget -O /tmp/luci-app-realsync_1.0.10-1_all.ipk \
  https://github.com/leaky114/luci-app-realsync/releases/download/v1.0.10/luci-app-realsync_1.0.10-1_all.ipk
opkg update
opkg install /tmp/luci-app-realsync_1.0.10-1_all.ipk
```

## 功能

- 多任务管理：每个任务独立配置源目录、目标目录、启用状态、镜像删除和排除规则。
- 任务配置采用表格列表，每行一个任务；常用字段直接编辑，高级选项点击“编辑”打开完整设置。
- 源目录、目标目录输入框为 280px；如果目标文件已存在为 120px；任务名称、同步计划、文件对比方法为 100px；输入框横向间距 30px。
- 设置页和状态页显示当前 Realsync 版本。
- 可选择目标文件已存在时的处理方式：**覆盖 / 更新**（默认）或 **跳过已存在文件**；两种模式都会复制新文件。
- 可选择文件对比方法：**大小**、**大小+时间**（默认，等同 rsync 快速检查）。仅对同名文件进行比较。
- 定时同步：
  - 固定间隔（分钟）
  - 每天指定时间（24 小时制 HH:MM）
  - 每周指定星期与时间
- 实时同步：基于 `inotifywait`，支持防抖秒数。
- 仅手动模式：只在点击“立即同步”或发送信号时执行。
- 每个任务由 procd 独立托管，单个任务失败不会影响其他任务。
- 服务启动时可选择立即执行一次完整同步。
- 状态页显示服务状态、任务状态、上次结果、上次同步时间、下次同步时间。
- 日志页支持刷新、清空、自动刷新（5 秒）。
- 每次同步会逐个文件记录变更情况：`复制文件`、`删除文件`、`创建链接`、`更新文件属性`；
  目录变更在 `debug` 级别记录。
- “立即同步”通过 SIGUSR1 + 触发文件双重机制，通常在 1 秒内响应。
- ACL 权限控制：读取状态/日志与执行操作分别授权。
- 中文翻译（zh-cn）随主包安装，不依赖 `luci-compat` 或旧版 Lua CBI。

## 与旧版的区别

| 项目 | 旧版 | 本版 |
| --- | --- | --- |
| LuCI 前端 | Lua CBI + LuCI 模板 | LuCI JavaScript 视图（24.10 原生） |
| 后端 API | Lua controller | rpcd ucode 插件 `luci.realsync` |
| 调度 | 仅实时监听 | 间隔 / 每天 / 每周 / 实时 / 手动 |
| 调度器 | 每个任务一个 inotify 循环 | procd + 每任务独立 worker |
| 状态 | `ps` 粗粒度判断 | 状态文件 + PID 校验 + API |
| 日志 | 简单写文件 | 逐文件复制/删除记录、级别、轮转、清空 API |
| 安装 | 手工复制脚本 | 标准 `.ipk` 包 |
| 依赖 | `luci-compat` 旧运行时 | 24.10 自带 `rpcd-mod-ucode` |

## 目录结构

```text
.
├── Makefile                       # OpenWrt SDK 包定义
├── LICENSE
├── README.md
├── conffiles
├── postinst
├── prerm
├── .gitignore
├── po/zh_Hans/realsync.po         # 中文翻译源文件
├── scripts/
│   ├── build_ipk.py               # 无 SDK 直接构建 .ipk
│   └── build_lmo.py               # .po -> .lmo 编译工具
└── root/
    ├── etc/config/realsync
    ├── etc/init.d/realsync
    ├── etc/uci-defaults/95-luci-app-realsync
    ├── usr/sbin/realsync-worker
    ├── usr/share/luci/menu.d/luci-app-realsync.json
    ├── usr/share/rpcd/acl.d/luci-app-realsync.json
    ├── usr/share/rpcd/ucode/realsync.uc
    ├── usr/lib/lua/luci/i18n/realsync.zh-cn.lmo
    └── www/luci-static/resources/view/realsync/
        ├── config.js
        └── status.js
```

构建产物位于本地 `dist/`，不提交到 Git 仓库；发布时作为 GitHub Release 附件上传。

## 构建

### 方式一：直接构建 `.ipk`（无需 OpenWrt SDK）

需要 Python 3：

```bash
git clone https://github.com/leaky114/luci-app-realsync.git
cd luci-app-realsync
python3 scripts/build_ipk.py
```

构建脚本会自动把 `po/zh_Hans/realsync.po` 编译成 `realsync.zh-cn.lmo` 后再打包，不需要
OpenWrt SDK 的 `po2lmo` 工具。

输出：

```text
dist/luci-app-realsync_1.0.10-1_all.ipk
dist/luci-app-realsync_1.0.10-1_all.ipk.sha256
```

### 方式二：使用 OpenWrt SDK

把仓库目录复制到 SDK 的 `package/` 下（目录名建议为 `luci-app-realsync`），然后：

```bash
make menuconfig
# LuCI -> Applications -> luci-app-realsync
make package/luci-app-realsync/compile V=s
```

生成的包位于 `bin/packages/<arch>/base/` 或对应 feed 目录。

## 安装

从本地构建产物安装：

```sh
scp dist/luci-app-realsync_1.0.10-1_all.ipk root@192.168.1.8:/tmp/
ssh root@192.168.1.8
opkg update
opkg install /tmp/luci-app-realsync_1.0.10-1_all.ipk
```

也可以直接从 GitHub Release 下载安装，见上方“快速下载安装”。

依赖会自动安装：`rsync`、`inotifywait`、`flock`、`rpcd-mod-ucode` 等。

升级：

```sh
opkg install --force-reinstall /tmp/luci-app-realsync_1.0.10-1_all.ipk
/etc/init.d/rpcd reload
```

卸载：

```sh
opkg remove luci-app-realsync
```

`/etc/config/realsync` 作为 conffile 会保留，方便重新安装后继续使用。

安装后进入 LuCI：

**服务 → Realsync → Realsync 设置 / Realsync 状态**

## 配置项

### 全局设置

| 配置项 | 说明 | 默认 |
| --- | --- | --- |
| `enabled` | 是否启用服务 | `1` |
| `log_level` | `error` / `warn` / `info` / `debug` | `info` |
| `max_log_size` | 日志轮转大小（字节，最小 64 KiB） | `10485760` |

### 任务

| 配置项 | 说明 |
| --- | --- |
| `enabled` | 是否启用任务 |
| `task_name` | 任务显示名 |
| `source_dir` | 源目录，绝对路径 |
| `dest_dir` | 目标目录，绝对路径，不存在时自动创建 |
| `schedule_type` | `interval` / `daily` / `weekly` / `realtime` / `manual` |
| `interval_minutes` | 固定间隔分钟数（`interval`） |
| `daily_time` | 执行时间，`HH:MM`（`daily` / `weekly`） |
| `weekdays` | ISO 星期，逗号分隔，`1`=周一 … `7`=周日（`weekly`） |
| `realtime_debounce` | 实时同步防抖秒数，1–60（`realtime`） |
| `run_on_start` | worker 启动时是否立即同步一次（`manual` 模式忽略） |
| `delete_files` | 是否向目标端传递 `--delete` |
| `existing_files` | 目标文件已存在时：`overwrite`（覆盖/更新，默认）或 `skip`（跳过，使用 `--ignore-existing`） |
| `compare_method` | 文件对比方法：`size`（大小）、`size_time`（大小+时间，默认） |
| `exclude` | 逗号分隔的 rsync 排除规则，例如 `*.tmp, cache/, .git/` |

## 调度行为

- **固定间隔**：上次同步完成后，按间隔计算下一次时间；服务启动时可选择先同步一次。
- **每天 / 每周**：按路由器本地时区计算下一次执行时间；错过的时间点不会补跑，直接计算下一次。
- **实时**：先执行一次同步（可关闭），然后通过 `inotifywait` 监听变化，防抖后同步。
- **仅手动**：不自动执行。点击状态页“立即同步”会向 worker 发送 SIGUSR1，立即执行。
- 手动触发后，下一次定时时间会从当前时刻重新计算。
- 同一任务使用 `flock` 防止并发 rsync；多个任务之间可以并行。

## 命令行操作

```sh
# 查看状态（JSON）
ubus call luci.realsync status

# 立即同步某个任务
ubus call luci.realsync run '{"section":"backup"}'

# 查看最近 200 行日志
ubus call luci.realsync log

# 清空日志
ubus call luci.realsync clear_log

# 重启服务
ubus call luci.realsync restart
# 或
/etc/init.d/realsync restart
```

直接用 UCI 创建任务：

```sh
uci set realsync.backup=task
uci set realsync.backup.enabled='1'
uci set realsync.backup.task_name='Daily backup'
uci set realsync.backup.source_dir='/mnt/data'
uci set realsync.backup.dest_dir='/mnt/backup/data'
uci set realsync.backup.schedule_type='daily'
uci set realsync.backup.daily_time='03:30'
uci set realsync.backup.run_on_start='0'
uci set realsync.backup.delete_files='0'
uci set realsync.backup.existing_files='overwrite'
uci set realsync.backup.compare_method='size_time'
uci set realsync.backup.exclude='*.tmp, cache/'
uci commit realsync
/etc/init.d/realsync restart
```

## 运行文件

| 路径 | 说明 |
| --- | --- |
| `/etc/config/realsync` | UCI 配置 |
| `/etc/init.d/realsync` | procd 服务 |
| `/usr/sbin/realsync-worker` | 每任务调度 + rsync worker |
| `/usr/share/rpcd/ucode/realsync.uc` | rpcd API |
| `/var/log/realsync.log` | 日志（达到大小后轮转为 `.1`） |
| `/var/run/realsync/<section>.status` | 任务运行状态 |
| `/var/run/realsync/<section>.trigger` | 手动触发回退文件 |
| `/var/run/realsync/service.status` | 服务状态 |
| `/var/lock/realsync-<section>.lock` | 任务锁 |

## 从旧版迁移

旧版的 `task` 配置字段大多兼容。旧配置中的 `delay_seconds` 不再使用，新版本使用
`interval_minutes`。建议安装后：

1. 备份旧配置：`cp /etc/config/realsync /root/realsync.old`
2. 安装新包。
3. 在 LuCI 中为每个任务选择调度模式并保存。
4. 确认旧版文件已清理：
   - `/usr/bin/realsync.sh`
   - `/usr/lib/lua/luci/controller/realsync.lua`
   - `/usr/lib/lua/luci/model/cbi/realsync/`
   - `/usr/lib/lua/luci/view/realsync/`

## 测试记录

在以下环境完成安装与功能验证：

- 设备：`192.168.1.8`
- 系统：iStoreOS 24.10.8（OpenWrt 24.10 分支），x86_64，kernel 6.6.144
- LuCI：26.209.18626（Argon 主题）
- rsync：3.5.2
- inotifywait：4.23.9.0-r2

已验证：

- `.ipk` 安装/卸载、依赖自动安装、`rpcd` ACL 与 `luci.realsync` 对象注册。
- LuCI 配置页和状态页渲染、中文翻译。
- 通过网页“保存并应用”修改任务名称，配置写入 UCI，服务自动重启。
- 固定间隔 1 分钟自动同步；手动立即同步约 1 秒响应。
- 每天/每周下次运行时间计算。
- 实时 inotify 同步、实时模式“立即同步”。
- 镜像删除、排除规则、失败状态、日志查看/清空。
- 逐文件同步日志：复制、删除、目录/链接变更均记录，且同步摘要包含复制/删除/其他变更数量。
- 目标已存在文件：`skip` 保留旧文件并复制新文件；`overwrite` 覆盖更新旧文件，日志会明确标注模式。
- 两种对比方法：大小、大小+时间（比较前提为同名文件）。
- 多任务并行、单任务失败隔离。
- 服务停止后 worker 与 inotify 子进程正常清理。

## 常见问题

### rsync 返回 11，日志出现 `Host is down` 或 `Stale file handle`

这是**目标存储不可用**，不是同步逻辑错误。常见原因：

- `/mnt/...` 是 CIFS/NFS 网络共享，NAS 或上游主机掉线。
- USB/硬盘挂载掉线、磁盘 I/O 错误。
- 目标目录所在文件系统被卸载或只读。

排查命令：

```sh
mount | grep /mnt
df -h
dmesg | tail -50
ls -la /mnt/lk
```

确认挂载恢复后，下一次定时同步或点击“立即同步”会自动重试。
1.0.7 起日志会额外提示目标存储不可用，并原样显示中文文件名（不再出现
`\#345\#233...` 转义）。

## 安全与限制

- 仅支持本地文件系统路径作为源和目标；不支持 `user@host:/path` 远程 rsync 目标。
- 源目录与目标目录不能相同，也不能互相嵌套，防止递归复制和 `--delete` 误删。
- `delete_files=1` 时目标端会删除源端不存在的文件，请先小范围验证。
- `existing_files=skip` 只跳过目标端已存在的文件，不会阻止新文件复制；若同时启用
  `delete_files=1`，目标端多余文件仍会被删除。
- 对比方法对应关系（仅对同名文件比较）：
  - `size`：同名且大小相同视为相同，忽略修改时间（使用 `--size-only`）。
  - `size_time`：同名、大小和修改时间都相同才视为相同（rsync 默认快速检查）。
  - 如果 `existing_files=skip`，则始终跳过已有文件，对比方法不参与判断。
- 默认只传递安全的基础 rsync 参数（`-a`、可选 `--delete`、`--exclude`），不开放任意
  shell 参数，避免命令注入。
- 依赖路由器系统时区；修改时区后建议重启服务。
- 实时模式依赖 `inotifywait`，本包已声明依赖。

## 参考

- 原项目：`Luci-app-Realsync`（本工作区 `Luci-app-Realsync/`，仅作参考）。
- 本软件与 GitHub 仓库名称：`luci-app-realsync`。
- LuCI 现代前端与 rpcd ucode 插件写法：OpenWrt LuCI 24.10 源码。
- `.lmo` 翻译格式：[LuCI LMO 格式说明](https://github.com/openwrt/luci/wiki/LMO)。

## License

MIT。见 `LICENSE`。
