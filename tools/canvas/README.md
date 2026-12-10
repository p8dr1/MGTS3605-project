# 交大 Canvas 本机只读接入

个人使用。仅通过 GET 访问 `https://oc.sjtu.edu.cn` 的指定 Canvas API，不依赖 Safari 登录状态，不运行后台同步。学习助手弹窗会把凭据保存在当前用户的 Windows 凭据管理器或 macOS 钥匙串。下文的独立 macOS 命令行令牌保存于 macOS 钥匙串 `local.codex.sjtu-canvas` / `oc.sjtu.edu.cn`，显式关闭钥匙串项的 iCloud 同步；不写入代码、配置、日志或聊天。查询结果会作为工具输出进入 Codex 对话。

## 首次接入（用户亲自操作）

1. 打开 Canvas → 帐户 → 设置 → 已批准的集成 → 新建访问令牌。建议用途写 `本机 Canvas 查询`，有效期设到本学期结束。若学校禁用此功能，需要联系学校管理员。
2. 在本机终端运行下列 setup 命令，读完说明输入 `yes`，再粘贴新令牌（不回显）。不要把令牌发进聊天。setup 验证当前用户后才写入钥匙串；失败时不替换已有令牌。

```sh
python3 tools/canvas/canvas.py setup
```

工具只提供读取操作，但个人令牌本身可能拥有账户的其他权限，此限制不是 Canvas 服务端的只读授权。真正的服务端只读 OAuth scope 需要学校管理员提供相应 developer key。

## 查询

从仓库根目录运行。请将 COURSE_ID 和 MODULE_ID 设置为自己在列表中看到的编号。

```sh
python3 tools/canvas/canvas.py profile
python3 tools/canvas/canvas.py courses
python3 tools/canvas/canvas.py files "$COURSE_ID"
python3 tools/canvas/canvas.py announcements "$COURSE_ID"
python3 tools/canvas/canvas.py assignments "$COURSE_ID"
python3 tools/canvas/canvas.py modules "$COURSE_ID"
python3 tools/canvas/canvas.py module-items "$COURSE_ID" "$MODULE_ID"
```

支持分页；阻止 HTTP 重定向和其他域名；文件查询返回普通 Canvas 页面链接，不输出带 verifier 的下载链接。查询不会自动下载课件。钥匙串可能要求本机授权。编译后的辅助程序变化时，macOS 可能重新询问钥匙串访问权限。

`assignments` 仅通过 GET 读取作业要求、开放/截止时间，以及当前用户的提交状态；不读取其他同学的提交，不提交或修改作业。

用户明确要求下载时，可运行 `download <course_id> <file_id> <绝对目标路径>`。先确认文件属于该课程，再获取文件；不覆盖已有文件，核对字节数后才保存。仅下载请求允许跳转到实测使用的交大对象存储 `s3.jcloud.sjtu.edu.cn`，全程 HTTPS，不携带 API Bearer；普通 API 请求仍拒绝重定向。

若附件未列于课程文件栏，可附加 `--assignment <assignment_id>`。客户端先核实该课程作业正文确实链接到此文件，再读取该课程下的文件元数据；仍检查访问锁定状态，不绕过访问限制。

撤销接入：先在 Canvas 设置中撤销令牌，再在 macOS「钥匙串访问」中搜索 `local.codex.sjtu-canvas` 并删除该项。令牌到期后重新运行 setup。
