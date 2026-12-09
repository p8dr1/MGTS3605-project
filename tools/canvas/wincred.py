"""Per-user, non-roaming generic credentials in the Windows Credential Manager."""
import ctypes as ct
from ctypes import wintypes as wt

BYTE_PTR = ct.POINTER(ct.c_ubyte)


class Credential(ct.Structure):
    _fields_ = [
        ("Flags", wt.DWORD), ("Type", wt.DWORD), ("TargetName", wt.LPWSTR),
        ("Comment", wt.LPWSTR), ("LastWritten", wt.FILETIME),
        ("CredentialBlobSize", wt.DWORD), ("CredentialBlob", BYTE_PTR),
        ("Persist", wt.DWORD), ("AttributeCount", wt.DWORD),
        ("Attributes", ct.c_void_p), ("TargetAlias", wt.LPWSTR), ("UserName", wt.LPWSTR),
    ]


def credential(action, slot, value=None):
    api = ct.WinDLL("advapi32", use_last_error=True)
    pointer = ct.POINTER(Credential)
    api.CredWriteW.argtypes = [pointer, wt.DWORD]
    api.CredReadW.argtypes = [wt.LPCWSTR, wt.DWORD, wt.DWORD, ct.POINTER(pointer)]
    api.CredDeleteW.argtypes = [wt.LPCWSTR, wt.DWORD, wt.DWORD]
    api.CredFree.argtypes = [ct.c_void_p]
    api.CredFree.restype = None
    target = "HyperKnow/SJTUCanvas/" + slot
    generic = 1
    if action == "save":
        if not value or len(value) > 2560:
            raise ValueError("令牌长度超出 Windows 凭据管理器的范围，请核对输入。")
        blob = (ct.c_ubyte * len(value)).from_buffer_copy(value)
        record = Credential(Type=generic, TargetName=target, UserName="Canvas",
                            CredentialBlobSize=len(blob), CredentialBlob=blob, Persist=2)
        if api.CredWriteW(ct.byref(record), 0):
            return b""
    elif action == "read":
        entry = pointer()
        if api.CredReadW(target, generic, 0, ct.byref(entry)):
            try:
                return ct.string_at(entry.contents.CredentialBlob, entry.contents.CredentialBlobSize)
            finally:
                api.CredFree(entry)
    elif action == "delete":
        if api.CredDeleteW(target, generic, 0) or ct.get_last_error() == 1168:
            return b""
    else:
        raise ValueError("未知的凭据操作。")
    code = ct.get_last_error()
    if code == 1168:
        raise RuntimeError("当前 Windows 用户未保存该 Canvas 凭据，请重新连接。")
    raise RuntimeError(f"无法访问当前用户的 Windows 凭据管理器（系统错误 {code}）。")
