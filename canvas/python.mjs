import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const archive = fileURLToPath(new URL("../runtime/canvas-python-win-x64.zip", import.meta.url));
const digest = "88ad6a405c2312632c6b0a8e4927ec8df3807f59219a7a304af6426884d271b1";
let preparing;

async function prepareWindowsPython() {
  const cache = path.join(process.env.LOCALAPPDATA, "HyperKnow", "runtime");
  const installed = path.join(cache, digest);
  const executable = path.join(installed, "python.exe");
  const ready = async () => (await stat(executable).catch(() => null))?.isFile();
  if (await ready()) return executable;
  const bytes = await readFile(archive).catch(() => {
    throw new Error("缺少 Windows Canvas 运行包，请下载并完整解压新版 ZIP。");
  });
  if (createHash("sha256").update(bytes).digest("hex") !== digest)
    throw new Error("Windows Canvas 运行包校验失败，请重新下载并解压。");

  await mkdir(cache, {recursive:true});
  const staging = await mkdtemp(path.join(cache, "unpack-"));
  try {
    const shell = path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    await run(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command",
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; " +
      "[IO.Compression.ZipFile]::ExtractToDirectory($env:HK_CANVAS_ARCHIVE,$env:HK_CANVAS_DEST)"], {
      windowsHide:true, timeout:120000, env:{...process.env, HK_CANVAS_ARCHIVE:archive, HK_CANVAS_DEST:staging}
    });
    // Another running copy may finish installing the same verified bundle first.
    try { await rename(staging, installed); }
    catch (error) { if (!(await ready())) throw error; }
  } catch {
    throw new Error("Windows 无法解压 Canvas 运行包，请确认当前用户可以写入本地应用数据目录，并可启动 Windows PowerShell。");
  } finally {
    await rm(staging, {recursive:true, force:true});
  }
  return executable;
}

export async function canvasPython() {
  if (process.env.CANVAS_PYTHON) return process.env.CANVAS_PYTHON;
  if (process.platform !== "win32") return "python3";
  preparing ??= prepareWindowsPython().catch(error => { preparing = undefined; throw error; });
  return preparing;
}

export const utf8Args = process.platform === "win32" ? ["-X", "utf8"] : [];
