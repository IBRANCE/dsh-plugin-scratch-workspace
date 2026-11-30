# 安装指南

这份指南面向**在自己的机器上安装本插件的其他用户**。插件以 DSH bundle 的
形式从 [GitHub](https://github.com/IBRANCE/dsh-plugin-scratch-workspace)
发布，**没有发布到 npm**，因此不能通过包名安装。

英文版见 [INSTALL.md](INSTALL.md)。

## 装之前

| 需要 | 原因 | 检查 |
| --- | --- | --- |
| DSH `0.2.3-alpha.2` 或更高的 `0.2.x` | `package.json` 的 `engines.dsh` 是 `^0.2.3-alpha.2`，更低版本会拒绝安装 | `dsh --version` |
| `pnpm` 在 `PATH` 中 | DSH 安装任何插件都调用 pnpm | `pnpm --version` |
| 能访问 github.com | 两种 Git 安装方式都要从 GitHub 取代码 | `git ls-remote https://github.com/IBRANCE/dsh-plugin-scratch-workspace.git HEAD` |
| DSH Web GUI | 插件的效果出现在 Web 的「新建会话」入口 | `dsh web` |

启动 Web：运行 `dsh web`，打开它打印的地址（默认
<http://127.0.0.1:3080>）。插件只在**新建会话**时起作用，已有的会话和工作区
不会被改动。

安装插件等于让代码以你的用户权限运行在 DSH Host 里，请只从本仓库或你信任的
来源安装。

## 方式一：在 Web 界面里填 GitHub 地址（推荐）

1. 打开 DSH Web GUI，左侧选择 **插件**。
2. 点右上角 **添加插件**（箭头菜单里的 **安装第三方插件** 打开同一个对话框）。
3. 在「包名或地址」中填入仓库地址，点 **安装**：

   ```text
   https://github.com/IBRANCE/dsh-plugin-scratch-workspace
   ```

   带 `.git` 后缀或 `git+` 前缀的写法也可以。对话框本身就接受
   「GitHub 仓库地址」或本地目录路径。
4. 等待安装完成，出现版本号和「已安装」，开关自动打开。

DSH 的 Web profile 默认开启 HMR，安装完无需重启；如果页面没有立刻出现插件
卡片，刷新一次标签页。页面提示「无法访问 GitHub」时，换一台能访问 GitHub 的
机器，或用下面的方式二在本地克隆后安装——安装源里的镜像站不能代替 GitHub
仓库本身。

## 方式二：克隆仓库后安装本地目录

适合不能直接访问 GitHub、或希望用 `git pull` 更新的人：

```sh
git clone https://github.com/IBRANCE/dsh-plugin-scratch-workspace.git
cd dsh-plugin-scratch-workspace
pwd
```

然后在 **插件 → 添加插件** 里填 `pwd` 打印出的**绝对路径**，点 **安装**。
profile 会链接这个目录；以后在目录里 `git pull`，再重启 `dsh web`（或在
插件页把开关关掉再打开）就会加载新代码，不需要重新安装。

Windows 上把路径写成例如 `C:\Users\you\dsh-plugin-scratch-workspace` 即可。

## 方式三：命令行安装

不想开浏览器，或者机器是远程的，用 CLI：

```sh
# 直接从 GitHub 安装
dsh plugin --profile web add "https://github.com/IBRANCE/dsh-plugin-scratch-workspace"

# 或安装本地克隆
dsh plugin --profile web add "/绝对/路径/dsh-plugin-scratch-workspace"
```

命令把仓库加进 `web` profile 的依赖和 bundle 列表。之后启动（或重启）
`dsh web`，让 profile 重新组合；正在运行的实例在 HMR 下可能直接生效，但重启
最稳妥。如果你用的是别的 profile 名，把 `web` 换成它。

> 仓库名是 `dsh-plugin-scratch-workspace`，包名是
> `dsh-plugin-no-workspace`。安装时两者指的是同一个 bundle。

## 验证

1. **插件** 列表里出现「临时工作区新会话」（英文界面为 **Scratch new
   session**，当前版本 0.3.0），开关为开，没有「有问题」标记。
2. 点侧边栏的 **新建会话**（或按 ⌘/Ctrl+N）。会话立即打开，直接有输入框：
   没有「选择工作区」页面，也没有系统目录选择框。
3. 侧边栏出现一个名为 `s-...` 的工作区分组，新建的会话就在里面。
4. 终端里 `ls ~/.dsh/scratch` 能看到对应的 `s-...` 目录。
5. 空闲一小时后，这个分组的注册会被清除，里面的会话移到「未分组」；目录和
   会话记录都还在。

如果会话打开了却没有输入框，说明工作区没有注册成功：看浏览器控制台和 DSH
Host 的日志。

## 配置（可选）

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `DSH_SCRATCH_ROOT` | `~/.dsh/scratch` | 临时目录的根。相对路径按 Host 的当前目录解析；`/` 和用户主目录会被拒绝。 |
| `DSH_SCRATCH_TTL_MS` | `3600000` | 工作区空闲多久后解除注册（毫秒）。`0` 表示立即；未设置、为空、非数字或负数时用默认值。 |

变量要在**启动 `dsh web` 的进程环境**里设置，不是在网页里，例如：

```sh
DSH_SCRATCH_ROOT="$HOME/scratch" DSH_SCRATCH_TTL_MS=7200000 dsh web
```

改完要重启 `dsh web`。TTL 只解除工作区注册，**不删除**目录、会话或历史。

## 升级

本插件从 Git 地址或本地目录安装，插件页没有 **版本** 列表，因此不能像 npm
插件那样在界面里一键升级：

- **本地克隆**：在仓库目录 `git pull`，然后重启 `dsh web`（或把插件开关关掉
  再打开）。
- **Git 地址安装**：在插件页卸载，再用同样的地址重新安装，即可取到最新提交。
  需要固定版本时，可以在地址后加 `#<commit>`。
- 升级 DSH 前先看 `package.json` 的 `engines.dsh`；当前只支持 `0.2.x`。

## 卸载

在 **插件** 里打开「临时工作区新会话」，点 **卸载** 并确认；或者：

```sh
dsh plugin --profile web remove dsh-plugin-no-workspace
```

卸载后新的会话恢复 DSH 原本的行为；已有会话及其工作目录不受影响。卸载
**不会删除** `~/.dsh/scratch` 下的目录或会话历史，需要的话自己清理 `s-*`
目录。

## 排错

| 现象 | 含义 | 处理 |
| --- | --- | --- |
| 安装被拒绝，提示 DSH 版本不兼容 | 运行中的 DSH 低于 `engines.dsh` | 先升级 DSH；不建议为它开版本豁免 |
| 提示「无法访问 GitHub」或连接超时 | 安装机连不上 GitHub | 配置代理，或在能访问的机器上克隆后用方式二安装；镜像站不能代替 GitHub |
| 命令行安装成功，但插件页没有卡片 | 运行中的 Host 还没重新组合 profile | 重启 `dsh web`，再刷新页面 |
| 新建会话仍然要求选择工作区 | 插件没启用，或页面还是安装前加载的旧代码 | 确认插件开关为开；刷新页面；必要时重启 |
| 第一次新建会话弹出目录选择框，之后再没弹 | 页面没拿到 Host 注入的启动变量（旧版 DSH 或静态部署） | 升级 DSH；该浏览器会记住选过的目录 |
| 插件列表里出现两行 `no-workspace-session` | 同时装了 bundle，又手写了 profile patch | 删掉手写的 `insert` 行，只保留 bundle |
| `~/.dsh/scratch` 里目录越积越多 | TTL 只解除工作区注册，不删文件 | 这是设计行为；按需手动清理旧目录 |
| 安装提示需要重启 | 这个部署没有开 HMR | 重启 `dsh web` |

## 如果你以前手写过 profile patch

在 bundle 打包之前，这一行是手动加进
`~/.dsh/profiles/web/cordis.patch.yml` 的。bundle 安装会自己插入同一行，
所以装完 bundle 后请删掉手写的那段；两处都保留会插入两行。
